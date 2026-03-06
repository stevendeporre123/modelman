const express = require('express');
const fs = require('fs-extra');
const {
  getModel, createPrintJob, updatePrintJob, incrementPrintCount, getDb,
} = require('../services/database');
const bambu = require('../services/bambu');
const { recordFilamentUsageEvent } = require('../services/filamentUsage');
const { v4: uuidv4 } = require('uuid');
const { isGcode3mfName } = require('../services/gcode3mf');
const router = express.Router();

// GET /api/bambu/status
router.get('/status', (req, res) => {
  res.json({
    configured: bambu.isConfigured(),
    ...bambu.getStatus()
  });
});

// GET /api/bambu/diagnostics
router.get('/diagnostics', async (req, res) => {
  try {
    const config = bambu.getActiveConfig();
    if (!config || !config.host) {
      return res.json({
        configured: false,
        status: bambu.getStatus(),
        diagnostics: null,
      });
    }

    const diagnostics = await bambu.testConnection(config);
    const masked = {
      host: config.host || '',
      serial: config.serial ? `${String(config.serial).slice(0, 4)}...` : '',
      accessCode: config.accessCode ? '********' : '',
      ftpPort: config.ftpPort || 990,
    };
    return res.json({
      configured: true,
      status: bambu.getStatus(),
      config: masked,
      diagnostics,
      checkedAt: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/bambu/files
router.get('/files', async (req, res) => {
  try {
    if (!bambu.isConfigured()) return res.status(503).json({ error: 'Bambu printer not configured' });
    const files = await bambu.listCacheFiles();
    res.json({ items: files, total: files.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/bambu/print-remote
router.post('/print-remote', async (req, res) => {
  try {
    if (!bambu.isConfigured()) return res.status(503).json({ error: 'Bambu printer not configured' });
    const {
      remoteName, plateId = 1, bedType = 'auto', filamentSource = 'auto',
    } = req.body || {};
    const out = bambu.startRemoteFile({
      remoteName, plateId, bedType, filamentSource,
    });
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/bambu/local-models
router.get('/local-models', async (req, res) => {
  try {
    const db = getDb();
    const modelRows = db.prepare(`
      SELECT
        'model' AS kind,
        m.id AS id,
        m.name AS name,
        m.thumbnail AS thumbnail,
        mf.id AS file_id,
        mf.filename AS filename,
        mf.filepath AS filepath,
        mf.gcode_info_json AS gcode_info_json,
        m.updated_at AS updated_at
      FROM models m
      JOIN model_files mf ON mf.model_id = m.id
      WHERE COALESCE(mf.is_gcode_3mf, 0) = 1 OR LOWER(COALESCE(mf.filename, '')) LIKE '%.gcode.3mf'
      ORDER BY m.updated_at DESC, m.name ASC, mf.filename ASC
    `).all();

    const assemblyRows = db.prepare(`
      SELECT
        'assembly' AS kind,
        a.id AS id,
        a.name AS name,
        a.thumbnail AS thumbnail,
        NULL AS file_id,
        COALESCE(a.gcode_filename, a.filename) AS filename,
        COALESCE(a.gcode_filepath, a.filepath) AS filepath,
        a.gcode_info_json AS gcode_info_json,
        a.updated_at AS updated_at
      FROM assemblies a
      WHERE a.gcode_filepath IS NOT NULL OR LOWER(COALESCE(a.filename, '')) LIKE '%.gcode.3mf'
      ORDER BY a.updated_at DESC, a.name ASC
    `).all();

    const merged = [...modelRows, ...assemblyRows];
    const items = [];
    for (const row of merged) {
      const filepath = row.filepath || '';
      const exists = filepath ? await fs.pathExists(filepath) : false;
      items.push({
        kind: row.kind,
        id: row.id,
        name: row.name,
        thumbnail: row.thumbnail || null,
        file_id: row.file_id || null,
        filename: row.filename || null,
        filepath: filepath || null,
        exists,
        gcode_info: row.gcode_info_json ? safeParseJson(row.gcode_info_json) : null,
        updated_at: row.updated_at || null,
      });
    }
    items.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
    res.json({ items, total: items.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/bambu/print
router.post('/print', async (req, res) => {
  try {
    if (!bambu.isConfigured()) return res.status(503).json({ error: 'Bambu printer not configured' });

    const {
      modelId, fileId, plateId = 1, bedType = 'auto', layerHeight = 0.2, filament, filamentSource = 'auto',
    } = req.body;
    const model = getModel(modelId);
    if (!model) return res.status(404).json({ error: 'Model not found' });
    const isGcodeFile = (f) => !!(f && (f.is_gcode_3mf || isGcode3mfName(f.filename)));
    const requested = fileId ? model.files?.find((f) => f.id === fileId) : null;
    if (fileId && !requested) {
      return res.status(404).json({ error: 'Requested file not found for this model' });
    }
    if (requested && !isGcodeFile(requested)) {
      return res.status(400).json({ error: 'Selected file is not a gcode.3mf file' });
    }

    const selectedFile = requested
      || (isGcodeFile(model.files?.find((f) => f.is_primary)) ? model.files.find((f) => f.is_primary) : null)
      || model.files?.find(isGcodeFile);
    if (!selectedFile?.filepath) {
      return res.status(400).json({ error: 'No gcode.3mf file available for this model' });
    }

    const jobId = uuidv4();
    createPrintJob({
      id: jobId,
      model_id: modelId,
      status: 'sending',
      filament: filament || null,
      filament_source: filamentSource || null,
      selected_file_id: selectedFile.id || null,
      estimated_filament_grams: selectedFile?.gcode_info?.filamentWeightGrams ?? null,
      layer_height: layerHeight
    });

    await bambu.sendPrintJob({
      localFilePath: selectedFile.filepath,
      filename: selectedFile.filename,
      plateId,
      bedType,
      layerHeight,
      filamentSource,
    });

    updatePrintJob(jobId, { status: 'printing', started_at: new Date().toISOString() });
    recordFilamentUsageEvent({
      printJobId: jobId,
      sourceKind: 'model',
      sourceId: modelId,
      filename: selectedFile.filename || null,
      estimatedGrams: selectedFile?.gcode_info?.filamentWeightGrams ?? null,
      filamentSource: filamentSource || null,
    });
    incrementPrintCount(modelId);

    res.json({ success: true, jobId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/bambu/pause
router.post('/pause', (req, res) => {
  const ok = bambu.pausePrint();
  res.json({ success: ok });
});

// POST /api/bambu/resume
router.post('/resume', (req, res) => {
  const ok = bambu.resumePrint();
  res.json({ success: ok });
});

// POST /api/bambu/stop
router.post('/stop', (req, res) => {
  const ok = bambu.stopPrint();
  res.json({ success: ok });
});

module.exports = router;

function safeParseJson(v) {
  try { return JSON.parse(v); } catch { return null; }
}
