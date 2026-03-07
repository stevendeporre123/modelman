const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs-extra');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { v4: uuidv4 } = require('uuid');
const {
  getDb, createModelGroup, upsertModelFile, setGroupThumbnailIfEmpty, rebuildFts,
  setScadTags, rebuildScadFts,
} = require('../services/database');
const { generateThumbnail, generateStlPreviews } = require('../services/thumbnail');
const { audit } = require('../services/audit');
const { getSettings } = require('../services/settings');
const { resolveOpenScadBin, renderPreview } = require('../services/openscad');

const router = express.Router();
const SCAD_DIR = process.env.SCAD_DIR || '/data/scad';
const MODELS_DIR = process.env.MODELS_DIR || '/data/models';
const execFileAsync = promisify(execFile);
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']);
const METADATA_EXTS = new Set(['.json', '.txt', '.md']);

const uploadStorage = multer.diskStorage({
  destination: async (req, file, cb) => {
    const tmp = path.join(SCAD_DIR, '.tmp_uploads');
    await fs.ensureDir(tmp);
    cb(null, tmp);
  },
  filename: (req, file, cb) => cb(null, `${uuidv4()}${path.extname(file.originalname || '.scad')}`),
});

const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: 500 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const ok = ext === '.scad' || IMAGE_EXTS.has(ext) || METADATA_EXTS.has(ext);
    ok ? cb(null, true) : cb(new Error('Unsupported file type'));
  },
});

function toScadUrl(absPath) {
  const rel = path.relative(path.resolve(SCAD_DIR), path.resolve(absPath)).replace(/\\/g, '/');
  return `/scad-files/${encodeURI(rel)}`;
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

async function findSidecarPreview(scadPath) {
  const dir = path.dirname(scadPath);
  const base = path.basename(scadPath, path.extname(scadPath));
  for (const ext of ['.png', '.jpg', '.jpeg']) {
    const candidate = path.join(dir, `${base}${ext}`);
    if (await fs.pathExists(candidate)) return toScadUrl(candidate);
  }
  if (path.basename(dir).toLowerCase() === 'files') {
    const imagesDir = path.join(path.dirname(dir), 'images');
    for (const ext of ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']) {
      const candidate = path.join(imagesDir, `${base}${ext}`);
      if (await fs.pathExists(candidate)) return toScadUrl(candidate);
    }
    try {
      const entries = await fs.readdir(imagesDir, { withFileTypes: true });
      const firstImage = entries.find((e) => e.isFile() && IMAGE_EXTS.has(path.extname(e.name).toLowerCase()));
      if (firstImage) return toScadUrl(path.join(imagesDir, firstImage.name));
    } catch {}
  }
  return null;
}

async function ensureScadPreview(scadPath) {
  const sidecar = await findSidecarPreview(scadPath);
  if (sidecar) return sidecar;
  const thumbDir = process.env.THUMBNAIL_DIR || '/data/thumbnails';
  await fs.ensureDir(thumbDir);
  const thumbPath = path.join(thumbDir, `${checksumForPath(scadPath)}.png`);
  if (!await fs.pathExists(thumbPath)) {
    try {
      const preferredBin = String(getSettings()?.tools?.openscadBin || '').trim();
      await renderPreview(scadPath, thumbPath, {}, preferredBin);
    } catch {
      // OpenSCAD not available — fall back to a styled placeholder
      await generateThumbnail(scadPath, thumbPath);
    }
  }
  return `/thumbnails/${path.basename(thumbPath)}`;
}

function parseScadParameters(source) {
  const out = [];
  const lines = String(source || '').split(/\r?\n/);
  // Match top-level variable assignments (not module/function bodies)
  const re = /^\s*([A-Za-z_]\w*)\s*=\s*([^;]+);/;
  for (const line of lines) {
    const m = line.match(re);
    if (!m) continue;
    const name = m[1];
    const raw = m[2].trim();
    // Skip special variables and arrays
    if (name.startsWith('$')) continue;
    if (raw.includes('[') || raw.includes(']')) continue;

    let type = 'string';
    let value = raw;

    if (/^(true|false)$/i.test(raw)) {
      // Boolean literal
      type = 'boolean';
      value = raw.toLowerCase() === 'true';
    } else if (/^-?\d+(\.\d+)?$/.test(raw)) {
      // Numeric literal
      type = 'number';
      value = Number(raw);
    } else {
      // Must be a simple double-quoted string — no inner operators or function calls.
      // Anything else (expressions, computed values, unquoted identifiers) is skipped
      // because it cannot safely be re-passed as a -D argument.
      const q = raw.match(/^"([^"]*)"$/);
      if (!q) continue;
      const inner = q[1];
      // Skip strings that are actually OpenSCAD expressions
      if (/[()=<>&|!+\-*\/]/.test(inner)) continue;
      value = inner;
    }

    out.push({ name, type, value, raw });
  }
  return out;
}

