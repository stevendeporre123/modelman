const chokidar = require('chokidar');
const path = require('path');
const fs = require('fs-extra');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const { upsertModel, deleteModel, rebuildFts } = require('./database');
const { generateThumbnail } = require('./thumbnail');
const { autoTagModel } = require('./autotag');
const logger = require('./logger');

const MODELS_DIR = process.env.MODELS_DIR || '/data/models';
const WATCH_DIRS = (process.env.WATCH_DIRS || MODELS_DIR).split(',').map(d => d.trim());
const SUPPORTED = ['.stl', '.3mf'];

let watcher;

async function indexFile(filepath) {
  const ext = path.extname(filepath).toLowerCase();
  if (!SUPPORTED.includes(ext)) return;

  try {
    const stat = await fs.stat(filepath);
    const filename = path.basename(filepath);
    const name = path.basename(filepath, ext)
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // Compute checksum
    const buf = await fs.readFile(filepath);
    const checksum = crypto.createHash('md5').update(buf).digest('hex');

    // Determine folder relative to models dir
    const relDir = path.relative(MODELS_DIR, path.dirname(filepath));
    const folder = relDir && relDir !== '.' ? relDir : null;

    // Generate thumbnail path
    const thumbnailDir = process.env.THUMBNAIL_DIR || '/data/thumbnails';
    await fs.ensureDir(thumbnailDir);
    const thumbnailFile = path.join(thumbnailDir, checksum + '.png');
    let thumbnail = null;

    if (!await fs.pathExists(thumbnailFile)) {
      thumbnail = await generateThumbnail(filepath, thumbnailFile);
    } else {
      thumbnail = '/thumbnails/' + checksum + '.png';
    }

    const modelId = uuidv4();
    const id = upsertModel({
      id: modelId,
      name,
      filename,
      filepath,
      filetype: ext.slice(1),
      filesize: stat.size,
      checksum,
      folder,
      thumbnail
    });

    // Auto-tag in background
    autoTagModel(id, name, filepath).catch(e => logger.warn('Auto-tag failed', { e: e.message }));

    rebuildFts(id);
    logger.info(`Indexed: ${filename}`);
  } catch (err) {
    logger.error(`Failed to index ${filepath}:`, { err: err.message });
  }
}

function startWatcher() {
  fs.ensureDirSync(MODELS_DIR);

  const patterns = WATCH_DIRS.map(d => `${d}/**/*.{stl,3mf,STL,3MF}`);

  watcher = chokidar.watch(patterns, {
    persistent: true,
    ignoreInitial: false,
    awaitWriteFinish: { stabilityThreshold: 2000, pollInterval: 200 },
    ignored: /(^|[/\\])\../
  });

  watcher
    .on('add', filepath => indexFile(filepath))
    .on('change', filepath => indexFile(filepath))
    .on('unlink', filepath => {
      logger.info(`File removed: ${filepath}`);
      // We keep the DB record but mark as missing - clean via UI
    })
    .on('error', err => logger.error('Watcher error:', err));

  logger.info(`Watching: ${WATCH_DIRS.join(', ')}`);
}

function stopWatcher() {
  if (watcher) watcher.close();
}

module.exports = { startWatcher, stopWatcher, indexFile };
