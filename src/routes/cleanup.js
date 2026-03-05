const express = require('express');
const { runFullCleanup } = require('../services/cleanup');
const { getCleanupLog } = require('../services/database');
const router = express.Router();

// POST /api/cleanup/preview
router.post('/preview', async (req, res) => {
  try {
    const { dirs } = req.body;
    const report = await runFullCleanup(dirs, true); // dry run
    res.json(report);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/cleanup/run
router.post('/run', async (req, res) => {
  try {
    const { dirs } = req.body;
    const report = await runFullCleanup(dirs, false);
    res.json(report);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/cleanup/log
router.get('/log', (req, res) => {
  try {
    res.json(getCleanupLog(parseInt(req.query.limit || 100)));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
