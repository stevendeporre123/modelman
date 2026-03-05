const express = require('express');
const { getModel, createPrintJob, updatePrintJob, incrementPrintCount } = require('../services/database');
const bambu = require('../services/bambu');
const { v4: uuidv4 } = require('uuid');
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

// POST /api/bambu/print
router.post('/print', async (req, res) => {
  try {
    if (!bambu.isConfigured()) return res.status(503).json({ error: 'Bambu printer not configured' });

    const { modelId, fileId, plateId = 1, bedType = 'auto', layerHeight = 0.2, filament } = req.body;
    const model = getModel(modelId);
    if (!model) return res.status(404).json({ error: 'Model not found' });
    const selectedFile = (fileId && model.files?.find((f) => f.id === fileId))
      || model.files?.find((f) => f.is_primary)
      || model.files?.[0];
    if (!selectedFile?.filepath) {
      return res.status(404).json({ error: 'No printable file found for this model' });
    }

    const jobId = uuidv4();
    createPrintJob({
      id: jobId,
      model_id: modelId,
      status: 'sending',
      filament: filament || null,
      layer_height: layerHeight
    });

    await bambu.sendPrintJob({
      localFilePath: selectedFile.filepath,
      filename: selectedFile.filename,
      plateId,
      bedType,
      layerHeight
    });

    updatePrintJob(jobId, { status: 'printing', started_at: new Date().toISOString() });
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
