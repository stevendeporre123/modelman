require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs-extra');
const { initDatabase } = require('./services/database');
const { startWatcher } = require('./services/watcher');
const { initJobs } = require('./jobs/scheduler');
const bambu = require('./services/bambu');
const logger = require('./services/logger');

const modelsRouter   = require('./routes/models');
const tagsRouter     = require('./routes/tags');
const searchRouter   = require('./routes/search');
const bambuRouter    = require('./routes/bambu');
const cleanupRouter  = require('./routes/cleanup');
const statsRouter    = require('./routes/stats');
const settingsRouter = require('./routes/settings');
const logsRouter     = require('./routes/logs');
const scadRouter     = require('./routes/scad');
const assembliesRouter = require('./routes/assemblies');
const filamentRouter = require('./routes/filament');

const app  = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Static files
app.use('/thumbnails', express.static(process.env.THUMBNAIL_DIR || '/data/thumbnails'));
app.use('/files',      express.static(process.env.MODELS_DIR    || '/data/models'));
app.use('/scad-files', express.static(process.env.SCAD_DIR || '/data/scad'));
app.use('/assembly-files', express.static(process.env.ASSEMBLIES_DIR || '/data/assemblies'));

// API routes
app.use('/api/models',   modelsRouter);
app.use('/api/tags',     tagsRouter);
app.use('/api/search',   searchRouter);
app.use('/api/bambu',    bambuRouter);
app.use('/api/cleanup',  cleanupRouter);
app.use('/api/stats',    statsRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/logs',     logsRouter);
app.use('/api/scad',     scadRouter);
app.use('/api/assemblies', assembliesRouter);
app.use('/api/filament', filamentRouter);

// Serve React client in production
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(__dirname, '../client/build')));
  // Express 5 path matching does not accept bare "*" strings.
  app.get(/.*/, (req, res) => {
    res.sendFile(path.join(__dirname, '../client/build/index.html'));
  });
}

async function start() {
  try {
    // Ensure local data directories exist (important for dev without Docker)
    const modelsDir    = process.env.MODELS_DIR    || '/data/models';
    const thumbnailDir = process.env.THUMBNAIL_DIR || '/data/thumbnails';
    const scadDir      = process.env.SCAD_DIR      || '/data/scad';
    const assembliesDir = process.env.ASSEMBLIES_DIR || '/data/assemblies';
    const logDir       = path.dirname(process.env.LOG_FILE || '/data/logs/modelman.log');
    fs.ensureDirSync(modelsDir);
    fs.ensureDirSync(thumbnailDir);
    fs.ensureDirSync(scadDir);
    fs.ensureDirSync(assembliesDir);
    fs.ensureDirSync(logDir);

    await initDatabase();
    logger.info('Database initialized');

    // Init Bambu from saved settings (falls back to env vars)
    bambu.initBambu();

    startWatcher();
    logger.info('File watcher started');

    initJobs();
    logger.info('Scheduled jobs initialized');

    app.listen(PORT, '0.0.0.0', () => {
      logger.info(`ModelMan running on port ${PORT}`);
    });
  } catch (err) {
    logger.error('Failed to start server:', err);
    process.exit(1);
  }
}

start();
