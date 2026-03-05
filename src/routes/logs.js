const express = require('express');
const { getActionLog } = require('../services/database');

const router = express.Router();

router.get('/', (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit || '200', 10), 1000);
    const action = req.query.action || null;
    const level = req.query.level || null;
    res.json(getActionLog({ limit, action, level }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
