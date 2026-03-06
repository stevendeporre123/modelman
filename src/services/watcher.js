const chokidar = require('chokidar');
const path = require('path');
const fs = require('fs-extra');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const {
  createModelGroup, findGroupByFolder,
  upsertModelFile, getModelFileByPath, getModel, updateModelMeta,
  setGroupThumbnailIfEmpty, deleteModelFile,
  rebuildFts,
} = require('./database');
const { generateThumbnail, generateStlPreviews } = require('./thumbnail');
const { autoTagModel } = require('./autotag');
const logger = require('./logger');
const { audit } = require('./audit');
const { isGcode3mfName, extractGcode3mfInfo } = require('./gcode3mf');

const MODELS_DIR = process.env.MODELS_DIR || '/data/models';
const SUPPORTED = ['.stl', '.3mf'];
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']);
const METADATA_EXTS = new Set(['.json', '.txt', '.md']);

let mainWatcher;
let incomingWatcher;
let fullIndexerTimer = null;
let incomingDirPath = path.join(MODELS_DIR, 'INCOMING');
const watcherStats = {
  incomingProcessed: 0,
  lastIncomingProcessAt: null,
  lastIncomingError: null,
  fullReindexRunning: false,
  lastFullReindexAt: null,
  lastFullReindexSummary: null,
  lastFullReindexError: null,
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
    let isGcode3mf = 0;
    let gcodeInfo = null;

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

    if (ext === '.3mf' && isGcode3mfName(filename)) {
      const parsed = await extractGcode3mfInfo(filepath);
      isGcode3mf = parsed.isGcode3mf ? 1 : 0;
      gcodeInfo = parsed.info;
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
      is_gcode_3mf: isGcode3mf,
      gcode_info: gcodeInfo,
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

function toFilesUrl(absPath) {
  const rel = path.relative(path.resolve(MODELS_DIR), path.resolve(absPath)).replace(/\\/g, '/');
  return `/files/${encodeURI(rel)}`;
}

async function indexAssetFile(filepath) {
  try {
    const stat = await fs.stat(filepath);
    const filename = path.basename(filepath);
    const ext = path.extname(filename).toLowerCase();
    if (!IMAGE_EXTS.has(ext) && !METADATA_EXTS.has(ext)) return null;

    const groupId = await getOrCreateGroup(filepath, ext);
    if (!groupId) return null;

    const buf = await fs.readFile(filepath);
    const checksum = crypto.createHash('md5').update(buf).digest('hex');
    const filetype = ext.slice(1);
    const fileUrl = toFilesUrl(filepath);

    const metadataPatch = {};
    if (ext === '.json') {
      try {
        const json = JSON.parse(buf.toString('utf8'));
        if (json && typeof json === 'object') {
          if (typeof json.description === 'string') metadataPatch.description = json.description.trim();
          if (typeof json.designer === 'string') metadataPatch.designer = json.designer.trim();
          if (typeof json.source_url === 'string') metadataPatch.source_url = json.source_url.trim();
          if (typeof json.preferred_filament === 'string') metadataPatch.preferred_filament = json.preferred_filament.trim();
        }
      } catch {
        // Metadata parsing is best-effort and should never break indexing.
      }
    }

    upsertModelFile({
      id: uuidv4(),
      model_id: groupId,
      filename,
      filepath,
      filetype,
      filesize: stat.size,
      checksum,
      thumbnail: IMAGE_EXTS.has(ext) ? fileUrl : null,
      preview: IMAGE_EXTS.has(ext) ? fileUrl : null,
      is_gcode_3mf: 0,
      gcode_info: null,
    });

    const model = getModel(groupId);
    if (IMAGE_EXTS.has(ext) && !model?.thumbnail) {
      updateModelMeta(groupId, { thumbnail: fileUrl });
    }
    if (Object.keys(metadataPatch).length > 0) {
      const safePatch = {};
      const existing = model || getModel(groupId);
      for (const [k, v] of Object.entries(metadataPatch)) {
        if (!existing?.[k] && v) safePatch[k] = v;
      }
      if (Object.keys(safePatch).length > 0) updateModelMeta(groupId, safePatch);
    }
    rebuildFts(groupId);
    return groupId;
  } catch (err) {
    logger.warn('Asset indexing failed', { filepath, error: err.message });
    return null;
  }
}

async function reindexAllModelFiles() {
  if (watcherStats.fullReindexRunning) {
    return { skipped: true, reason: 'already-running' };
  }
  watcherStats.fullReindexRunning = true;
  const summary = {
    indexedPrintables: 0,
    indexedAssets: 0,
    scannedFiles: 0,
    startedAt: new Date().toISOString(),
  };
  try {
    const files = await walkFiles(MODELS_DIR);
    for (const fp of files) {
      const resolved = path.resolve(fp);
      if (resolved.includes(`${path.sep}.`)) continue;
      if (resolved.startsWith(path.resolve(path.join(MODELS_DIR, 'INCOMING')))) continue;
      const ext = path.extname(fp).toLowerCase();
      summary.scannedFiles += 1;
      if (SUPPORTED.includes(ext)) {
        await indexFile(fp);
        summary.indexedPrintables += 1;
      } else if (IMAGE_EXTS.has(ext) || METADATA_EXTS.has(ext)) {
        await indexAssetFile(fp);
        summary.indexedAssets += 1;
      }
    }
    summary.finishedAt = new Date().toISOString();
    watcherStats.lastFullReindexAt = summary.finishedAt;
    watcherStats.lastFullReindexSummary = summary;
    watcherStats.lastFullReindexError = null;
    return summary;
  } catch (err) {
    watcherStats.lastFullReindexError = err.message;
    throw err;
  } finally {
    watcherStats.fullReindexRunning = false;
  }
}

async function reindexModelFolder(modelId) {
  const model = getModel(modelId);
  if (!model) throw new Error('Model not found');
  const primary = model.files?.find((f) => f.is_primary) || model.files?.[0];
  let folderPath = model.folder
    ? path.resolve(path.join(MODELS_DIR, model.folder))
    : (primary?.filepath ? path.dirname(path.resolve(primary.filepath)) : null);
  if (folderPath && ['files', 'images'].includes(path.basename(folderPath).toLowerCase())) {
    folderPath = path.dirname(folderPath);
  }
  if (!folderPath) throw new Error('Model folder not found');
  if (!folderPath.startsWith(path.resolve(MODELS_DIR))) throw new Error('Invalid model folder');
  if (!await fs.pathExists(folderPath)) throw new Error('Model folder does not exist on disk');

  const files = await walkFiles(folderPath);
  const report = { modelId, folderPath, indexedPrintables: 0, indexedAssets: 0, scannedFiles: 0 };
  for (const fp of files) {
    const ext = path.extname(fp).toLowerCase();
    report.scannedFiles += 1;
    if (SUPPORTED.includes(ext)) {
      await indexFile(fp);
      report.indexedPrintables += 1;
    } else if (IMAGE_EXTS.has(ext) || METADATA_EXTS.has(ext)) {
      await indexAssetFile(fp);
      report.indexedAssets += 1;
    }
  }
  return report;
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
  const intervalMs = Math.max(60, parseInt(process.env.BACKGROUND_REINDEX_INTERVAL_SECONDS || '600', 10)) * 1000;
  fullIndexerTimer = setInterval(() => {
    reindexAllModelFiles()
      .then((summary) => {
        if (!summary?.skipped) logger.info('Background model reindex completed', summary);
      })
      .catch((err) => logger.warn('Background model reindex failed', { error: err.message }));
  }, intervalMs);
  // Run one initial pass after startup to pick up sidecars and legacy files.
  setTimeout(() => {
    reindexAllModelFiles()
      .then((summary) => logger.info('Initial model reindex completed', summary))
      .catch((err) => logger.warn('Initial model reindex failed', { error: err.message }));
  }, 5000);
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
        } else if (SUPPORTED.includes(ext) || IMAGE_EXTS.has(ext) || METADATA_EXTS.has(ext)) {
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

function classifyIncomingBucket(ext) {
  if (IMAGE_EXTS.has(ext)) return 'images';
  return 'files';
}

function stripContainerPrefix(relPath) {
  const cleaned = String(relPath || '').replace(/\\/g, '/');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts[0] === 'files' || parts[0] === 'images') parts.shift();
  return parts.join('/') || path.basename(cleaned);
}

async function processIncomingSingleFile(srcFile, name) {
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  const groupFolder = await ensureUniqueFolderInModels(toSafeFolderName(base) || `incoming_${Date.now()}`);
  const bucket = classifyIncomingBucket(ext.toLowerCase());
  const destPath = path.join(MODELS_DIR, groupFolder, bucket, path.basename(name));
  await fs.ensureDir(path.dirname(destPath));
  await fs.move(srcFile, destPath, { overwrite: false });
  if (SUPPORTED.includes(ext.toLowerCase())) await indexFile(destPath);
  else await indexAssetFile(destPath);
  audit('info', 'incoming.process.file', 'Processed INCOMING model file', {
    sourcePath: srcFile,
    destinationPath: destPath,
    details: { group: groupFolder, bucket },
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
    if (!SUPPORTED.includes(ext) && !IMAGE_EXTS.has(ext) && !METADATA_EXTS.has(ext)) continue;
    const rel = stripContainerPrefix(path.relative(srcDir, file));
    const bucket = classifyIncomingBucket(ext);
    const destPath = path.join(destRoot, bucket, rel);
    await fs.ensureDir(path.dirname(destPath));
    await fs.move(file, destPath, { overwrite: false });
    if (SUPPORTED.includes(ext)) await indexFile(destPath);
    else await indexAssetFile(destPath);
    moved += 1;
    audit('info', 'incoming.process.dir.file', 'Processed INCOMING subfolder file', {
      sourcePath: file,
      destinationPath: destPath,
      details: { group: groupFolder, bucket },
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
    if (!SUPPORTED.includes(eext) && !IMAGE_EXTS.has(eext) && !METADATA_EXTS.has(eext)) continue;
    const rel = stripContainerPrefix(entry.entryName.replace(/^[/\\]+/, ''));
    const bucket = classifyIncomingBucket(eext);
    const destPath = path.join(destRoot, bucket, rel);
    await fs.ensureDir(path.dirname(destPath));
    await fs.writeFile(destPath, entry.getData());
    if (SUPPORTED.includes(eext)) await indexFile(destPath);
    else await indexAssetFile(destPath);
    extracted += 1;
    audit('info', 'incoming.process.zip.file', 'Processed INCOMING zip entry', {
      sourcePath: `${srcZip}:${entry.entryName}`,
      destinationPath: destPath,
      details: { group: groupFolder, bucket },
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
  if (fullIndexerTimer) clearInterval(fullIndexerTimer);
  fullIndexerTimer = null;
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
    fullReindex: {
      running: watcherStats.fullReindexRunning,
      lastAt: watcherStats.lastFullReindexAt,
      lastSummary: watcherStats.lastFullReindexSummary,
      lastError: watcherStats.lastFullReindexError,
    }
  };
}

module.exports = {
  startWatcher, stopWatcher, indexFile, getWatcherStatus, processIncomingFolder,
  reindexAllModelFiles, reindexModelFolder,
};
