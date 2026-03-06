const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs-extra');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../services/database');
const { generateThumbnail } = require('../services/thumbnail');
const bambu = require('../services/bambu');
const { isGcode3mfName, extractGcode3mfInfo } = require('../services/gcode3mf');
const { recordFilamentUsageEvent } = require('../services/filamentUsage');

const router = express.Router();
const ASSEMBLIES_DIR = process.env.ASSEMBLIES_DIR || '/data/assemblies';
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']);
const METADATA_EXTS = new Set(['.json', '.txt', '.md']);

const uploadStorage = multer.diskStorage({
  destination: async (req, file, cb) => {
    const tmp = path.join(ASSEMBLIES_DIR, '.tmp_uploads');
    await fs.ensureDir(tmp);
    cb(null, tmp);
  },
  filename: (req, file, cb) => cb(null, `${uuidv4()}${path.extname(file.originalname || '.3mf')}`),
});
const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: 2 * 1024 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const ok = ext === '.3mf' || IMAGE_EXTS.has(ext) || METADATA_EXTS.has(ext);
    ok ? cb(null, true) : cb(new Error('Unsupported file type'));
  },
});

function toAssemblyRow(row) {
  const gcodeInfo = safeParse(row.gcode_info_json);
  const legacyGcode = isGcode3mfName(row.filename) ? { filename: row.filename, filepath: row.filepath, info: gcodeInfo } : null;
  const gcode = row.gcode_filepath
    ? { filename: row.gcode_filename, filepath: row.gcode_filepath, info: gcodeInfo }
    : legacyGcode;
  return {
    ...row,
    metadata: safeParse(row.metadata_json),
    tags: safeParse(row.tags_json) || [],
    gcode_info: gcode?.info || null,
    gcode_filename: gcode?.filename || null,
    gcode_filepath: gcode?.filepath || null,
    has_gcode_3mf: !!gcode,
  };
}

function toAssemblyUrl(absPath) {
  const rel = path.relative(path.resolve(ASSEMBLIES_DIR), path.resolve(absPath)).replace(/\\/g, '/');
  return `/assembly-files/${encodeURI(rel)}`;
}

function checksumForPath(filepath) {
  return crypto.createHash('md5').update(filepath).digest('hex');
}

function classifyUploadExt(ext) {
  return IMAGE_EXTS.has(String(ext || '').toLowerCase()) ? 'images' : 'files';
}

function stripKnownContainerPrefix(relPath) {
  const cleaned = String(relPath || '').replace(/\\/g, '/');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts[0] === 'files' || parts[0] === 'images') parts.shift();
  return parts.join('/') || path.basename(cleaned);
}

function bucketizeRelativePath(relPath, bucket) {
  const rel = stripKnownContainerPrefix(relPath);
  const parts = rel.split('/').filter(Boolean);
  if (!parts.length) return `${bucket}/upload.bin`;
  if (parts.length === 1) return `${bucket}/${parts[0]}`;
  if (parts[1] === 'files' || parts[1] === 'images') parts.splice(1, 1);
  return [parts[0], bucket, ...parts.slice(1)].join('/');
}

function normalizeFolderFromRel(rel) {
  const parts = String(rel || '').replace(/\\/g, '/').split('/').filter(Boolean);
  if (!parts.length) return null;
  if (parts[0] === 'files' || parts[0] === 'images') {
    const rest = parts.slice(1);
    if (!rest.length) return null;
    const d = path.dirname(rest.join('/')).replace(/\\/g, '/');
    return d === '.' ? null : d;
  }
  if (parts.length >= 2 && (parts[1] === 'files' || parts[1] === 'images')) {
    return parts[0] || null;
  }
  const dir = path.dirname(parts.join('/')).replace(/\\/g, '/');
  return dir === '.' ? null : dir;
}

async function walkFiles(rootDir, ext) {
  const out = [];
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
      else if (path.extname(e.name).toLowerCase() === ext) out.push(full);
    }
  }
  return out;
}

