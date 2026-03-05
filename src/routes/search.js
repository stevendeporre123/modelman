const express = require('express');
const { searchModels } = require('../services/database');
const router = express.Router();

router.get('/', (req, res) => {
  try {
    const { q, limit = 50, page = 1 } = req.query;
    if (!q || q.trim().length < 1) return res.json({ models: [], total: 0 });
    const offset = (parseInt(page) - 1) * parseInt(limit);
    res.json(searchModels(q.trim(), { limit: parseInt(limit), offset }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
