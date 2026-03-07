const { getDb } = require('./database');
const logger = require('./logger');

// Build default settings from env vars (backward compat for existing docker-compose setups)
function getDefaults() {
  const printers = [];
  if (process.env.BAMBU_HOST) {
    printers.push({
      id: 'env-default',
      name: 'Bambu A1',
      type: 'bambu',
      enabled: true,
      config: {
        host: process.env.BAMBU_HOST,
        serial: process.env.BAMBU_SERIAL || '',
        accessCode: process.env.BAMBU_ACCESS_CODE || '',
        ftpPort: parseInt(process.env.BAMBU_FTP_PORT || '990'),
      },
    });
  }

  const sambaShares = (process.env.SAMBA_DIRS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .map((p, i) => ({
      id: `env-samba-${i}`,
      name: `Share ${i + 1}`,
      path: p,
      watch: true,
      cleanup: true,
    }));

  return {
    printers,
    sambaShares,
    ollama: {
      url: process.env.OLLAMA_URL || '',
      model: process.env.OLLAMA_MODEL || 'llama3',
    },
    cleanup: {
      cron: process.env.CLEANUP_CRON || '0 2 * * *',
    },
    tools: {
      openscadBin:     process.env.OPENSCAD_BIN      || '',
      bambuStudioBin:  process.env.BAMBU_STUDIO_BIN  || '',
    },
  };
}

function getSettings() {
  try {
    const db = getDb();
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('app');
    if (row) {
      const saved = JSON.parse(row.value);
      const defaults = getDefaults();
      return {
        printers:    saved.printers    ?? defaults.printers,
        sambaShares: saved.sambaShares ?? defaults.sambaShares,
        ollama:      { ...defaults.ollama,  ...(saved.ollama  || {}) },
        cleanup:     { ...defaults.cleanup, ...(saved.cleanup || {}) },
        tools:       { ...defaults.tools,   ...(saved.tools || {}) },
      };
    }
  } catch (e) {
    logger.warn('Could not read settings from DB, using env var defaults:', e.message);
  }
  return getDefaults();
}

function saveSettings(settings) {
  const db = getDb();
  db.prepare(`
    INSERT INTO settings (key, value) VALUES ('app', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
  `).run(JSON.stringify(settings));
}

module.exports = { getSettings, saveSettings };
