require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const { initDatabase } = require('./services/database');
const { startWatcher } = require('./services/watcher');
const { initJobs } = require('./jobs/scheduler');
const logger = require('./services/logger');

const modelsRouter = require('./routes/models');
const tagsRouter = require('./routes/tags');
const searchRouter = require('./routes/search');
const bambuRouter = require('./routes/bambu');
const cleanupRouter = require('./routes/cleanup');
const statsRouter = require('./routes/stats');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Serve uploaded thumbnails
app.use('/thumbnails', express.static(process.env.THUMBNAIL_DIR || '/data/thumbnails'));
app.use('/files', express.static(process.env.MODELS_DIR || '/data/models'));

// API routes
app.use('/api/models', modelsRouter);
app.use('/api/tags', tagsRouter);
app.use('/api/search', searchRouter);
app.use('/api/bambu', bambuRouter);
app.use('/api/cleanup', cleanupRouter);
app.use('/api/stats', statsRouter);

// Serve React client in production
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(__dirname, '../client/build')));
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '../client/build/index.html'));
  });
}

async function start() {
  try {
    await initDatabase();
    logger.info('Database initialized');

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
