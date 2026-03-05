// tags.js
const express = require('express');
const { getAllTags, setModelTags, getModel } = require('../services/database');
const { autoTagModel } = require('../services/autotag');
const router = express.Router();

router.get('/', (req, res) => {
  try { res.json(getAllTags()); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/:modelId', (req, res) => {
  try {
    const { tags } = req.body;
    if (!Array.isArray(tags)) return res.status(400).json({ error: 'tags must be array' });
    setModelTags(req.params.modelId, tags);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/:modelId/autotag', async (req, res) => {
  try {
    const model = getModel(req.params.modelId);
    if (!model) return res.status(404).json({ error: 'Not found' });
    await autoTagModel(model.id, model.name, model.filepath);
    res.json({ success: true, tags: getModel(model.id).tags });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
