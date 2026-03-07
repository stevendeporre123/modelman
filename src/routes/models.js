const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs-extra');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const { spawn } = require('child_process');
const {
  listModels, getModel, updateModelMeta, rateModel, deleteModel,
  deleteModelFile, setPrimaryFile, getFolders, getPrintJobs,
  updateModelFilePath, updateModelFileImages, setGroupThumbnailIfEmpty, getDb, findGroupByFolder, upsertModelFile,
} = require('../services/database');
const { indexFile, processIncomingFolder, reindexModelFolder } = require('../services/watcher');
const logger = require('../services/logger');
const { audit } = require('../services/audit');
const { getSettings } = require('../services/settings');
const { resolveBambuStudioBin } = require('../services/openscad');
const { generateStlPreviews, generateThumbnail } = require('../services/thumbnail');
const { isGcode3mfName, extractGcode3mfInfo } = require('../services/gcode3mf');

const router = express.Router();
const MODELS_DIR = process.env.MODELS_DIR || '/data/models';
const INCOMING_DIR = path.join(MODELS_DIR, 'INCOMING');
const PRINTABLE_EXTS = new Set(['.stl', '.3mf']);
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']);
const METADATA_EXTS = new Set(['.json', '.txt', '.md']);

function toSafeFolderName(value) {
  return String(value || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s/g, '_')
    .slice(0, 80);
}

function deriveAutoGroupFolder(files) {
  const names = files.map(f => path.basename(f.originalname, path.extname(f.originalname)));
  const tokenized = names.map(n =>
    n
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ')
      .filter(Boolean)
      .map(t => t.toLowerCase())
  );
  const prefix = [];
  for (let i = 0; i < (tokenized[0] || []).length; i++) {
    const token = tokenized[0][i];
    if (tokenized.every(parts => parts[i] === token)) prefix.push(token);
    else break;
  }

  const base = toSafeFolderName(prefix.join(' ')) || `upload_${Date.now()}`;
  return base;
}

async function ensureUniqueSubdir(baseDir, preferredName) {
  let attempt = preferredName;
  let suffix = 2;
  while (await fs.pathExists(path.join(baseDir, attempt))) {
    attempt = `${preferredName}_${suffix++}`;
  }
  await fs.ensureDir(path.join(baseDir, attempt));
  return attempt;
}

async function findFileByName(rootDir, targetName) {
  const root = path.resolve(rootDir);
  const queue = [root];
  while (queue.length) {
    const current = queue.shift();
    let entries = [];
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.')) continue;
        queue.push(full);
      } else if (entry.name === targetName) {
        return full;
      }
    }
  }
  return null;
}

function sanitizeRelativePath(inputPath) {
  const rel = String(inputPath || '')
    .replace(/\\/g, '/')
    .replace(/^[A-Za-z]:\//, '')
    .replace(/^\/+/, '')
    .split('/')
    .filter(p => p && p !== '.' && p !== '..')
    .join('/');
  return rel || null;
}

async function ensureUniquePath(absPath) {
  const ext = path.extname(absPath);
  const base = absPath.slice(0, absPath.length - ext.length);
  let n = 2;
  let candidate = absPath;
  while (await fs.pathExists(candidate)) {
    candidate = `${base}_${n++}${ext}`;
  }
  return candidate;
}

function classifyUploadExt(ext) {
  const e = String(ext || '').toLowerCase();
  if (PRINTABLE_EXTS.has(e)) return 'files';
  if (IMAGE_EXTS.has(e)) return 'images';
  return 'files';
}

function ensureModelBucketDir(baseDir, bucket) {
  const normalizedBase = path.resolve(baseDir);
  if (path.basename(normalizedBase).toLowerCase() === bucket.toLowerCase()) return normalizedBase;
  return path.join(normalizedBase, bucket);
}

function stripKnownContainerPrefix(relPath) {
  const cleaned = String(relPath || '').replace(/\\/g, '/');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts[0] === 'files' || parts[0] === 'images') parts.shift();
  return parts.join('/') || cleaned;
}

function getAllModelFiles(model) {
  return [
    ...(model?.files || []),
    ...(model?.image_files || []),
    ...(model?.asset_files || []),
  ];
}


async function md5ForPath(filePath) {
  const data = await fs.readFile(filePath);
  return crypto.createHash('md5').update(data).digest('hex');
}

