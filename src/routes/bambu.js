const express = require('express');
const path = require('path');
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

// POST /api/bambu/print
router.post('/print', async (req, res) => {
  try {
    if (!bambu.isConfigured()) return res.status(503).json({ error: 'Bambu printer not configured' });

    const { modelId, plateId = 1, bedType = 'auto', layerHeight = 0.2, filament } = req.body;
    const model = getModel(modelId);
    if (!model) return res.status(404).json({ error: 'Model not found' });

    const jobId = uuidv4();
    createPrintJob({
      id: jobId,
      model_id: modelId,
      status: 'sending',
      filament: filament || null,
      layer_height: layerHeight
    });

    await bambu.sendPrintJob({
      localFilePath: model.filepath,
      filename: model.filename,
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
