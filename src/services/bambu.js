const mqtt = require('mqtt');
const ftp = require('basic-ftp');
const fs = require('fs-extra');
const logger = require('./logger');

// Active printer config — set via initBambu() or reconnect()
let activeConfig = null;
let mqttClient = null;

let printerStatus = {
  connected: false,
  state: 'unknown',
  progress: 0,
  layer: 0,
  totalLayers: 0,
  remainingTime: 0,
  temperatures: { nozzle: 0, bed: 0, chamber: 0 },
  ams: [],
  currentFile: null,
  errorCode: null,
  lastUpdate: null,
  lastError: null,
};

// ── Init / Reconnect ──────────────────────────────────────────────────────────

function initBambu() {
  const { getSettings } = require('./settings');
  const settings = getSettings();
  const printer = settings.printers.find(p => p.type === 'bambu' && p.enabled);
  if (printer) {
    activeConfig = normalizeConfig(printer.config);
    connectMqtt();
  }
}

function reconnect(printerConfig) {
  if (mqttClient) {
    mqttClient.end(true);
    mqttClient = null;
    printerStatus.connected = false;
  }
  activeConfig = normalizeConfig(printerConfig || null);
  if (activeConfig && activeConfig.host) {
    connectMqtt();
  }
}

function normalizeConfig(config) {
  if (!config || typeof config !== 'object') return null;
  return {
    ...config,
    host: String(config.host || '').trim(),
    serial: String(config.serial || '').trim(),
    accessCode: String(config.accessCode || '').trim(),
    ftpPort: Number(config.ftpPort || 990),
  };
}

// ── MQTT Connection ───────────────────────────────────────────────────────────

function connectMqtt() {
  if (!activeConfig || !activeConfig.host || !activeConfig.serial || !activeConfig.accessCode) {
    logger.warn('Bambu credentials not configured – skipping MQTT connection');
    return;
  }

  const url = `mqtts://${activeConfig.host}:8883`;
  mqttClient = mqtt.connect(url, {
    username: 'bblp',
    password: activeConfig.accessCode,
    rejectUnauthorized: false,
    clientId: `modelman_${Date.now()}`,
    reconnectPeriod: 5000,
  });

  mqttClient.on('connect', () => {
    printerStatus.connected = true;
    printerStatus.lastError = null;
    logger.info('Connected to Bambu printer via MQTT');
    mqttClient.subscribe(`device/${activeConfig.serial}/report`);
    publishCommand({ pushing: { sequence_id: '0', command: 'pushall' } });
  });

  mqttClient.on('message', (topic, payload) => {
    try {
      handlePrinterMessage(JSON.parse(payload.toString()));
    } catch (e) {
      logger.debug('MQTT parse error', e.message);
    }
  });

  mqttClient.on('error', err => {
    printerStatus.connected = false;
    printerStatus.lastError = `MQTT: ${err.message}`;
    logger.warn(`Bambu MQTT error: ${err.message}`);
  });

  mqttClient.on('close', () => {
    printerStatus.connected = false;
  });
}

function handlePrinterMessage(msg) {
  const print = msg.print;
  if (!print) return;

  printerStatus.lastUpdate = new Date().toISOString();

  if (print.gcode_state     !== undefined) printerStatus.state         = print.gcode_state;
  if (print.mc_percent      !== undefined) printerStatus.progress       = print.mc_percent;
  if (print.layer_num       !== undefined) printerStatus.layer          = print.layer_num;
  if (print.total_layer_num !== undefined) printerStatus.totalLayers    = print.total_layer_num;
  if (print.mc_remaining_time !== undefined) printerStatus.remainingTime = print.mc_remaining_time;
  if (print.subtask_name    !== undefined) printerStatus.currentFile    = print.subtask_name;
  if (print.print_error     !== undefined) printerStatus.errorCode      = print.print_error;

  if (print.nozzle_temper   !== undefined) printerStatus.temperatures.nozzle  = print.nozzle_temper;
  if (print.bed_temper      !== undefined) printerStatus.temperatures.bed     = print.bed_temper;
  if (print.chamber_temper  !== undefined) printerStatus.temperatures.chamber = print.chamber_temper;

  if (print.ams && print.ams.ams) {
    printerStatus.ams = print.ams.ams.map(unit => ({
      id: unit.id,
      slots: (unit.tray || []).map(tray => ({
        id: tray.id,
        color: tray.tray_color,
        material: tray.tray_type,
        brand: tray.tray_sub_brands,
        remaining: tray.remain,
      })),
    }));
  }
}

