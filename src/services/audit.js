const logger = require('./logger');
const { logAction } = require('./database');

function audit(level, action, message, data = {}) {
  const payload = {
    level: level || 'info',
    action,
    message,
    modelId: data.modelId || null,
    sourcePath: data.sourcePath || null,
    destinationPath: data.destinationPath || null,
    details: data.details || null,
  };

  try {
    logAction(payload);
  } catch (e) {
    logger.warn('Action log DB write failed', { action, error: e.message });
  }

  const logMeta = {
    action,
    modelId: payload.modelId,
    sourcePath: payload.sourcePath,
    destinationPath: payload.destinationPath,
    details: payload.details,
  };

  if (level === 'error') logger.error(message, logMeta);
  else if (level === 'warn') logger.warn(message, logMeta);
  else logger.info(message, logMeta);
}

module.exports = { audit };