async function findSidecarPreview(filePath) {
  const dir = path.dirname(filePath);
  const base = path.basename(filePath, path.extname(filePath));
  for (const ext of ['.png', '.jpg', '.jpeg']) {
    const candidate = path.join(dir, `${base}${ext}`);
    if (await fs.pathExists(candidate)) return toAssemblyUrl(candidate);
  }
  if (path.basename(dir).toLowerCase() === 'files') {
    const imagesDir = path.join(path.dirname(dir), 'images');
    for (const ext of ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']) {
      const candidate = path.join(imagesDir, `${base}${ext}`);
      if (await fs.pathExists(candidate)) return toAssemblyUrl(candidate);
    }
    try {
      const entries = await fs.readdir(imagesDir, { withFileTypes: true });
      const firstImage = entries.find((e) => e.isFile() && IMAGE_EXTS.has(path.extname(e.name).toLowerCase()));
      if (firstImage) return toAssemblyUrl(path.join(imagesDir, firstImage.name));
    } catch {}
  }
  return null;
}

async function ensureAssemblyPreview(assemblyPath) {
  const sidecar = await findSidecarPreview(assemblyPath);
  if (sidecar) return sidecar;
  const thumbDir = process.env.THUMBNAIL_DIR || '/data/thumbnails';
  await fs.ensureDir(thumbDir);
  const thumbPath = path.join(thumbDir, `${checksumForPath(assemblyPath)}.png`);
  if (!await fs.pathExists(thumbPath)) await generateThumbnail(assemblyPath, thumbPath);
  return `/thumbnails/${path.basename(thumbPath)}`;
}

async function syncAssembliesFolder() {
  await fs.ensureDir(ASSEMBLIES_DIR);
  const db = getDb();
  const allThreeMf = await walkFiles(ASSEMBLIES_DIR, '.3mf');
  const files = [];
  for (const fp of allThreeMf) {
    const base = path.basename(fp);
    if (!isGcode3mfName(base)) {
      files.push(fp);
      continue;
    }
    // If this gcode file is a sidecar for <name>.3mf, do not index it as a separate assembly row.
    const sibling = path.join(path.dirname(fp), base.replace(/\.gcode\.3mf$/i, '.3mf'));
    if (await fs.pathExists(sibling)) continue;
    files.push(fp);
  }
  const seen = new Set(files.map(f => path.resolve(f)));

  for (const fp of files) {
    const resolved = path.resolve(fp);
    const relNorm = path.relative(ASSEMBLIES_DIR, resolved).replace(/\\/g, '/');
    if (relNorm.split('/').includes('.tmp_uploads')) continue;
    if (relNorm.split('/').includes('images')) continue;
    const rel = path.relative(ASSEMBLIES_DIR, resolved).replace(/\\/g, '/');
    const folder = normalizeFolderFromRel(rel);
    const name = path.basename(fp, '.3mf').replace(/[_-]+/g, ' ').trim();
    const thumbnail = await ensureAssemblyPreview(fp);
    const isGcode = isGcode3mfName(path.basename(fp));
    const parsed = isGcode ? await extractGcode3mfInfo(fp) : { info: null };
    db.prepare(`
      INSERT INTO assemblies (id, name, filename, filepath, folder, thumbnail, gcode_filename, gcode_filepath, gcode_info_json, updated_at)
      VALUES (@id, @name, @filename, @filepath, @folder, @thumbnail, @gcode_filename, @gcode_filepath, @gcode_info_json, datetime('now'))
      ON CONFLICT(filepath) DO UPDATE SET
        name=excluded.name,
        filename=excluded.filename,
        folder=excluded.folder,
        thumbnail=COALESCE(excluded.thumbnail, assemblies.thumbnail),
        gcode_filename=COALESCE(excluded.gcode_filename, assemblies.gcode_filename),
        gcode_filepath=COALESCE(excluded.gcode_filepath, assemblies.gcode_filepath),
        gcode_info_json=COALESCE(excluded.gcode_info_json, assemblies.gcode_info_json),
        updated_at=datetime('now')
    `).run({
      id: uuidv4(),
      name,
      filename: path.basename(fp),
      filepath: resolved,
      folder,
      thumbnail,
      gcode_filename: isGcode ? path.basename(fp) : null,
      gcode_filepath: isGcode ? resolved : null,
      gcode_info_json: parsed.info ? JSON.stringify(parsed.info) : null,
    });
  }

  const rows = db.prepare('SELECT id, filepath FROM assemblies').all();
  for (const row of rows) {
    if (!seen.has(path.resolve(row.filepath))) {
      db.prepare('DELETE FROM assemblies WHERE id=?').run(row.id);
    }
  }
}

