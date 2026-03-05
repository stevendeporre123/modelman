const express = require('express');
const { getSettings, saveSettings } = require('../services/settings');
const bambu = require('../services/bambu');
const { testOpenScad } = require('../services/openscad');
const router = express.Router();

// GET /api/settings
router.get('/', (req, res) => {
  res.json(getSettings());
});

// PATCH /api/settings
router.patch('/', (req, res) => {
  try {
    const current = getSettings();
    const updated = { ...current, ...req.body };
    saveSettings(updated);

    // Reconnect Bambu if printer settings changed
    const activePrinter = updated.printers?.find(p => p.type === 'bambu' && p.enabled);
    bambu.reconnect(activePrinter?.config || null);

    res.json({ success: true, settings: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/settings/test-printer — test a printer config without saving
router.post('/test-printer', async (req, res) => {
  try {
    const { type, config } = req.body;
    if (type === 'bambu') {
      const result = await bambu.testConnection(config);
      res.json(result);
    } else {
      res.status(400).json({ error: `Unsupported printer type: ${type}` });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/settings/test-openscad — test OpenSCAD executable path
router.post('/test-openscad', async (req, res) => {
  try {
    const explicit = String(req.body?.binary || '').trim();
    const configured = String(getSettings()?.tools?.openscadBin || '').trim();
    const result = await testOpenScad(explicit || configured);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