function scadLiteral(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return JSON.stringify(String(value ?? ''));
}

async function syncScadFolder() {
  await fs.ensureDir(SCAD_DIR);
  const db = getDb();
  const files = await walkFiles(SCAD_DIR, '.scad');
  const seen = new Set(files.map(f => path.resolve(f)));

  for (const fp of files) {
    const resolved = path.resolve(fp);
    const rel = path.relative(SCAD_DIR, resolved).replace(/\\/g, '/');
    const parts = rel.split('/').filter(Boolean);
    if (parts.includes('.tmp_uploads')) continue;
    if (parts.includes('images')) continue;
    const folder = normalizeFolderFromRel(rel);
    const name = path.basename(fp, '.scad').replace(/[_-]+/g, ' ').trim();
    const thumbnail = await ensureScadPreview(fp);
    db.prepare(`
      INSERT INTO scad_models (id, name, filename, filepath, folder, thumbnail, updated_at)
      VALUES (@id, @name, @filename, @filepath, @folder, @thumbnail, datetime('now'))
      ON CONFLICT(filepath) DO UPDATE SET
        name=excluded.name,
        filename=excluded.filename,
        folder=excluded.folder,
        thumbnail=COALESCE(excluded.thumbnail, scad_models.thumbnail),
        updated_at=datetime('now')
    `).run({
      id: uuidv4(),
      name,
      filename: path.basename(fp),
      filepath: resolved,
      folder,
      thumbnail,
    });
  }

  const rows = db.prepare('SELECT id, filepath FROM scad_models').all();
  for (const row of rows) {
    if (!seen.has(path.resolve(row.filepath))) {
      db.prepare('DELETE FROM scad_models WHERE id=?').run(row.id);
    }
  }
}