function publishCommand(payload) {
  if (!mqttClient || !mqttClient.connected) {
    logger.warn('Cannot send command: MQTT not connected');
    return false;
  }
  mqttClient.publish(`device/${activeConfig.serial}/request`, JSON.stringify(payload));
  return true;
}

// ── FTP File Upload ───────────────────────────────────────────────────────────

async function uploadFile(localPath, remoteName) {
  if (!activeConfig || !activeConfig.host) throw new Error('Bambu host not configured');

  const client = new ftp.Client();
  client.ftp.verbose = false;
  try {
    await client.access({
      host: activeConfig.host,
      port: activeConfig.ftpPort || 990,
      user: 'bblp',
      password: activeConfig.accessCode,
      // Bambu A1 uses implicit FTPS on port 990.
      secure: 'implicit',
      secureOptions: { rejectUnauthorized: false },
    });
    await client.ensureDir('/cache');
    await client.uploadFrom(localPath, `/cache/${remoteName}`);
    logger.info(`Uploaded ${remoteName} to Bambu printer`);
    return `/cache/${remoteName}`;
  } finally {
    client.close();
  }
}

// ── Print Control ─────────────────────────────────────────────────────────────

function buildFilamentPayload(filamentSource) {
  const src = String(filamentSource || 'auto').trim();
  if (src === 'external') {
    return { use_ams: false };
  }
  if (src.startsWith('slot:')) {
    // slot:<unitId>:<slotId> (best-effort hint for Bambu firmware)
    const parts = src.split(':');
    const slotId = Number(parts[2]);
    if (Number.isFinite(slotId) && slotId >= 0) {
      return { use_ams: true, ams_mapping: [slotId] };
    }
  }
  return { use_ams: printerStatus.ams.length > 0 };
}

async function sendPrintJob({
  localFilePath,
  filename,
  plateId = 1,
  bedType = 'auto',
  layerHeight = 0.2,
  filamentSource = 'auto',
}) {
  if (!isConfigured()) throw new Error('Bambu not configured');

  const remoteFile = filename || require('path').basename(localFilePath);
  await uploadFile(localFilePath, remoteFile);
  const filament = buildFilamentPayload(filamentSource);

  const sent = publishCommand({
    print: {
      sequence_id: String(Date.now()),
      command: 'project_file',
      param: `Metadata/plate_${plateId}.gcode`,
      subtask_name: remoteFile,
      url: `ftp:///cache/${remoteFile}`,
      bed_type: bedType,
      timelapse: false,
      bed_leveling: true,
      flow_cali: false,
      vibration_cali: true,
      layer_inspect: false,
      ...filament,
    },
  });
  if (!sent) throw new Error('MQTT not connected');
  logger.info(`Print job sent: ${remoteFile}`);
  return { success: true, file: remoteFile };
}

function pausePrint()  { return publishCommand({ print: { sequence_id: String(Date.now()), command: 'pause'  } }); }
function resumePrint() { return publishCommand({ print: { sequence_id: String(Date.now()), command: 'resume' } }); }
function stopPrint()   { return publishCommand({ print: { sequence_id: String(Date.now()), command: 'stop'   } }); }

// ── Test Connection ───────────────────────────────────────────────────────────

