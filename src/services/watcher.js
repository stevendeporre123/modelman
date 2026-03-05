const chokidar = require('chokidar');
const path = require('path');
const fs = require('fs-extra');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const {
  createModelGroup, findGroupByFolder,
  upsertModelFile, getModelFileByPath,
  setGroupThumbnailIfEmpty, deleteModelFile,
  rebuildFts,
} = require('./database');
const { generateThumbnail, generateStlPreviews } = require('./thumbnail');
const { autoTagModel } = require('./autotag');
const logger = require('./logger');
const { audit } = require('./audit');

const MODELS_DIR = process.env.MODELS_DIR || '/data/models';
const SUPPORTED = ['.stl', '.3mf'];

let mainWatcher;
let incomingWatcher;
let incomingDirPath = path.join(MODELS_DIR, 'INCOMING');
const watcherStats = {
  incomingProcessed: 0,
  lastIncomingProcessAt: null,
  lastIncomingError: null,
};

async function indexFile(filepath) {
  const ext = path.extname(filepath).toLowerCase();
  if (!SUPPORTED.includes(ext)) return;

  try {
    const stat = await fs.stat(filepath);
    const filename = path.basename(filepath);

    const buf = await fs.readFile(filepath);
    const checksum = crypto.createHash('md5').update(buf).digest('hex');

    let thumbnail = null;
    let preview = null;

    if (ext === '.stl') {
      const previews = await generateStlPreviews(filepath);
      thumbnail = previews.thumbnail;
      preview = previews.preview;
    }

    if (!thumbnail) {
      const thumbnailDir = process.env.THUMBNAIL_DIR || '/data/thumbnails';
      await fs.ensureDir(thumbnailDir);
      const thumbnailFile = path.join(thumbnailDir, `${checksum}.png`);
      if (!await fs.pathExists(thumbnailFile)) {
        thumbnail = await generateThumbnail(filepath, thumbnailFile);
      } else {
        thumbnail = `/thumbnails/${checksum}.png`;
      }
    }

    const groupId = await getOrCreateGroup(filepath, ext);
    if (!groupId) return;

    upsertModelFile({
      id: uuidv4(),
      model_id: groupId,
      filename,
      filepath,
      filetype: ext.slice(1),
      filesize: stat.size,
      checksum,
      thumbnail,
      preview,
    });

    setGroupThumbnailIfEmpty(groupId, thumbnail);

    const relPath = path.relative(MODELS_DIR, filepath);
    const groupName = getGroupName(relPath, ext);
    autoTagModel(groupId, groupName, filepath).catch(e => logger.warn('Auto-tag failed', { e: e.message }));
    rebuildFts(groupId);

    logger.info(`Indexed: ${filename}`);
    audit('info', 'watcher.index', 'Watcher indexed file', {
      modelId: groupId,
      sourcePath: filepath,
      details: { filename, checksum, filetype: ext.slice(1), size: stat.size },
    });
  } catch (err) {
    logger.error(`Failed to index ${filepath}:`, { err: err.message });
    audit('error', 'watcher.index.error', 'Watcher failed to index file', {
      sourcePath: filepath,
      details: { error: err.message },
    });
  }
}

