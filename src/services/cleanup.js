const fs = require('fs-extra');
const path = require('path');
const crypto = require('crypto');
const { logCleanup } = require('./database');
const { indexFile } = require('./watcher');
const logger = require('./logger');

const MODELS_DIR = process.env.MODELS_DIR || '/data/models';
const SAMBA_DIRS = (process.env.SAMBA_DIRS || '').split(',').map(d => d.trim()).filter(Boolean);
const JUNK_PATTERNS = [
  /^\./, /Thumbs\.db$/i, /desktop\.ini$/i, /\.ds_store$/i,
  /^__MACOSX/, /\.tmp$/i, /\.bak$/i, /\.crdownload$/i,
  /~\$/, /\.part$/i
];
const SUPPORTED_EXTS = ['.stl', '.3mf'];

// ── Rename: clean up garbled filenames ───────────────────────────────────────

function cleanFilename(name) {
  const ext = path.extname(name);
  let base = path.basename(name, ext);

  base = base
    .replace(/[_]+/g, ' ')           // underscores to spaces
    .replace(/[-]+/g, ' ')           // dashes to spaces  
    .replace(/\s{2,}/g, ' ')         // collapse whitespace
    .replace(/^\d+[\s_-]*/,'')       // leading numbers (IDs from Thingiverse etc)
    .replace(/\s*\(?\d+\)?$/, '')    // trailing numbers
    .trim();

  // Title case
  base = base.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');

  return base + ext.toLowerCase();
}

async function renameFiles(dir, dryRun = true) {
  const results = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = await renameFiles(fullPath, dryRun);
      results.push(...sub);
      continue;
    }

    const ext = path.extname(entry.name).toLowerCase();
    if (!SUPPORTED_EXTS.includes(ext)) continue;

    const cleaned = cleanFilename(entry.name);
    if (cleaned === entry.name) continue;

    const newPath = path.join(dir, cleaned);
    results.push({ from: fullPath, to: newPath, action: 'rename' });

    if (!dryRun) {
      // Avoid collision
      const dest = await fs.pathExists(newPath) ? newPath.replace(ext, `_1${ext}`) : newPath;
      await fs.rename(fullPath, dest);
      logCleanup('rename', fullPath, dest, `${entry.name} → ${cleaned}`);
      logger.info(`Renamed: ${entry.name} → ${cleaned}`);
    }
  }
  return results;
}

// ── Delete junk files ─────────────────────────────────────────────────────────

async function deleteJunk(dir, dryRun = true) {
  const results = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const isJunk = JUNK_PATTERNS.some(p => p.test(entry.name));

    if (isJunk) {
      results.push({ path: fullPath, action: 'delete-junk' });
      if (!dryRun) {
        await fs.remove(fullPath);
        logCleanup('delete-junk', fullPath, null, `Junk file removed`);
        logger.info(`Deleted junk: ${fullPath}`);
      }
      continue;
    }

    if (entry.isDirectory()) {
      const sub = await deleteJunk(fullPath, dryRun);
      results.push(...sub);

      // Remove empty directories
      const children = await fs.readdir(fullPath);
      if (children.length === 0) {
        results.push({ path: fullPath, action: 'delete-empty-dir' });
        if (!dryRun) {
          await fs.rmdir(fullPath);
          logCleanup('delete-empty-dir', fullPath, null, 'Empty directory removed');
        }
      }
    }
  }
  return results;
}

// ── Move to library ───────────────────────────────────────────────────────────

async function moveToLibrary(sourceDir, dryRun = true) {
  const results = [];
  if (!SUPPORTED_EXTS.length) return results;

  const entries = await walkDir(sourceDir);
  for (const filepath of entries) {
    const ext = path.extname(filepath).toLowerCase();
    if (!SUPPORTED_EXTS.includes(ext)) continue;
    if (filepath.startsWith(MODELS_DIR)) continue; // already in library

    const filename = path.basename(filepath);
    const dest = path.join(MODELS_DIR, filename);
    results.push({ from: filepath, to: dest, action: 'move-to-library' });

    if (!dryRun) {
      await fs.ensureDir(MODELS_DIR);
      const finalDest = await fs.pathExists(dest) ? dest.replace(ext, `_imported${ext}`) : dest;
      await fs.move(filepath, finalDest, { overwrite: false });
      logCleanup('move-to-library', filepath, finalDest, 'Moved to library');
      await indexFile(finalDest);
      logger.info(`Moved to library: ${filename}`);
    }
  }
  return results;
}

// ── Deduplicate ───────────────────────────────────────────────────────────────

async function deduplicateDir(dir, dryRun = true) {
  const results = [];
  const seen = new Map(); // checksum -> first path

  const entries = await walkDir(dir);
  for (const filepath of entries) {
    const ext = path.extname(filepath).toLowerCase();
    if (!SUPPORTED_EXTS.includes(ext)) continue;

    const buf = await fs.readFile(filepath);
    const checksum = crypto.createHash('md5').update(buf).digest('hex');

    if (seen.has(checksum)) {
      results.push({ path: filepath, duplicate_of: seen.get(checksum), action: 'duplicate' });
      if (!dryRun) {
        await fs.remove(filepath);
        logCleanup('deduplicate', filepath, seen.get(checksum), `Duplicate of ${seen.get(checksum)}`);
        logger.info(`Removed duplicate: ${filepath}`);
      }
    } else {
      seen.set(checksum, filepath);
    }
  }
  return results;
}

// ── Full cleanup run ──────────────────────────────────────────────────────────

async function runFullCleanup(dirs, dryRun = true) {
  const allDirs = dirs || [...(SAMBA_DIRS.length ? SAMBA_DIRS : [MODELS_DIR])];
  const report = { dirs: allDirs, dryRun, actions: [] };

  for (const dir of allDirs) {
    if (!await fs.pathExists(dir)) {
      logger.warn(`Cleanup: directory not found: ${dir}`);
      continue;
    }

    const junk = await deleteJunk(dir, dryRun);
    const renames = await renameFiles(dir, dryRun);
    const moves = await moveToLibrary(dir, dryRun);
    const dupes = await deduplicateDir(dir, dryRun);

    report.actions.push({ dir, junk, renames, moves, dupes });
  }

  return report;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

async function walkDir(dir) {
  const results = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) results.push(...await walkDir(full));
    else results.push(full);
  }
  return results;
}

module.exports = {
  runFullCleanup,
  renameFiles,
  deleteJunk,
  moveToLibrary,
  deduplicateDir,
  cleanFilename
};