async function attachGcodeToModel(model, uploadPath, originalname) {
  const incomingName = path.basename(originalname || uploadPath || '');
  if (!isGcode3mfName(incomingName)) {
    throw new Error('Only *.gcode.3mf files are allowed');
  }

  const primary = model.files?.find(f => f.is_primary) || model.files?.[0];
  const resolvedPrimary = primary ? await resolveModelFilePath(model, primary) : null;
  const targetDir = model.folder
    ? path.join(MODELS_DIR, model.folder, 'files')
    : (resolvedPrimary ? ensureModelBucketDir(path.dirname(resolvedPrimary), 'files') : path.join(MODELS_DIR, 'files'));

  await fs.ensureDir(targetDir);
  const targetPath = await ensureUniquePath(path.join(targetDir, incomingName));
  await fs.move(uploadPath, targetPath, { overwrite: false });

  const stat = await fs.stat(targetPath);
  const checksum = await md5ForPath(targetPath);
  const thumbDir = process.env.THUMBNAIL_DIR || '/data/thumbnails';
  await fs.ensureDir(thumbDir);
  const thumbPath = path.join(thumbDir, `${checksum}.png`);
  const thumbnail = await fs.pathExists(thumbPath)
    ? `/thumbnails/${checksum}.png`
    : await generateThumbnail(targetPath, thumbPath);

  const parsed = await extractGcode3mfInfo(targetPath);
  const fileId = upsertModelFile({
    id: uuidv4(),
    model_id: model.id,
    filename: path.basename(targetPath),
    filepath: targetPath,
    filetype: '3mf',
    filesize: stat.size,
    checksum,
    thumbnail,
    preview: null,
    is_gcode_3mf: parsed.isGcode3mf ? 1 : 0,
    gcode_info: parsed.info,
  });

  if (!model.preferred_filament && parsed.info?.filamentTypes?.length) {
    updateModelMeta(model.id, { preferred_filament: parsed.info.filamentTypes[0] });
  }

  return {
    id: fileId,
    filename: path.basename(targetPath),
    filepath: targetPath,
    filetype: '3mf',
    filesize: stat.size,
    thumbnail,
    is_gcode_3mf: parsed.isGcode3mf,
    gcode_info: parsed.info,
  };
}
async function walkCountPrintable(rootDir) {
  let count = 0;
  const stack = [rootDir];
  while (stack.length) {
    const current = stack.pop();
    let entries = [];
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const full = path.join(current, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (PRINTABLE_EXTS.has(path.extname(e.name).toLowerCase())) count += 1;
    }
  }
  return count;
}

async function getIncomingPendingItems() {
  await fs.ensureDir(INCOMING_DIR);
  const entries = await fs.readdir(INCOMING_DIR, { withFileTypes: true });
  const items = [];

  for (const entry of entries) {
    const fullPath = path.join(INCOMING_DIR, entry.name);
    if (entry.isDirectory()) {
      const fileCount = await walkCountPrintable(fullPath);
      items.push({ name: entry.name, type: 'folder', fileCount, path: fullPath });
      continue;
    }

    const ext = path.extname(entry.name).toLowerCase();
    if (PRINTABLE_EXTS.has(ext)) {
      items.push({ name: entry.name, type: 'file', fileCount: 1, path: fullPath });
      continue;
    }
    if (ext === '.zip') {
      let fileCount = 0;
      try {
        const AdmZip = require('adm-zip');
        const zip = new AdmZip(fullPath);
        fileCount = zip.getEntries().filter(e => !e.isDirectory && PRINTABLE_EXTS.has(path.extname(e.entryName).toLowerCase())).length;
      } catch {
        fileCount = 0;
      }
      items.push({ name: entry.name, type: 'zip', fileCount, path: fullPath });
    }
  }

  items.sort((a, b) => a.name.localeCompare(b.name));
  return {
    path: INCOMING_DIR,
    fullPath: path.resolve(INCOMING_DIR),
    total: items.length,
    printableTotal: items.reduce((s, i) => s + (i.fileCount || 0), 0),
    items,
  };
}

async function resolveModelFilePath(model, file) {
  const candidates = [];
  const pushCandidate = (p) => {
    if (!p || typeof p !== 'string') return;
    const resolved = path.resolve(p);
    if (!candidates.includes(resolved)) candidates.push(resolved);
  };

  pushCandidate(file.filepath);

  if (file.filepath && file.filepath.startsWith('/data/models/')) {
    const rel = file.filepath.slice('/data/models/'.length);
    pushCandidate(path.resolve(MODELS_DIR, rel));
  }

  if (model.folder) {
    pushCandidate(path.resolve(MODELS_DIR, model.folder, 'files', file.filename));
    pushCandidate(path.resolve(MODELS_DIR, model.folder, 'images', file.filename));
    pushCandidate(path.resolve(MODELS_DIR, model.folder, file.filename)); // legacy layout
  }
  pushCandidate(path.resolve(MODELS_DIR, file.filename));

  for (const p of candidates) {
    if (await fs.pathExists(p)) return p;
  }

  return findFileByName(MODELS_DIR, file.filename);
}

function toFilesUrl(absPath) {
  const modelsDir = path.resolve(MODELS_DIR);
  const rel = path.relative(modelsDir, path.resolve(absPath)).replace(/\\/g, '/');
  return `/files/${encodeURI(rel)}`;
}

