const cron = require('node-cron');
const { runFullCleanup } = require('../services/cleanup');
const logger = require('../services/logger');

function initJobs() {
  // Nightly cleanup at 2am
  const cleanupSchedule = process.env.CLEANUP_CRON || '0 2 * * *';
  cron.schedule(cleanupSchedule, async () => {
    logger.info('Running scheduled cleanup...');
    try {
      const report = await runFullCleanup(null, false); // live run
      const total = report.actions.reduce((sum, r) =>
        sum + r.junk.length + r.renames.length + r.moves.length + r.dupes.length, 0);
      logger.info(`Cleanup complete. ${total} actions performed.`);
    } catch (err) {
      logger.error('Scheduled cleanup failed:', err.message);
    }
  });

  logger.info(`Cleanup job scheduled: ${cleanupSchedule}`);
}

module.exports = { initJobs };