router.post('/', async (req, res) => {
  try {
    const rawName = String(req.body?.name || 'untitled').trim();
    const code    = String(req.body?.code || '');
    if (!code.trim()) return res.status(400).json({ error: 'No SCAD code provided' });

    // Build a safe filename from the given name
    const safeBase = rawName
      .replace(/[^\w\s.\-]/g, '')
      .trim()
      .replace(/\s+/g, '_') || 'untitled';
    const baseFilename = safeBase.endsWith('.scad') ? safeBase : `${safeBase}.scad`;

    await fs.ensureDir(SCAD_DIR);

    // Avoid overwriting an existing file
    let dest = path.join(SCAD_DIR, baseFilename);
    let n = 2;
    while (await fs.pathExists(dest)) {
      const stem = baseFilename.slice(0, baseFilename.length - 5);
      dest = path.join(SCAD_DIR, `${stem}_${n++}.scad`);
    }

    await fs.writeFile(dest, code, 'utf8');
    await syncScadFolder();

    const row = getDb().prepare('SELECT * FROM scad_models WHERE filepath=?').get(path.resolve(dest));
    res.json({ success: true, id: row?.id || null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/', async (req, res) => {
  try {
    await syncScadFolder();
    const rows = getDb().prepare(`
      SELECT * FROM scad_models
      ORDER BY updated_at DESC, name ASC
    `).all().map(r => ({
      ...r,
      metadata: safeParse(r.metadata_json),
      tags: safeParse(r.tags_json) || [],
    }));
    res.json({ items: rows, total: rows.length, fullPath: path.resolve(SCAD_DIR) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const row = getDb().prepare('SELECT * FROM scad_models WHERE id=?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    res.json({ ...row, metadata: safeParse(row.metadata_json), tags: safeParse(row.tags_json) || [] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/:id/parameters', async (req, res) => {
  try {
    const row = getDb().prepare('SELECT * FROM scad_models WHERE id=?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    const source = await fs.readFile(row.filepath, 'utf8');
    const parameters = parseScadParameters(source);
    res.json({ id: row.id, name: row.name, parameters });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/upload', upload.array('files'), async (req, res) => {
  try {
    if (!req.files?.length) return res.status(400).json({ error: 'No files provided' });
    await fs.ensureDir(SCAD_DIR);

    let relativePaths = [];
    try { relativePaths = JSON.parse(req.body.relativePaths || '[]'); } catch {}

    let moved = 0;
    for (let i = 0; i < req.files.length; i++) {
      const f = req.files[i];
      const relRaw = String(relativePaths[i] || f.originalname || path.basename(f.path)).replace(/\\/g, '/').replace(/^\/+/, '');
      const rel = relRaw.split('/').filter(p => p && p !== '.' && p !== '..').join('/') || path.basename(f.originalname || f.path);
      const ext = path.extname(rel).toLowerCase();
      const bucket = classifyUploadExt(ext);
      const target = path.resolve(path.join(SCAD_DIR, bucketizeRelativePath(rel, bucket)));
      if (!target.startsWith(path.resolve(SCAD_DIR))) throw new Error(`Invalid upload path: ${rel}`);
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

    await syncScadFolder();
    res.json({ success: true, moved });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/:id', (req, res) => {
  try {
    const { name, description, metadata } = req.body || {};
    const updates = [];
    const params = [];
    if (name !== undefined) { updates.push('name=?'); params.push(String(name).trim()); }
    if (description !== undefined) { updates.push('description=?'); params.push(description); }
    if (metadata !== undefined) { updates.push('metadata_json=?'); params.push(metadata ? JSON.stringify(metadata) : null); }
    if (!updates.length) return res.json({ success: true });
    params.push(req.params.id);
    getDb().prepare(`UPDATE scad_models SET ${updates.join(', ')}, updated_at=datetime('now') WHERE id=?`).run(params);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/rate', (req, res) => {
  try {
    const rating = Number(req.body?.rating || 0);
    if (rating < 1 || rating > 5) return res.status(400).json({ error: 'Rating must be 1-5' });
    const row = getDb().prepare('SELECT rating, rating_count FROM scad_models WHERE id=?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    const ratingCount = (row.rating_count || 0) + 1;
    const avg = (((row.rating || 0) * (row.rating_count || 0)) + rating) / ratingCount;
    getDb().prepare('UPDATE scad_models SET rating=?, rating_count=?, updated_at=datetime(\'now\') WHERE id=?').run(avg, ratingCount, req.params.id);
    res.json({ success: true, rating: avg, rating_count: ratingCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/save-to-library', async (req, res) => {
  try {
    const row = getDb().prepare('SELECT * FROM scad_models WHERE id=?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    const src = path.resolve(row.filepath);
    if (!await fs.pathExists(src)) return res.status(404).json({ error: 'SCAD file missing on disk' });

    const safeFolder = `PARAMETRIC_${String(row.name || 'scad').replace(/[^\w-]+/g, '_')}`;
    const groupId = createModelGroup({ id: uuidv4(), name: row.name, folder: safeFolder, status: 'new' });
    const destDir = path.join(MODELS_DIR, safeFolder);
    const filesDir = path.join(destDir, 'files');
    await fs.ensureDir(filesDir);
    const scadDestPath = path.join(filesDir, path.basename(src));
    await fs.copy(src, scadDestPath, { overwrite: false });

    const parameters = req.body?.parameters && typeof req.body.parameters === 'object' ? req.body.parameters : {};
    const generatedStlPath = path.join(filesDir, `${path.basename(src, path.extname(src))}.stl`);
    const defArgs = Object.entries(parameters).flatMap(([k, v]) => ['-D', `${k}=${scadLiteral(v)}`]);
    const preferredBin = String(getSettings()?.tools?.openscadBin || '').trim();
    const { binary: openScadCmd } = await resolveOpenScadBin(preferredBin);
    await execFileAsync(openScadCmd, [...defArgs, '-o', generatedStlPath, scadDestPath], { windowsHide: true });
    if (!await fs.pathExists(generatedStlPath)) throw new Error('OpenSCAD did not produce STL output');

    const previews = await generateStlPreviews(generatedStlPath, { force: true });

    upsertModelFile({
      id: uuidv4(),
      model_id: groupId,
      filename: path.basename(generatedStlPath),
      filepath: generatedStlPath,
      filetype: 'stl',
      filesize: (await fs.stat(generatedStlPath)).size,
      checksum: checksumForPath(generatedStlPath),
      thumbnail: previews.thumbnail || row.thumbnail || null,
      preview: previews.preview || row.thumbnail || null,
      is_primary: 1,
    });
    upsertModelFile({
      id: uuidv4(),
      model_id: groupId,
      filename: path.basename(scadDestPath),
      filepath: scadDestPath,
      filetype: 'scad',
      filesize: (await fs.stat(scadDestPath)).size,
      checksum: checksumForPath(scadDestPath),
      thumbnail: row.thumbnail || previews.thumbnail || null,
      preview: row.thumbnail || previews.preview || null,
      is_primary: 0,
    });
    setGroupThumbnailIfEmpty(groupId, previews.thumbnail || row.thumbnail || null);
    rebuildFts(groupId);

    audit('info', 'scad.save-to-library', 'Saved SCAD item to main library', {
      modelId: groupId,
      sourcePath: src,
      destinationPath: generatedStlPath,
      details: { scadId: row.id, generatedStlPath, parameters },
    });
    res.json({ success: true, modelId: groupId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/:id/source', async (req, res) => {
  try {
    const row = getDb().prepare('SELECT filepath FROM scad_models WHERE id=?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    const source = await fs.readFile(row.filepath, 'utf8');
    res.json({ source });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/:id/tags', (req, res) => {
  try {
    const tags = Array.isArray(req.body?.tags) ? req.body.tags : [];
    const row = getDb().prepare('SELECT id FROM scad_models WHERE id=?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    setScadTags(req.params.id, tags);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/render-preview', async (req, res) => {
  try {
    const row = getDb().prepare('SELECT * FROM scad_models WHERE id=?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    const parameters = req.body?.parameters && typeof req.body.parameters === 'object'
      ? req.body.parameters : {};
    const thumbDir = process.env.THUMBNAIL_DIR || '/data/thumbnails';
    await fs.ensureDir(thumbDir);
    const thumbPath = path.join(thumbDir, `${checksumForPath(row.filepath)}.png`);
    const preferredBin = String(getSettings()?.tools?.openscadBin || '').trim();
    await renderPreview(row.filepath, thumbPath, parameters, preferredBin);
    if (!await fs.pathExists(thumbPath)) throw new Error('OpenSCAD produced no output file — check SCAD syntax');
    const thumbnail = `/thumbnails/${path.basename(thumbPath)}`;
    getDb().prepare("UPDATE scad_models SET thumbnail=?, updated_at=datetime('now') WHERE id=?")
      .run(thumbnail, row.id);
    audit('info', 'scad.render-preview', 'Re-rendered SCAD preview', { scadId: row.id, thumbnail });
    res.json({ success: true, thumbnail });
  } catch (err) {
    // Return full message (includes OpenSCAD stderr) so the UI can display it
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const row = getDb().prepare('SELECT * FROM scad_models WHERE id=?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    if (req.query.deleteFile === 'true') {
      await fs.remove(row.filepath).catch(() => {});
    }
    getDb().prepare('DELETE FROM scad_models WHERE id=?').run(req.params.id);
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