async function processModelPreview(modelId) {
  const model = getModel(modelId);
  if (!model) return null;

  const result = { modelId, processed: 0, generated: 0, files: [] };
  for (const file of model.files || []) {
    const resolvedPath = await resolveModelFilePath(model, file);
    if (!resolvedPath || !await fs.pathExists(resolvedPath)) {
      result.files.push({ fileId: file.id, filename: file.filename, status: 'missing' });
      continue;
    }

    let thumbnail = file.thumbnail || null;
    let preview = file.preview || null;
    const ext = path.extname(file.filename).toLowerCase();

    if (ext === '.stl') {
      const out = await generateStlPreviews(resolvedPath, { force: true });
      if (out.thumbnail) thumbnail = out.thumbnail;
      if (out.preview) preview = out.preview;
    } else if (ext === '.3mf' && !thumbnail) {
      const thumbDir = process.env.THUMBNAIL_DIR || '/data/thumbnails';
      await fs.ensureDir(thumbDir);
      const thumbPath = path.join(thumbDir, `${file.checksum || file.id}.png`);
      thumbnail = await generateThumbnail(resolvedPath, thumbPath);
    }

    updateModelFileImages(file.id, { thumbnail, preview });
    if (thumbnail) setGroupThumbnailIfEmpty(modelId, thumbnail);
    result.generated += (thumbnail && thumbnail !== file.thumbnail ? 1 : 0) + (preview && preview !== file.preview ? 1 : 0);
    result.processed += 1;
    result.files.push({ fileId: file.id, filename: file.filename, thumbnail, preview, status: 'ok' });
  }

  audit('info', 'model.preview.process', 'Processed previews for model', {
    modelId,
    details: result,
  });

  return result;
}

// Multer storages

const modelStorage = multer.diskStorage({
  destination: async (req, file, cb) => {
    const tmp = path.join(MODELS_DIR, '.tmp_uploads');
    await fs.ensureDir(tmp);
    cb(null, tmp);
  },
  filename: (req, file, cb) => cb(null, `${uuidv4()}${path.extname(file.originalname || '')}`),
});

const uploadModels = multer({
  storage: modelStorage,
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const ok = PRINTABLE_EXTS.has(ext) || IMAGE_EXTS.has(ext) || METADATA_EXTS.has(ext);
    ok ? cb(null, true) : cb(new Error('Unsupported file type'));
  },
  limits: { fileSize: 500 * 1024 * 1024 },
});

const zipStorage = multer.diskStorage({
  destination: async (req, file, cb) => {
    const tmp = path.join(MODELS_DIR, '.tmp_uploads');
    await fs.ensureDir(tmp);
    cb(null, tmp);
  },
  filename: (req, file, cb) => cb(null, uuidv4() + '.zip'),
});

const uploadZip = multer({
  storage: zipStorage,
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    ext === '.zip' ? cb(null, true) : cb(new Error('Only .zip files are allowed'));
  },
  limits: { fileSize: 2 * 1024 * 1024 * 1024 },
});

const folderStorage = multer.diskStorage({
  destination: async (req, file, cb) => {
    const tmp = path.join(MODELS_DIR, '.tmp_uploads', uuidv4());
    await fs.ensureDir(tmp);
    cb(null, tmp);
  },
  filename: (req, file, cb) => cb(null, file.originalname),
});

const uploadFolder = multer({
  storage: folderStorage,
  limits: { fileSize: 500 * 1024 * 1024 },
});
const uploadIncoming = uploadFolder;

const gcodeStorage = multer.diskStorage({
  destination: async (req, file, cb) => {
    const tmp = path.join(MODELS_DIR, '.tmp_uploads');
    await fs.ensureDir(tmp);
    cb(null, tmp);
  },
  filename: (req, file, cb) => cb(null, `${uuidv4()}${path.extname(file.originalname || '.3mf')}`),
});

const uploadGcode = multer({
  storage: gcodeStorage,
  fileFilter: (req, file, cb) => {
    const name = path.basename(file.originalname || '');
    if (!isGcode3mfName(name)) return cb(new Error('Only *.gcode.3mf files are allowed'));
    cb(null, true);
  },
  limits: { fileSize: 2 * 1024 * 1024 * 1024 },
});

// Routes

