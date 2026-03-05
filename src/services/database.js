const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs-extra');
const logger = require('./logger');

const DB_PATH = process.env.DB_PATH || '/data/modelman.db';
let db;

function initDatabase() {
  fs.ensureDirSync(path.dirname(DB_PATH));
  db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS models (
      id          TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      filename    TEXT NOT NULL,
      filepath    TEXT NOT NULL UNIQUE,
      filetype    TEXT NOT NULL,
      filesize    INTEGER DEFAULT 0,
      checksum    TEXT,
      thumbnail   TEXT,
      description TEXT,
      source_url  TEXT,
      designer    TEXT,
      rating      REAL DEFAULT 0,
      rating_count INTEGER DEFAULT 0,
      print_count INTEGER DEFAULT 0,
      folder      TEXT,
      created_at  TEXT DEFAULT (datetime('now')),
      updated_at  TEXT DEFAULT (datetime('now')),
      indexed_at  TEXT DEFAULT (datetime('now'))
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS models_fts USING fts5(
      id UNINDEXED,
      name,
      description,
      designer,
      folder,
      tags,
      content='',
      contentless_delete=1
    );

    CREATE TABLE IF NOT EXISTS tags (
      id    INTEGER PRIMARY KEY AUTOINCREMENT,
      name  TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS model_tags (
      model_id TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
      tag_id   INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
      PRIMARY KEY (model_id, tag_id)
    );

    CREATE TABLE IF NOT EXISTS print_jobs (
      id          TEXT PRIMARY KEY,
      model_id    TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
      status      TEXT DEFAULT 'queued',
      progress    REAL DEFAULT 0,
      filament    TEXT,
      layer_height REAL,
      started_at  TEXT,
      finished_at TEXT,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cleanup_log (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      action      TEXT NOT NULL,
      source      TEXT,
      destination TEXT,
      details     TEXT,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_models_folder ON models(folder);
    CREATE INDEX IF NOT EXISTS idx_models_filetype ON models(filetype);
    CREATE INDEX IF NOT EXISTS idx_models_rating ON models(rating DESC);
    CREATE INDEX IF NOT EXISTS idx_model_tags_model ON model_tags(model_id);
  `);

  logger.info(`Database ready at ${DB_PATH}`);
  return db;
}

function getDb() {
  if (!db) throw new Error('Database not initialized');
  return db;
}

// ── Models ──────────────────────────────────────────────────────────────────

function upsertModel(model) {
  const d = getDb();
  const existing = d.prepare('SELECT id FROM models WHERE filepath = ?').get(model.filepath);

  if (existing) {
    d.prepare(`
      UPDATE models SET name=@name, filesize=@filesize, checksum=@checksum,
        thumbnail=@thumbnail, updated_at=datetime('now')
      WHERE id=@id
    `).run({ ...model, id: existing.id });
    return existing.id;
  }

  d.prepare(`
    INSERT INTO models (id,name,filename,filepath,filetype,filesize,checksum,folder)
    VALUES (@id,@name,@filename,@filepath,@filetype,@filesize,@checksum,@folder)
  `).run(model);
  return model.id;
}

function getModel(id) {
  const d = getDb();
  const model = d.prepare('SELECT * FROM models WHERE id = ?').get(id);
  if (!model) return null;
  model.tags = d.prepare(`
    SELECT t.name FROM tags t
    JOIN model_tags mt ON mt.tag_id = t.id
    WHERE mt.model_id = ?
  `).all(id).map(r => r.name);
  return model;
}

function listModels({ folder, filetype, tag, sortBy = 'name', sortDir = 'ASC', limit = 50, offset = 0 } = {}) {
  const d = getDb();
  const conditions = [];
  const params = [];

  if (folder) { conditions.push('m.folder = ?'); params.push(folder); }
  if (filetype) { conditions.push('m.filetype = ?'); params.push(filetype); }
  if (tag) {
    conditions.push('EXISTS (SELECT 1 FROM model_tags mt JOIN tags t ON t.id=mt.tag_id WHERE mt.model_id=m.id AND t.name=?)');
    params.push(tag);
  }

  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  const validSort = ['name','rating','print_count','created_at','filesize'].includes(sortBy) ? sortBy : 'name';
  const dir = sortDir === 'DESC' ? 'DESC' : 'ASC';

  const rows = d.prepare(`
    SELECT m.*, GROUP_CONCAT(t.name) as tags_csv
    FROM models m
    LEFT JOIN model_tags mt ON mt.model_id = m.id
    LEFT JOIN tags t ON t.id = mt.tag_id
    ${where}
    GROUP BY m.id
    ORDER BY m.${validSort} ${dir}
    LIMIT ? OFFSET ?
  `).all([...params, limit, offset]);

  const total = d.prepare(`SELECT COUNT(*) as c FROM models m ${where}`).get(params).c;

  return {
    models: rows.map(r => ({ ...r, tags: r.tags_csv ? r.tags_csv.split(',') : [] })),
    total,
    limit,
    offset
  };
}

function updateModelMeta(id, { description, source_url, designer, thumbnail }) {
  getDb().prepare(`
    UPDATE models SET description=COALESCE(@description,description),
      source_url=COALESCE(@source_url,source_url),
      designer=COALESCE(@designer,designer),
      thumbnail=COALESCE(@thumbnail,thumbnail),
      updated_at=datetime('now')
    WHERE id=@id
  `).run({ id, description, source_url, designer, thumbnail });
}

function rateModel(id, rating) {
  const d = getDb();
  const m = d.prepare('SELECT rating, rating_count FROM models WHERE id=?').get(id);
  if (!m) return;
  const newCount = m.rating_count + 1;
  const newRating = ((m.rating * m.rating_count) + rating) / newCount;
  d.prepare('UPDATE models SET rating=?, rating_count=? WHERE id=?').run(newRating, newCount, id);
}

function deleteModel(id) {
  getDb().prepare('DELETE FROM models WHERE id=?').run(id);
}

// ── Tags ─────────────────────────────────────────────────────────────────────

function ensureTag(name) {
  const d = getDb();
  const t = d.prepare('SELECT id FROM tags WHERE name=?').get(name);
  if (t) return t.id;
  return d.prepare('INSERT INTO tags (name) VALUES (?)').run(name).lastInsertRowid;
}

function setModelTags(modelId, tagNames) {
  const d = getDb();
  d.prepare('DELETE FROM model_tags WHERE model_id=?').run(modelId);
  for (const name of tagNames) {
    const tagId = ensureTag(name.trim().toLowerCase());
    d.prepare('INSERT OR IGNORE INTO model_tags (model_id,tag_id) VALUES (?,?)').run(modelId, tagId);
  }
  rebuildFts(modelId);
}

function getAllTags() {
  return getDb().prepare(`
    SELECT t.name, COUNT(mt.model_id) as count
    FROM tags t LEFT JOIN model_tags mt ON mt.tag_id=t.id
    GROUP BY t.id ORDER BY count DESC
  `).all();
}

// ── FTS ──────────────────────────────────────────────────────────────────────

function rebuildFts(modelId) {
  const d = getDb();
  const m = d.prepare('SELECT * FROM models WHERE id=?').get(modelId);
  if (!m) return;
  const tags = d.prepare(`
    SELECT t.name FROM tags t JOIN model_tags mt ON mt.tag_id=t.id WHERE mt.model_id=?
  `).all(modelId).map(r => r.name).join(' ');

  d.prepare('DELETE FROM models_fts WHERE id=?').run(modelId);
  d.prepare(`
    INSERT INTO models_fts (id,name,description,designer,folder,tags)
    VALUES (?,?,?,?,?,?)
  `).run(modelId, m.name, m.description || '', m.designer || '', m.folder || '', tags);
}

function searchModels(query, { limit = 50, offset = 0 } = {}) {
  const d = getDb();
  const ftsQuery = query.split(' ').filter(Boolean).map(w => `"${w}"*`).join(' OR ');
  const ids = d.prepare(`
    SELECT id FROM models_fts WHERE models_fts MATCH ? ORDER BY rank LIMIT ? OFFSET ?
  `).all(ftsQuery, limit, offset).map(r => r.id);

  if (!ids.length) return { models: [], total: 0 };

  const placeholders = ids.map(() => '?').join(',');
  const models = d.prepare(`
    SELECT m.*, GROUP_CONCAT(t.name) as tags_csv
    FROM models m
    LEFT JOIN model_tags mt ON mt.model_id=m.id
    LEFT JOIN tags t ON t.id=mt.tag_id
    WHERE m.id IN (${placeholders})
    GROUP BY m.id
  `).all(ids).map(r => ({ ...r, tags: r.tags_csv ? r.tags_csv.split(',') : [] }));

  return { models, total: models.length };
}

// ── Print Jobs ────────────────────────────────────────────────────────────────

function createPrintJob(job) {
  getDb().prepare(`
    INSERT INTO print_jobs (id,model_id,status,filament,layer_height)
    VALUES (@id,@model_id,@status,@filament,@layer_height)
  `).run(job);
}

function updatePrintJob(id, data) {
  getDb().prepare(`
    UPDATE print_jobs SET status=COALESCE(@status,status),
      progress=COALESCE(@progress,progress),
      started_at=COALESCE(@started_at,started_at),
      finished_at=COALESCE(@finished_at,finished_at)
    WHERE id=@id
  `).run({ id, ...data });
}

function getPrintJobs(modelId) {
  return getDb().prepare('SELECT * FROM print_jobs WHERE model_id=? ORDER BY created_at DESC').all(modelId);
}

function incrementPrintCount(modelId) {
  getDb().prepare('UPDATE models SET print_count=print_count+1 WHERE id=?').run(modelId);
}

// ── Cleanup Log ───────────────────────────────────────────────────────────────

function logCleanup(action, source, destination, details) {
  getDb().prepare(`
    INSERT INTO cleanup_log (action,source,destination,details) VALUES (?,?,?,?)
  `).run(action, source, destination, details);
}

function getCleanupLog(limit = 100) {
  return getDb().prepare('SELECT * FROM cleanup_log ORDER BY created_at DESC LIMIT ?').all(limit);
}

// ── Stats ─────────────────────────────────────────────────────────────────────

function getStats() {
  const d = getDb();
  return {
    totalModels:   d.prepare('SELECT COUNT(*) as c FROM models').get().c,
    totalStl:      d.prepare("SELECT COUNT(*) as c FROM models WHERE filetype='stl'").get().c,
    totalThreeMf:  d.prepare("SELECT COUNT(*) as c FROM models WHERE filetype='3mf'").get().c,
    totalTags:     d.prepare('SELECT COUNT(*) as c FROM tags').get().c,
    totalPrints:   d.prepare('SELECT COALESCE(SUM(print_count),0) as c FROM models').get().c,
    topRated:      d.prepare('SELECT id,name,rating FROM models WHERE rating_count>0 ORDER BY rating DESC LIMIT 5').all(),
    recentlyAdded: d.prepare('SELECT id,name,created_at FROM models ORDER BY created_at DESC LIMIT 5').all(),
    topTags:       d.prepare(`SELECT t.name, COUNT(mt.model_id) as c FROM tags t JOIN model_tags mt ON mt.tag_id=t.id GROUP BY t.id ORDER BY c DESC LIMIT 10`).all(),
  };
}

function getFolders() {
  return getDb().prepare('SELECT DISTINCT folder, COUNT(*) as count FROM models WHERE folder IS NOT NULL GROUP BY folder ORDER BY folder').all();
}

module.exports = {
  initDatabase, getDb,
  upsertModel, getModel, listModels, updateModelMeta, rateModel, deleteModel,
  setModelTags, getAllTags, ensureTag,
  rebuildFts, searchModels,
  createPrintJob, updatePrintJob, getPrintJobs, incrementPrintCount,
  logCleanup, getCleanupLog,
  getStats, getFolders
};