router.get('/', async (req, res) => {
  try {
    await syncAssembliesFolder();
    const rows = getDb().prepare(`
      SELECT * FROM assemblies
      ORDER BY updated_at DESC, name ASC
    `).all().map(toAssemblyRow);
    res.json({ items: rows, total: rows.length, fullPath: path.resolve(ASSEMBLIES_DIR) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const row = getDb().prepare('SELECT * FROM assemblies WHERE id=?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    res.json(toAssemblyRow(row));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/upload-gcode', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file provided' });
    const row = getDb().prepare('SELECT * FROM assemblies WHERE id=?').get(req.params.id);
    if (!row) {
      await fs.remove(req.file.path).catch(() => {});
      return res.status(404).json({ error: 'Assembly not found' });
    }
    const incoming = path.basename(req.file.originalname || '');
    if (!isGcode3mfName(incoming)) {
      await fs.remove(req.file.path).catch(() => {});
      return res.status(400).json({ error: 'Only *.gcode.3mf files are allowed' });
    }

    const targetDir = row.filepath ? path.dirname(row.filepath) : ASSEMBLIES_DIR;
    const preferredDir = row.folder
      ? path.join(ASSEMBLIES_DIR, row.folder, 'files')
      : (targetDir ? (path.basename(targetDir).toLowerCase() === 'files' ? targetDir : path.join(targetDir, 'files')) : path.join(ASSEMBLIES_DIR, 'files'));
    await fs.ensureDir(preferredDir);
    const base = path.join(preferredDir, incoming);
    let target = base;
    let n = 2;
    while (await fs.pathExists(target)) {
      const ext = path.extname(base);
      const name = base.slice(0, base.length - ext.length);
      target = `${name}_${n++}${ext}`;
    }
    await fs.move(req.file.path, target, { overwrite: false });

    const parsed = await extractGcode3mfInfo(target);
    const preferred = parsed.info?.filamentTypes?.[0] || null;
    getDb().prepare(`
      UPDATE assemblies
      SET gcode_filename=?, gcode_filepath=?, gcode_info_json=?, preferred_filament=COALESCE(preferred_filament, ?), updated_at=datetime('now')
      WHERE id=?
    `).run(path.basename(target), target, parsed.info ? JSON.stringify(parsed.info) : null, preferred, req.params.id);

    res.json({
      success: true,
      gcode_filename: path.basename(target),
      gcode_filepath: target,
      gcode_info: parsed.info,
    });
  } catch (err) {
    if (req.file?.path) await fs.remove(req.file.path).catch(() => {});
    res.status(500).json({ error: err.message });
  }
});

router.post('/upload', upload.array('files'), async (req, res) => {
  try {
    if (!req.files?.length) return res.status(400).json({ error: 'No files provided' });
    await fs.ensureDir(ASSEMBLIES_DIR);

    let relativePaths = [];
    try { relativePaths = JSON.parse(req.body.relativePaths || '[]'); } catch {}

    let moved = 0;
    for (let i = 0; i < req.files.length; i++) {
      const f = req.files[i];
      const relRaw = String(relativePaths[i] || f.originalname || path.basename(f.path)).replace(/\\/g, '/').replace(/^\/+/, '');
      const rel = relRaw.split('/').filter(p => p && p !== '.' && p !== '..').join('/') || path.basename(f.originalname || f.path);
      const ext = path.extname(rel).toLowerCase();
      const bucket = classifyUploadExt(ext);
      const bucketedRel = bucketizeRelativePath(rel, bucket);
      const target = path.resolve(path.join(ASSEMBLIES_DIR, bucketedRel));
      if (!target.startsWith(path.resolve(ASSEMBLIES_DIR))) throw new Error(`Invalid upload path: ${rel}`);
      await fs.ensureDir(path.dirname(target));
      let dest = target;
      let n = 2;
      while (await fs.pathExists(dest)) {
        const ext = path.extname(target);
        const base = target.slice(0, target.length - ext.length);
        dest = `${base}_${n++}${ext}`;
      }
      await fs.move(f.path, dest, { overwrite: false });
      moved += 1;
    }

    await syncAssembliesFolder();
    res.json({ success: true, moved });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/:id', (req, res) => {
  try {
    const { name, description, print_profile, metadata, tags, preferred_filament, is_multicolor } = req.body || {};
    const updates = [];
    const params = [];
    if (name !== undefined) { updates.push('name=?'); params.push(String(name).trim()); }
    if (description !== undefined) { updates.push('description=?'); params.push(description); }
    if (print_profile !== undefined) { updates.push('print_profile=?'); params.push(print_profile); }
    if (preferred_filament !== undefined) { updates.push('preferred_filament=?'); params.push(preferred_filament); }
    if (is_multicolor !== undefined) { updates.push('is_multicolor=?'); params.push(is_multicolor ? 1 : 0); }
    if (metadata !== undefined) { updates.push('metadata_json=?'); params.push(metadata ? JSON.stringify(metadata) : null); }
    if (tags !== undefined) {
      const arr = Array.isArray(tags) ? tags.map(t => String(t).trim()).filter(Boolean) : [];
      updates.push('tags_json=?');
      params.push(arr.length ? JSON.stringify(arr) : null);
    }
    if (!updates.length) return res.json({ success: true });
    params.push(req.params.id);
    getDb().prepare(`UPDATE assemblies SET ${updates.join(', ')}, updated_at=datetime('now') WHERE id=?`).run(params);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/rate', (req, res) => {
  try {
    const rating = Number(req.body?.rating || 0);
    if (rating < 1 || rating > 5) return res.status(400).json({ error: 'Rating must be 1-5' });
    const row = getDb().prepare('SELECT rating, rating_count FROM assemblies WHERE id=?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    const ratingCount = (row.rating_count || 0) + 1;
    const avg = (((row.rating || 0) * (row.rating_count || 0)) + rating) / ratingCount;
    getDb().prepare('UPDATE assemblies SET rating=?, rating_count=?, updated_at=datetime(\'now\') WHERE id=?').run(avg, ratingCount, req.params.id);
    res.json({ success: true, rating: avg, rating_count: ratingCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const row = getDb().prepare('SELECT * FROM assemblies WHERE id=?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    if (req.query.deleteFile === 'true') {
      await fs.remove(row.filepath).catch(() => {});
    }
    getDb().prepare('DELETE FROM assemblies WHERE id=?').run(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/print', async (req, res) => {
  try {
    if (!bambu.isConfigured()) return res.status(503).json({ error: 'Bambu printer not configured' });
    const row = getDb().prepare('SELECT * FROM assemblies WHERE id=?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    const legacyGcodePath = isGcode3mfName(row.filename) ? row.filepath : null;
    const gcodePath = row.gcode_filepath || legacyGcodePath;
    const gcodeName = row.gcode_filename || (legacyGcodePath ? row.filename : null);
    if (!gcodePath || !gcodeName) return res.status(400).json({ error: 'No gcode.3mf file available for this assembly' });
    if (!await fs.pathExists(gcodePath)) return res.status(404).json({ error: 'gcode.3mf file missing on disk' });

    const {
      plateId = 1, bedType = 'auto', layerHeight = 0.2, filamentSource = 'auto',
    } = req.body || {};
    await bambu.sendPrintJob({
      localFilePath: gcodePath,
      filename: gcodeName,
      plateId,
      bedType,
      layerHeight,
      filamentSource,
    });
    let grams = null;
    try {
      const info = safeParse(row.gcode_info_json);
      const n = Number(info?.filamentWeightGrams);
      if (Number.isFinite(n) && n > 0) grams = n;
    } catch {}
    recordFilamentUsageEvent({
      printJobId: null,
      sourceKind: 'assembly',
      sourceId: row.id,
      filename: gcodeName,
      estimatedGrams: grams,
      filamentSource: filamentSource || null,
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;

function safeParse(v) {
  if (!v) return null;
  try { return JSON.parse(v); } catch { return null; }
}
