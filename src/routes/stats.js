const express = require('express');
const { getStats } = require('../services/database');
const router = express.Router();

router.get('/', (req, res) => {
  try { res.json(getStats()); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
