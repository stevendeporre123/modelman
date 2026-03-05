const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs-extra');
const { v4: uuidv4 } = require('uuid');
const {
  listModels, getModel, updateModelMeta, rateModel, deleteModel,
  getFolders, getPrintJobs
} = require('../services/database');
const { indexFile } = require('../services/watcher');
const logger = require('../services/logger');

const router = express.Router();

const MODELS_DIR = process.env.MODELS_DIR || '/data/models';

const storage = multer.diskStorage({
  destination: async (req, file, cb) => {
    const folder = req.body.folder || '';
    const dest = folder ? path.join(MODELS_DIR, folder) : MODELS_DIR;
    await fs.ensureDir(dest);
    cb(null, dest);
  },
  filename: (req, file, cb) => cb(null, file.originalname)
});

const upload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (['.stl', '.3mf'].includes(ext)) cb(null, true);
    else cb(new Error('Only .stl and .3mf files are allowed'));
  },
  limits: { fileSize: 500 * 1024 * 1024 } // 500MB
});

// GET /api/models
router.get('/', (req, res) => {
  try {
    const { folder, filetype, tag, sortBy, sortDir, page = 1, limit = 24 } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);
    const result = listModels({ folder, filetype, tag, sortBy, sortDir, limit: parseInt(limit), offset });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/models/folders
router.get('/folders', (req, res) => {
  try {
    res.json(getFolders());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/models/:id
router.get('/:id', (req, res) => {
  try {
    const model = getModel(req.params.id);
    if (!model) return res.status(404).json({ error: 'Not found' });
    model.printJobs = getPrintJobs(req.params.id);
    res.json(model);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/models/upload
router.post('/upload', upload.array('files'), async (req, res) => {
  try {
    const results = [];
    for (const file of req.files) {
      await indexFile(file.path);
      results.push({ name: file.originalname, path: file.path });
    }
    res.json({ success: true, files: results });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/models/:id
router.patch('/:id', (req, res) => {
  try {
    const { description, source_url, designer, thumbnail } = req.body;
    updateModelMeta(req.params.id, { description, source_url, designer, thumbnail });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/models/:id/rate
router.post('/:id/rate', (req, res) => {
  try {
    const { rating } = req.body;
    if (rating < 1 || rating > 5) return res.status(400).json({ error: 'Rating must be 1-5' });
    rateModel(req.params.id, parseFloat(rating));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/models/:id
router.delete('/:id', async (req, res) => {
  try {
    const model = getModel(req.params.id);
    if (!model) return res.status(404).json({ error: 'Not found' });

    if (req.query.deleteFile === 'true') {
      await fs.remove(model.filepath).catch(() => {});
    }
    deleteModel(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/models/:id/download
router.get('/:id/download', async (req, res) => {
  try {
    const model = getModel(req.params.id);
    if (!model) return res.status(404).json({ error: 'Not found' });
    if (!await fs.pathExists(model.filepath)) return res.status(404).json({ error: 'File not found on disk' });
    res.download(model.filepath, model.filename);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