async function testConnection(config) {
  const normalized = normalizeConfig(config);
  if (!normalized || !normalized.host) {
    return { success: false, message: 'No host configured' };
  }
  const details = {
    ftp: { success: false, message: '' },
    mqtt: { success: false, message: '' },
  };

  const client = new ftp.Client();
  client.ftp.verbose = false;
  try {
    await client.access({
      host: normalized.host,
      port: normalized.ftpPort || 990,
      user: 'bblp',
      password: normalized.accessCode,
      // A1 LAN mode exposes implicit FTPS, not explicit TLS.
      secure: 'implicit',
      secureOptions: { rejectUnauthorized: false },
    });
    details.ftp = { success: true, message: 'FTP reachable' };
  } catch (err) {
    details.ftp = { success: false, message: err.message };
  } finally {
    client.close();
  }

  try {
    if (!normalized.serial || !normalized.accessCode) {
      throw new Error('Serial and Access Code are required for MQTT');
    }

    await new Promise((resolve, reject) => {
      const url = `mqtts://${normalized.host}:8883`;
      const c = mqtt.connect(url, {
        username: 'bblp',
        password: normalized.accessCode,
        rejectUnauthorized: false,
        clientId: `modelman_test_${Date.now()}`,
        reconnectPeriod: 0,
        connectTimeout: 6000,
      });
      let settled = false;
      const done = (fn, arg) => {
        if (settled) return;
        settled = true;
        try { c.end(true); } catch {}
        fn(arg);
      };
      c.on('connect', () => done(resolve));
      c.on('error', (err) => done(reject, err));
      c.on('close', () => {
        if (!settled) done(reject, new Error('MQTT connection closed'));
      });
      setTimeout(() => done(reject, new Error('MQTT timeout (no response)')), 7000);
    });
    details.mqtt = { success: true, message: 'MQTT reachable' };
  } catch (err) {
    details.mqtt = { success: false, message: err.message };
  }

  const success = details.ftp.success && details.mqtt.success;
  return {
    success,
    message: success ? 'FTP and MQTT connection successful' : `FTP: ${details.ftp.success ? 'ok' : 'failed'}; MQTT: ${details.mqtt.success ? 'ok' : 'failed'}`,
    details,
  };
}

async function listCacheFiles() {
  if (!activeConfig || !activeConfig.host) throw new Error('Bambu host not configured');
  const client = new ftp.Client();
  client.ftp.verbose = false;
  try {
    await client.access({
      host: activeConfig.host,
      port: activeConfig.ftpPort || 990,
      user: 'bblp',
      password: activeConfig.accessCode,
      secure: 'implicit',
      secureOptions: { rejectUnauthorized: false },
    });
    await client.ensureDir('/cache');
    const listing = await client.list('/cache');
    return listing
      .filter((f) => f.isFile)
      .map((f) => ({
        name: f.name,
        size: f.size || 0,
        rawModifiedAt: f.rawModifiedAt || null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } finally {
    client.close();
  }
}

function startRemoteFile({ remoteName, plateId = 1, bedType = 'auto', filamentSource = 'auto' }) {
  const file = String(remoteName || '').trim();
  if (!file) throw new Error('remoteName is required');
  const filament = buildFilamentPayload(filamentSource);
  const sent = publishCommand({
    print: {
      sequence_id: String(Date.now()),
      command: 'project_file',
      param: `Metadata/plate_${plateId}.gcode`,
      subtask_name: file,
      url: `ftp:///cache/${file}`,
      bed_type: bedType,
      timelapse: false,
      bed_leveling: true,
      flow_cali: false,
      vibration_cali: true,
      layer_inspect: false,
      ...filament,
    },
  });
  if (!sent) throw new Error('MQTT not connected');
  logger.info(`Remote print start requested: ${file}`);
  return { success: true, file };
}

function getStatus()    { return printerStatus; }
function isConfigured() { return !!(activeConfig && activeConfig.host && activeConfig.serial && activeConfig.accessCode); }
function getActiveConfig() { return activeConfig ? { ...activeConfig } : null; }

module.exports = {
  initBambu,
  reconnect,
  testConnection,
  connectMqtt,
  getStatus,
  sendPrintJob,
  pausePrint,
  resumePrint,
  stopPrint,
  listCacheFiles,
  startRemoteFile,
  isConfigured,
  getActiveConfig,
};