function getGroupName(relPath, ext) {
  const parts = relPath.split(path.sep);
  if (parts.length === 1) {
    return path.basename(relPath, ext).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  return parts[0].replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

async function getOrCreateGroup(filepath, ext) {
  const relPath = path.relative(MODELS_DIR, filepath);
  const parts = relPath.split(path.sep);

  if (parts.length === 1) {
    const existing = getModelFileByPath(filepath);
    if (existing) return existing.model_id;

    const name = path.basename(filepath, ext).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    return createModelGroup({ id: uuidv4(), name, folder: null });
  }

  const folder = parts[0];
  const existing = findGroupByFolder(folder);
  if (existing) return existing.id;

  const name = folder.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return createModelGroup({ id: uuidv4(), name, folder });
}

function startWatcher() {
  fs.ensureDirSync(MODELS_DIR);
  fs.ensureDirSync(path.join(MODELS_DIR, 'INCOMING'));

  mainWatcher = chokidar.watch(`${MODELS_DIR}/**/*.{stl,3mf,STL,3MF}`, {
    persistent: true,
    ignoreInitial: false,
    awaitWriteFinish: { stabilityThreshold: 2000, pollInterval: 200 },
    ignored: [/(^|[/\\])\../, /[/\\]INCOMING([/\\]|$)/],
  });

  mainWatcher
    .on('add', fp => indexFile(fp))
    .on('change', fp => indexFile(fp))
    .on('unlink', fp => {
      logger.info(`File removed from disk: ${fp}`);
      const fileRecord = getModelFileByPath(fp);
      if (fileRecord) {
        deleteModelFile(fileRecord.id);
        logger.info(`Removed file record for: ${path.basename(fp)}`);
        audit('info', 'watcher.unlink', 'Watcher removed DB file record after unlink', {
          modelId: fileRecord.model_id,
          sourcePath: fp,
          details: { fileId: fileRecord.id },
        });
      }
    })
    .on('error', err => logger.error('Watcher error:', err));

  startIncomingWatcher();
  logger.info(`Watching: ${MODELS_DIR}`);
}

function startIncomingWatcher() {
  const incomingDir = path.join(MODELS_DIR, 'INCOMING');
  incomingDirPath = incomingDir;

  incomingWatcher = chokidar.watch(`${incomingDir}/**/*.{stl,3mf,STL,3MF}`, {
    persistent: true,
    ignoreInitial: false,
    awaitWriteFinish: { stabilityThreshold: 2000, pollInterval: 200 },
    ignored: /(^|[/\\])\../,
  });

  incomingWatcher
    .on('all', () => {})
    .on('error', err => logger.error('INCOMING watcher error:', err));

  logger.info(`Watching INCOMING: ${incomingDir}`);
}

function toSafeFolderName(value) {
  return String(value || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s/g, '_')
    .slice(0, 80);
}

async function processIncomingFolder() {
  const incomingDir = path.join(MODELS_DIR, 'INCOMING');
  await fs.ensureDir(incomingDir);
  const entries = await fs.readdir(incomingDir, { withFileTypes: true });
  const report = { processed: 0, skipped: 0, errors: [], items: [] };

  for (const entry of entries) {
    const src = path.join(incomingDir, entry.name);
    try {
      if (entry.isDirectory()) {
        const result = await processIncomingDirectory(src, entry.name);
        report.items.push(result);
      } else {
        const ext = path.extname(entry.name).toLowerCase();
        if (ext === '.zip') {
          const result = await processIncomingZip(src, entry.name);
          report.items.push(result);
        } else if (SUPPORTED.includes(ext)) {
          const result = await processIncomingSingleFile(src, entry.name);
          report.items.push(result);
        } else {
          report.skipped += 1;
          continue;
        }
      }
      report.processed += 1;
    } catch (err) {
      report.errors.push({ item: entry.name, error: err.message });
      watcherStats.lastIncomingError = err.message;
      audit('error', 'incoming.process.error', 'Failed processing INCOMING item', {
        sourcePath: src,
        details: { error: err.message, item: entry.name },
      });
    }
  }

  watcherStats.incomingProcessed += report.processed;
  watcherStats.lastIncomingProcessAt = new Date().toISOString();
  if (!report.errors.length) watcherStats.lastIncomingError = null;
  audit('info', 'incoming.process.batch', 'Manual INCOMING processing completed', {
    sourcePath: incomingDir,
    details: report,
  });
  return report;
}

async function processIncomingSingleFile(srcFile, name) {
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  const groupFolder = await ensureUniqueFolderInModels(toSafeFolderName(base) || `incoming_${Date.now()}`);
  const destPath = path.join(MODELS_DIR, groupFolder, name);
  await fs.ensureDir(path.dirname(destPath));
  await fs.move(srcFile, destPath, { overwrite: false });
  await indexFile(destPath);
  audit('info', 'incoming.process.file', 'Processed INCOMING model file', {
    sourcePath: srcFile,
    destinationPath: destPath,
    details: { group: groupFolder },
  });
  return { type: 'file', source: srcFile, destination: destPath, group: groupFolder };
}

async function processIncomingDirectory(srcDir, name) {
  const groupFolder = await ensureUniqueFolderInModels(toSafeFolderName(name) || `incoming_${Date.now()}`);
  const destRoot = path.join(MODELS_DIR, groupFolder);
  await fs.ensureDir(destRoot);

  const files = await walkFiles(srcDir);
  let moved = 0;
  for (const file of files) {
    const ext = path.extname(file).toLowerCase();
    if (!SUPPORTED.includes(ext)) continue;
    const rel = path.relative(srcDir, file);
    const destPath = path.join(destRoot, rel);
    await fs.ensureDir(path.dirname(destPath));
    await fs.move(file, destPath, { overwrite: false });
    await indexFile(destPath);
    moved += 1;
    audit('info', 'incoming.process.dir.file', 'Processed INCOMING subfolder file', {
      sourcePath: file,
      destinationPath: destPath,
      details: { group: groupFolder },
    });
  }
  await fs.remove(srcDir).catch(() => {});
  return { type: 'directory', source: srcDir, destination: destRoot, group: groupFolder, files: moved };
}

async function processIncomingZip(srcZip, name) {
  const AdmZip = require('adm-zip');
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  const groupFolder = await ensureUniqueFolderInModels(toSafeFolderName(base) || `incoming_${Date.now()}`);
  const destRoot = path.join(MODELS_DIR, groupFolder);
  await fs.ensureDir(destRoot);

  const zip = new AdmZip(srcZip);
  const entries = zip.getEntries();
  let extracted = 0;
  for (const entry of entries) {
    if (entry.isDirectory) continue;
    const eext = path.extname(entry.entryName).toLowerCase();
    if (!SUPPORTED.includes(eext)) continue;
    const rel = entry.entryName.replace(/^[/\\]+/, '');
    const destPath = path.join(destRoot, rel);
    await fs.ensureDir(path.dirname(destPath));
    await fs.writeFile(destPath, entry.getData());
    await indexFile(destPath);
    extracted += 1;
    audit('info', 'incoming.process.zip.file', 'Processed INCOMING zip entry', {
      sourcePath: `${srcZip}:${entry.entryName}`,
      destinationPath: destPath,
      details: { group: groupFolder },
    });
  }

  await fs.remove(srcZip).catch(() => {});
  return { type: 'zip', source: srcZip, destination: destRoot, group: groupFolder, files: extracted };
}

async function ensureUniqueFolderInModels(baseName) {
  let folder = baseName;
  let n = 2;
  while (await fs.pathExists(path.join(MODELS_DIR, folder))) {
    folder = `${baseName}_${n++}`;
  }
  return folder;
}

async function walkFiles(root) {
  const out = [];
  const entries = await fs.readdir(root, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(root, e.name);
    if (e.isDirectory()) out.push(...await walkFiles(full));
    else out.push(full);
  }
  return out;
}

function stopWatcher() {
  if (mainWatcher) mainWatcher.close();
  if (incomingWatcher) incomingWatcher.close();
}

function getWatcherStatus() {
  const resolvedModelsDir = path.resolve(MODELS_DIR);
  const resolvedIncoming = path.resolve(incomingDirPath);
  return {
    modelsDir: MODELS_DIR,
    modelsDirFullPath: resolvedModelsDir,
    incoming: {
      path: incomingDirPath,
      fullPath: resolvedIncoming,
      watching: !!incomingWatcher,
      copiedCount: watcherStats.incomingProcessed,
      lastCopiedAt: watcherStats.lastIncomingProcessAt,
      lastError: watcherStats.lastIncomingError,
    },
  };
}

module.exports = { startWatcher, stopWatcher, indexFile, getWatcherStatus, processIncomingFolder };
