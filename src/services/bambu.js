const mqtt = require('mqtt');
const ftp = require('basic-ftp');
const fs = require('fs-extra');
const logger = require('./logger');

const BAMBU_HOST = process.env.BAMBU_HOST || '';
const BAMBU_SERIAL = process.env.BAMBU_SERIAL || '';
const BAMBU_ACCESS_CODE = process.env.BAMBU_ACCESS_CODE || '';
const BAMBU_FTP_PORT = parseInt(process.env.BAMBU_FTP_PORT || '990');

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
  lastUpdate: null
};

// ── MQTT Connection ───────────────────────────────────────────────────────────

function connectMqtt() {
  if (!BAMBU_HOST || !BAMBU_SERIAL || !BAMBU_ACCESS_CODE) {
    logger.warn('Bambu credentials not configured – skipping MQTT connection');
    return;
  }

  const url = `mqtts://${BAMBU_HOST}:8883`;
  mqttClient = mqtt.connect(url, {
    username: 'bblp',
    password: BAMBU_ACCESS_CODE,
    rejectUnauthorized: false,
    clientId: `modelman_${Date.now()}`,
    reconnectPeriod: 5000
  });

  mqttClient.on('connect', () => {
    printerStatus.connected = true;
    logger.info('Connected to Bambu A1 via MQTT');
    mqttClient.subscribe(`device/${BAMBU_SERIAL}/report`);
    // Request full status
    publishCommand({ pushing: { sequence_id: '0', command: 'pushall' } });
  });

  mqttClient.on('message', (topic, payload) => {
    try {
      const msg = JSON.parse(payload.toString());
      handlePrinterMessage(msg);
    } catch (e) {
      logger.debug('MQTT parse error', e.message);
    }
  });

  mqttClient.on('error', err => {
    printerStatus.connected = false;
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

  if (print.gcode_state !== undefined) printerStatus.state = print.gcode_state;
  if (print.mc_percent !== undefined) printerStatus.progress = print.mc_percent;
  if (print.layer_num !== undefined) printerStatus.layer = print.layer_num;
  if (print.total_layer_num !== undefined) printerStatus.totalLayers = print.total_layer_num;
  if (print.mc_remaining_time !== undefined) printerStatus.remainingTime = print.mc_remaining_time;
  if (print.subtask_name !== undefined) printerStatus.currentFile = print.subtask_name;
  if (print.print_error !== undefined) printerStatus.errorCode = print.print_error;

  // Temperatures
  if (print.nozzle_temper !== undefined) printerStatus.temperatures.nozzle = print.nozzle_temper;
  if (print.bed_temper !== undefined) printerStatus.temperatures.bed = print.bed_temper;
  if (print.chamber_temper !== undefined) printerStatus.temperatures.chamber = print.chamber_temper;

  // AMS data
  if (print.ams && print.ams.ams) {
    printerStatus.ams = print.ams.ams.map(unit => ({
      id: unit.id,
      slots: (unit.tray || []).map(tray => ({
        id: tray.id,
        color: tray.tray_color,
        material: tray.tray_type,
        brand: tray.tray_sub_brands,
        remaining: tray.remain
      }))
    }));
  }
}

function publishCommand(payload) {
  if (!mqttClient || !mqttClient.connected) {
    logger.warn('Cannot send command: MQTT not connected');
    return false;
  }
  const topic = `device/${BAMBU_SERIAL}/request`;
  mqttClient.publish(topic, JSON.stringify(payload));
  return true;
}

// ── FTP File Upload ───────────────────────────────────────────────────────────

async function uploadFile(localPath, remoteName) {
  if (!BAMBU_HOST) throw new Error('Bambu host not configured');

  const client = new ftp.Client();
  client.ftp.verbose = false;

  try {
    await client.access({
      host: BAMBU_HOST,
      port: BAMBU_FTP_PORT,
      user: 'bblp',
      password: BAMBU_ACCESS_CODE,
      secure: true,
      secureOptions: { rejectUnauthorized: false }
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

async function sendPrintJob({ localFilePath, filename, plateId = 1, bedType = 'auto', layerHeight = 0.2, filamentColor }) {
  if (!BAMBU_HOST) throw new Error('Bambu not configured');

  // Upload file
  const remoteFile = filename || require('path').basename(localFilePath);
  await uploadFile(localFilePath, remoteFile);

  // Start print via MQTT
  const cmd = {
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
      use_ams: printerStatus.ams.length > 0
    }
  };

  const sent = publishCommand(cmd);
  if (!sent) throw new Error('MQTT not connected');
  logger.info(`Print job sent: ${remoteFile}`);
  return { success: true, file: remoteFile };
}

function pausePrint() {
  return publishCommand({ print: { sequence_id: String(Date.now()), command: 'pause' } });
}

function resumePrint() {
  return publishCommand({ print: { sequence_id: String(Date.now()), command: 'resume' } });
}

function stopPrint() {
  return publishCommand({ print: { sequence_id: String(Date.now()), command: 'stop' } });
}

function getStatus() {
  return printerStatus;
}

function isConfigured() {
  return !!(BAMBU_HOST && BAMBU_SERIAL && BAMBU_ACCESS_CODE);
}

// Auto-connect on module load
if (isConfigured()) {
  connectMqtt();
}

module.exports = {
  connectMqtt,
  getStatus,
  sendPrintJob,
  pausePrint,
  resumePrint,
  stopPrint,
  isConfigured
};