// GET /api/models
router.get('/', (req, res) => {
  try {
    const { folder, filetype, tag, status, sortBy, sortDir, page = 1, limit = 24 } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);
    res.json(listModels({ folder, filetype, tag, status, sortBy, sortDir, limit: parseInt(limit), offset }));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/models/folders
router.get('/folders', (req, res) => {
  try { res.json(getFolders()); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/models/incoming
router.get('/incoming', async (req, res) => {
  try {
    res.json(await getIncomingPendingItems());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/models/upload-incoming
router.post('/upload-incoming', uploadIncoming.array('files'), async (req, res) => {
  try {
    if (!req.files?.length) return res.status(400).json({ error: 'No files provided' });
    await fs.ensureDir(INCOMING_DIR);

    let relativePaths = [];
    try { relativePaths = JSON.parse(req.body.relativePaths || '[]'); } catch {}

    const moved = [];
    for (let i = 0; i < req.files.length; i++) {
      const file = req.files[i];
      const rel = sanitizeRelativePath(relativePaths[i] || file.originalname || path.basename(file.path))
        || path.basename(file.originalname || file.path);

      const targetBase = path.join(INCOMING_DIR, rel);
      const targetResolved = path.resolve(targetBase);
      const incomingResolved = path.resolve(INCOMING_DIR);
      if (!targetResolved.startsWith(incomingResolved)) {
        throw new Error(`Invalid target path for incoming upload: ${rel}`);
      }

      await fs.ensureDir(path.dirname(targetResolved));
      const target = await ensureUniquePath(targetResolved);
      await fs.move(file.path, target, { overwrite: false });
      moved.push({ name: path.basename(target), path: target });
      audit('info', 'incoming.upload.move', 'Uploaded file moved to INCOMING', {
        sourcePath: file.path,
        destinationPath: target,
        details: { rel },
      });
    }

    const pending = await getIncomingPendingItems();
    res.json({ success: true, moved: moved.length, files: moved, pending });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/models/bulk-action
router.post('/bulk-action', async (req, res) => {
  try {
    const { action, modelIds, options = {} } = req.body || {};
    if (!action || typeof action !== 'string') {
      return res.status(400).json({ error: 'action is required' });
    }
    if (!Array.isArray(modelIds) || modelIds.length === 0) {
      return res.status(400).json({ error: 'modelIds must be a non-empty array' });
    }

    const uniqueIds = [...new Set(modelIds.map(String))];
    const failed = [];
    let affected = 0;
    let skipped = 0;

    if (action === 'delete') {
      const deleteFiles = options.deleteFiles === true;
      for (const id of uniqueIds) {
        try {
          const model = getModel(id);
          if (!model) {
            skipped += 1;
            continue;
          }
          if (deleteFiles) {
            for (const f of model.files || []) {
              await fs.remove(f.filepath).catch(() => {});
              audit('info', 'model.bulk.delete.disk', 'Bulk delete removed file from disk', {
                modelId: id,
                sourcePath: f.filepath,
                details: { filename: f.filename },
              });
            }
          }
          deleteModel(id);
          audit('info', 'model.bulk.delete.db', 'Bulk delete removed model record', {
            modelId: id,
            details: { name: model.name, deleteFiles },
          });
          affected += 1;
        } catch (err) {
          failed.push({ id, error: err.message });
        }
      }
    } else if (action === 'set-status') {
      const status = String(options.status || '').trim();
      if (!status) return res.status(400).json({ error: 'options.status is required for set-status' });
      for (const id of uniqueIds) {
        try {
          const model = getModel(id);
          if (!model) {
            skipped += 1;
            continue;
          }
          updateModelMeta(id, { status });
          audit('info', 'model.bulk.status', 'Bulk status update applied', {
            modelId: id,
            details: { status },
          });
          affected += 1;
        } catch (err) {
          failed.push({ id, error: err.message });
        }
      }
    } else {
      return res.status(400).json({ error: `Unsupported bulk action: ${action}` });
    }

    res.json({
      success: failed.length === 0,
      action,
      total: uniqueIds.length,
      affected,
      skipped,
      failed,
    });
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
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/:id/reindex-folder', async (req, res) => {
  try {
    const report = await reindexModelFolder(req.params.id);
    audit('info', 'model.reindex.folder', 'Manual model folder reindex completed', {
      modelId: req.params.id,
      destinationPath: report.folderPath,
      details: report,
    });
    res.json({ success: true, report });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/thumbnail-from-image', async (req, res) => {
  try {
    const model = getModel(req.params.id);
    if (!model) return res.status(404).json({ error: 'Model not found' });
    const { fileId } = req.body || {};
    if (!fileId) return res.status(400).json({ error: 'fileId is required' });

    const imageFile = (model.image_files || []).find((f) => f.id === fileId);
    if (!imageFile) return res.status(404).json({ error: 'Image file not found on this model' });

    const resolvedPath = await resolveModelFilePath(model, imageFile);
    if (!resolvedPath) return res.status(404).json({ error: 'Image file not found on disk' });
    const imageUrl = toFilesUrl(resolvedPath);
    updateModelMeta(model.id, { thumbnail: imageUrl });
    updateModelFileImages(imageFile.id, { thumbnail: imageUrl, preview: imageUrl });
    res.json({ success: true, imageUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


router.post('/:id/upload-gcode', uploadGcode.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file provided' });
    const model = getModel(req.params.id);
    if (!model) {
      await fs.remove(req.file.path).catch(() => {});
      return res.status(404).json({ error: 'Model not found' });
    }

    const uploaded = await attachGcodeToModel(model, req.file.path, req.file.originalname);
    audit('info', 'model.upload.gcode', 'Uploaded gcode.3mf attached to model', {
      modelId: model.id,
      destinationPath: uploaded.filepath,
      details: { filename: uploaded.filename },
    });
    res.json({ success: true, file: uploaded });
  } catch (err) {
    if (req.file?.path) await fs.remove(req.file.path).catch(() => {});
    res.status(500).json({ error: err.message });
  }
});
// POST /api/models/upload  standard file(s) upload
router.post('/upload', uploadModels.array('files'), async (req, res) => {
  try {
    if (!req.files?.length) return res.status(400).json({ error: 'No files provided' });

    const requestedFolder = (req.body.folder || '').trim();
    let effectiveFolder = requestedFolder;

    if (!effectiveFolder && req.files.length > 0) {
      const preferred = deriveAutoGroupFolder(req.files);
      effectiveFolder = await ensureUniqueSubdir(MODELS_DIR, preferred);
    }
    if (!effectiveFolder) effectiveFolder = `upload_${Date.now()}`;
    await fs.ensureDir(path.join(MODELS_DIR, effectiveFolder, 'files'));
    await fs.ensureDir(path.join(MODELS_DIR, effectiveFolder, 'images'));

    const results = [];
    for (const file of req.files) {
      const ext = path.extname(file.originalname || '').toLowerCase();
      const bucket = classifyUploadExt(ext);
      const relName = stripKnownContainerPrefix(path.basename(file.originalname || file.filename || 'upload.bin'));
      const targetBase = path.join(MODELS_DIR, effectiveFolder, bucket, relName);
      await fs.ensureDir(path.dirname(targetBase));
      const targetPath = await ensureUniquePath(targetBase);
      await fs.move(file.path, targetPath, { overwrite: false });

      await indexFile(targetPath);
      audit('info', 'model.upload.file', 'Uploaded model file indexed', {
        sourcePath: file.path,
        destinationPath: targetPath,
        details: { originalName: file.originalname, folder: effectiveFolder || null },
      });
      results.push({ name: file.originalname, path: targetPath });
    }
    const grouped = findGroupByFolder(effectiveFolder);
    if (grouped?.id) {
      await reindexModelFolder(grouped.id).catch((e) => logger.warn(`Post-upload reindex failed: ${e.message}`));
    }
    audit('info', 'model.upload.batch', 'Upload batch completed', {
      destinationPath: effectiveFolder ? path.join(MODELS_DIR, effectiveFolder) : MODELS_DIR,
      details: { count: results.length, folder: effectiveFolder || null },
    });
    res.json({ success: true, files: results, folder: effectiveFolder || null });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/models/process-incoming
router.post('/process-incoming', async (req, res) => {
  try {
    const report = await processIncomingFolder();
    res.json({ success: true, report });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/models/process-previews
router.post('/process-previews', async (req, res) => {
  try {
    const ids = getDb().prepare('SELECT id FROM models ORDER BY created_at DESC').all().map(r => r.id);
    const report = [];
    for (const id of ids) {
      const r = await processModelPreview(id);
      if (r) report.push(r);
    }
    res.json({ success: true, total: report.length, report });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/models/:id/process-preview
router.post('/:id/process-preview', async (req, res) => {
  try {
    const report = await processModelPreview(req.params.id);
    if (!report) return res.status(404).json({ error: 'Model not found' });
    res.json({ success: true, report });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/models/:id/save-preview
router.post('/:id/save-preview', async (req, res) => {
  try {
    const model = getModel(req.params.id);
    if (!model) return res.status(404).json({ error: 'Model not found' });

    const { fileId, imageData, applyToModel = true } = req.body || {};
    if (!imageData || typeof imageData !== 'string') {
      return res.status(400).json({ error: 'imageData is required' });
    }

    const file = (fileId && model.files?.find(f => f.id === fileId))
      || model.files?.find(f => f.is_primary)
      || model.files?.[0];
    if (!file) return res.status(404).json({ error: 'No model file found' });

    const m = imageData.match(/^data:(image\/png|image\/jpeg);base64,(.+)$/);
    if (!m) return res.status(400).json({ error: 'imageData must be a PNG/JPEG data URL' });
    const ext = m[1] === 'image/jpeg' ? '.jpg' : '.png';
    const buffer = Buffer.from(m[2], 'base64');
    if (!buffer.length) return res.status(400).json({ error: 'Invalid image data' });

    const resolvedPath = await resolveModelFilePath(model, file);
    const fallbackDir = path.join(MODELS_DIR, model.folder || '');
    const targetDir = resolvedPath ? path.dirname(resolvedPath) : fallbackDir;
    await fs.ensureDir(targetDir);

    const base = path.basename(file.filename, path.extname(file.filename));
    const outPath = path.join(targetDir, `${base}.manual.preview${ext}`);
    await fs.writeFile(outPath, buffer);

    const imageUrl = toFilesUrl(outPath);
    updateModelFileImages(file.id, { preview: imageUrl, thumbnail: imageUrl });
    if (applyToModel !== false) {
      updateModelMeta(model.id, { thumbnail: imageUrl });
    }

    audit('info', 'model.preview.manual-save', 'Saved manual preview image from Studio', {
      modelId: model.id,
      destinationPath: outPath,
      details: { fileId: file.id, file: file.filename, applyToModel: applyToModel !== false },
    });

    res.json({ success: true, modelId: model.id, fileId: file.id, imageUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/models/upload-zip
router.post('/upload-zip', uploadZip.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No zip file provided' });
  const zipPath = req.file.path;
  const groupName = req.body.groupName ||
    path.basename(req.file.originalname || 'archive', '.zip').replace(/[_-]+/g, ' ').trim();

  try {
    const AdmZip = require('adm-zip');
    const zip = new AdmZip(zipPath);
    const entries = zip.getEntries();

    // Find top-level folder inside zip (if any)
    const topFolders = new Set();
    for (const e of entries) {
      if (!e.isDirectory) {
        const parts = e.entryName.split('/');
        if (parts.length > 1) topFolders.add(parts[0]);
      }
    }

    // Determine destination folder
    const destFolder = topFolders.size === 1 ? [...topFolders][0] : groupName.replace(/\s+/g, '_');
    const destDir = path.join(MODELS_DIR, destFolder, 'files');
    await fs.ensureDir(destDir);

    // Extract STL/3MF files
    const extracted = [];
    for (const entry of entries) {
      if (entry.isDirectory) continue;
      const ext = path.extname(entry.entryName).toLowerCase();
      if (!['.stl', '.3mf'].includes(ext)) continue;

      // Flatten: strip the common top-level folder if present
      let relName = entry.entryName;
      if (topFolders.size === 1) {
        const prefix = [...topFolders][0] + '/';
        if (relName.startsWith(prefix)) relName = relName.slice(prefix.length);
      }

      const destPath = path.join(destDir, relName);
      await fs.ensureDir(path.dirname(destPath));
      await fs.writeFile(destPath, entry.getData());
      audit('info', 'model.upload.zip.extract', 'ZIP entry extracted', {
        destinationPath: destPath,
        details: { entry: entry.entryName, zip: req.file.originalname },
      });
      extracted.push(destPath);
    }

    // Index each extracted file
    for (const fp of extracted) {
      await indexFile(fp).catch(e => logger.warn(`ZIP index failed: ${e.message}`));
    }

    await fs.remove(zipPath);
    audit('info', 'model.upload.zip', 'ZIP upload completed', {
      sourcePath: zipPath,
      destinationPath: destDir,
      details: { folder: destFolder, files: extracted.length },
    });
    res.json({ success: true, folder: destFolder, files: extracted.length });
  } catch (err) {
    await fs.remove(zipPath).catch(() => {});
    res.status(500).json({ error: err.message });
  }
});

// POST /api/models/upload-folder
// Expects: multipart with files[] + relativePaths (JSON array, same order) + groupName
router.post('/upload-folder', uploadFolder.array('files'), async (req, res) => {
  if (!req.files?.length) return res.status(400).json({ error: 'No files provided' });

  let relativePaths = [];
  try { relativePaths = JSON.parse(req.body.relativePaths || '[]'); } catch {}
  const groupMode = String(req.body.groupMode || 'single');

  // Determine group folder name from first relative path or groupName
  let destFolder = (req.body.groupName || '').trim();
  if (!destFolder && relativePaths[0]) {
    destFolder = relativePaths[0].split('/')[0] || 'upload_' + Date.now();
  }
  if (!destFolder) destFolder = 'upload_' + Date.now();

  try {
    const destDir = path.join(MODELS_DIR, destFolder);
    await fs.ensureDir(destDir);
    await fs.ensureDir(path.join(destDir, 'files'));
    await fs.ensureDir(path.join(destDir, 'images'));

    const indexed = [];
    const imageCandidatesByGroup = new Map();
    const touchedGroups = new Set();
    for (let i = 0; i < req.files.length; i++) {
      const file = req.files[i];
      const ext = path.extname(file.originalname).toLowerCase();

      // Use provided relative path
      let relPath = relativePaths[i] || file.originalname;

      // Strip selected root folder if present
      const rootParts = relPath.split('/');
      if (rootParts[0] === destFolder) rootParts.shift();
      relPath = rootParts.join('/') || file.originalname;

      let targetGroup = destFolder;
      let innerRelPath = relPath;
      if (groupMode === 'split-top-level') {
        if (relPath.includes('/')) {
          const parts = relPath.split('/').filter(Boolean);
          targetGroup = parts[0] || destFolder;
          innerRelPath = parts.slice(1).join('/') || file.originalname;
        } else {
          targetGroup = destFolder;
          innerRelPath = relPath;
        }
      }
      touchedGroups.add(targetGroup);

      const bucket = classifyUploadExt(ext);
      const relSafe = stripKnownContainerPrefix(innerRelPath || file.originalname);
      const targetBase = path.join(MODELS_DIR, targetGroup, bucket, relSafe);
      let destPath = await ensureUniquePath(targetBase);

      await fs.ensureDir(path.dirname(destPath));
      await fs.move(file.path, destPath, { overwrite: false });
      audit('info', 'model.upload.folder.move', 'Folder upload file moved', {
        sourcePath: file.path,
        destinationPath: destPath,
        details: { mode: groupMode, group: destFolder },
      });

      // Determine target model group folder for this path
      const relToModels = path.relative(MODELS_DIR, destPath).replace(/\\/g, '/');
      const groupFolder = relToModels.split('/')[0];

      if (PRINTABLE_EXTS.has(ext)) {
        await indexFile(destPath).catch(e => logger.warn(`Folder index failed: ${e.message}`));
        indexed.push(destPath);
      } else if (IMAGE_EXTS.has(ext)) {
        if (!imageCandidatesByGroup.has(groupFolder)) {
          const imageUrl = '/files/' + encodeURI(relToModels);
          imageCandidatesByGroup.set(groupFolder, imageUrl);
        }
      }
    }

    // Apply uploaded image previews (png/jpg) to grouped models
    for (const [groupFolder, imageUrl] of imageCandidatesByGroup.entries()) {
      const group = findGroupByFolder(groupFolder);
      if (!group?.id) continue;
      updateModelMeta(group.id, { thumbnail: imageUrl });
      const grouped = getModel(group.id);
      const primary = grouped?.files?.find(f => f.is_primary) || grouped?.files?.[0];
      if (primary) {
        updateModelFileImages(primary.id, { preview: imageUrl });
      }
      audit('info', 'model.upload.folder.preview-image', 'Assigned uploaded image as model preview', {
        modelId: group.id,
        sourcePath: imageUrl,
        details: { groupFolder },
      });
    }
    for (const groupFolder of touchedGroups) {
      const group = findGroupByFolder(groupFolder);
      if (group?.id) {
        await reindexModelFolder(group.id).catch((e) => logger.warn(`Folder post-upload reindex failed: ${e.message}`));
      }
    }

    audit('info', 'model.upload.folder', 'Folder upload completed', {
      destinationPath: destDir,
      details: {
        mode: groupMode,
        group: destFolder,
        indexedFiles: indexed.length,
        previewGroups: imageCandidatesByGroup.size,
      },
    });
    res.json({ success: true, folder: destFolder, files: indexed.length, mode: groupMode });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/models/:id
router.patch('/:id', (req, res) => {
  try {
    const { name, description, source_url, designer, thumbnail, status, preferred_filament, is_multicolor } = req.body;
    if (name !== undefined && !String(name).trim()) {
      return res.status(400).json({ error: 'Model name cannot be empty' });
    }
    updateModelMeta(req.params.id, {
      name: name === undefined ? undefined : String(name).trim(),
      description,
      source_url,
      designer,
      thumbnail,
      status,
      preferred_filament: preferred_filament === undefined ? undefined : String(preferred_filament).trim(),
      is_multicolor: is_multicolor === undefined ? undefined : (is_multicolor ? 1 : 0),
    });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// PATCH /api/models/:id/files/:fileId/primary
router.patch('/:id/files/:fileId/primary', (req, res) => {
  try {
    setPrimaryFile(req.params.fileId, req.params.id);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE /api/models/:id/files/:fileId
router.delete('/:id/files/:fileId', async (req, res) => {
  try {
    const model = getModel(req.params.id);
    if (!model) return res.status(404).json({ error: 'Not found' });
    const file = model.files.find(f => f.id === req.params.fileId);
    if (!file) return res.status(404).json({ error: 'File not found' });

    if (req.query.deleteFile === 'true') {
      await fs.remove(file.filepath).catch(() => {});
      audit('info', 'model.file.delete.disk', 'Model file removed from disk', {
        modelId: req.params.id,
        sourcePath: file.filepath,
      });
    }
    deleteModelFile(req.params.fileId);
    audit('info', 'model.file.delete.db', 'Model file record removed', {
      modelId: req.params.id,
      details: { fileId: req.params.fileId, filename: file.filename },
    });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/models/:id/rate
router.post('/:id/rate', (req, res) => {
  try {
    const { rating } = req.body;
    if (rating < 1 || rating > 5) return res.status(400).json({ error: 'Rating must be 1-5' });
    rateModel(req.params.id, parseFloat(rating));
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE /api/models/:id
router.delete('/:id', async (req, res) => {
  try {
    const model = getModel(req.params.id);
    if (!model) return res.status(404).json({ error: 'Not found' });
    if (req.query.deleteFile === 'true') {
      for (const f of getAllModelFiles(model)) {
        await fs.remove(f.filepath).catch(() => {});
        audit('info', 'model.delete.disk', 'Model file removed during model delete', {
          modelId: req.params.id,
          sourcePath: f.filepath,
          details: { filename: f.filename },
        });
      }
    }
    deleteModel(req.params.id);
    audit('info', 'model.delete.db', 'Model removed from library', {
      modelId: req.params.id,
      details: { name: model.name, deleteFiles: req.query.deleteFile === 'true' },
    });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/models/:id/download - downloads primary file
// GET /api/models/:id/files/:fileId/image - inline image stream for gallery/lightbox
router.get('/:id/files/:fileId/image', async (req, res) => {
  try {
    const model = getModel(req.params.id);
    if (!model) return res.status(404).json({ error: 'Not found' });
    const file = [...(model.image_files || []), ...(model.asset_files || [])].find(f => f.id === req.params.fileId);
    if (!file) return res.status(404).json({ error: 'File not found' });

    const ext = path.extname(file.filename || '').toLowerCase();
    const imageExts = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']);
    if (!imageExts.has(ext)) {
      return res.status(400).json({ error: 'File is not an image' });
    }

    const resolvedPath = await resolveModelFilePath(model, file);
    if (!resolvedPath) return res.status(404).json({ error: 'File not found on disk' });
    if (resolvedPath !== path.resolve(file.filepath)) {
      updateModelFilePath(file.id, resolvedPath);
    }

    return res.sendFile(resolvedPath);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/models/:id/download - downloads primary file
router.get('/:id/download', async (req, res) => {
  try {
    const model = getModel(req.params.id);
    if (!model) return res.status(404).json({ error: 'Not found' });
    const primary = model.files.find(f => f.is_primary) || model.files[0];
    if (!primary) return res.status(404).json({ error: 'No files' });
    const resolvedPath = await resolveModelFilePath(model, primary);
    if (!resolvedPath) return res.status(404).json({ error: 'File not found on disk' });
    if (resolvedPath !== path.resolve(primary.filepath)) {
      updateModelFilePath(primary.id, resolvedPath);
      audit('warn', 'model.download.path-repaired', 'Repaired stale file path during download', {
        modelId: req.params.id,
        sourcePath: primary.filepath,
        destinationPath: resolvedPath,
        details: { fileId: primary.id },
      });
    }
    audit('info', 'model.download', 'Downloaded primary model file', {
      modelId: req.params.id,
      sourcePath: resolvedPath,
      details: { fileId: primary.id, filename: primary.filename },
    });
    res.download(resolvedPath, primary.filename);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/models/:id/download/:fileId
router.get('/:id/download/:fileId', async (req, res) => {
  try {
    const model = getModel(req.params.id);
    if (!model) return res.status(404).json({ error: 'Not found' });
    const file = model.files.find(f => f.id === req.params.fileId);
    if (!file) return res.status(404).json({ error: 'File not found' });
    const resolvedPath = await resolveModelFilePath(model, file);
    if (!resolvedPath) return res.status(404).json({ error: 'File not found on disk' });
    if (resolvedPath !== path.resolve(file.filepath)) {
      updateModelFilePath(file.id, resolvedPath);
      audit('warn', 'model.download.path-repaired', 'Repaired stale file path during download', {
        modelId: req.params.id,
        sourcePath: file.filepath,
        destinationPath: resolvedPath,
        details: { fileId: file.id },
      });
    }
    audit('info', 'model.download', 'Downloaded model file', {
      modelId: req.params.id,
      sourcePath: resolvedPath,
      details: { fileId: file.id, filename: file.filename },
    });
    res.download(resolvedPath, file.filename);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── Open in Bambu Studio ──────────────────────────────────────────────────────

router.post('/:id/open-in-slicer', async (req, res) => {
  try {
    const model = getModel(req.params.id);
    if (!model) return res.status(404).json({ error: 'Not found' });

    // Pick the primary printable file (STL or 3MF)
    const primary = model.files?.find(f => f.is_primary) || model.files?.[0];
    if (!primary) return res.status(400).json({ error: 'No printable file found for this model' });
    if (!await fs.pathExists(primary.filepath)) {
      return res.status(404).json({ error: 'File not found on disk: ' + primary.filepath });
    }

    const settings = getSettings();
    const bin = await resolveBambuStudioBin(settings?.tools?.bambuStudioBin || '');

    // Launch detached so the server doesn't wait for the slicer to close
    spawn(bin, [primary.filepath], { detached: true, stdio: 'ignore' }).unref();

    audit('info', 'model.open-in-slicer', 'Opened model in Bambu Studio', {
      modelId: model.id,
      filepath: primary.filepath,
      binary: bin,
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
