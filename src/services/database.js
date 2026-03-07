const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs-extra');
const { v4: uuidv4 } = require('uuid');
const logger = require('./logger');

const DB_PATH = process.env.DB_PATH || '/data/modelman.db';
let db;
const PRINTABLE_FILETYPES = new Set(['stl', '3mf']);
const IMAGE_FILETYPES = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp']);

// ── Schema ────────────────────────────────────────────────────────────────────

function createSchema() {
  // Step 1: tables (idempotent)
  db.exec(`
    CREATE TABLE IF NOT EXISTS models (
      id           TEXT PRIMARY KEY,
      name         TEXT NOT NULL,
      description  TEXT,
      source_url   TEXT,
      designer     TEXT,
      status       TEXT DEFAULT 'new',
      thumbnail    TEXT,
      folder       TEXT,
      rating       REAL DEFAULT 0,
      rating_count INTEGER DEFAULT 0,
      print_count  INTEGER DEFAULT 0,
      created_at   TEXT DEFAULT (datetime('now')),
      updated_at   TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS model_files (
      id          TEXT PRIMARY KEY,
      model_id    TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
      filename    TEXT NOT NULL,
      filepath    TEXT NOT NULL UNIQUE,
      filetype    TEXT NOT NULL,
      filesize    INTEGER DEFAULT 0,
      checksum    TEXT,
      thumbnail   TEXT,
      preview     TEXT,
      is_primary  INTEGER DEFAULT 0,
      created_at  TEXT DEFAULT (datetime('now'))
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
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      name      TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS model_tags (
      model_id TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
      tag_id   INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
      PRIMARY KEY (model_id, tag_id)
    );

    CREATE TABLE IF NOT EXISTS print_jobs (
      id           TEXT PRIMARY KEY,
      model_id     TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
      status       TEXT DEFAULT 'queued',
      progress     REAL DEFAULT 0,
      filament     TEXT,
      filament_source TEXT,
      selected_file_id TEXT,
      estimated_filament_grams REAL,
      layer_height REAL,
      started_at   TEXT,
      finished_at  TEXT,
      created_at   TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cleanup_log (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      action      TEXT NOT NULL,
      source      TEXT,
      destination TEXT,
      details     TEXT,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS action_log (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      level            TEXT DEFAULT 'info',
      action           TEXT NOT NULL,
      message          TEXT,
      model_id         TEXT,
      source_path      TEXT,
      destination_path TEXT,
      details          TEXT,
      created_at       TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      key        TEXT PRIMARY KEY,
      value      TEXT NOT NULL,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS scad_models (
      id             TEXT PRIMARY KEY,
      name           TEXT NOT NULL,
      filename       TEXT NOT NULL,
      filepath       TEXT NOT NULL UNIQUE,
      folder         TEXT,
      thumbnail      TEXT,
      description    TEXT,
      metadata_json  TEXT,
      tags_json      TEXT,
      rating         REAL DEFAULT 0,
      rating_count   INTEGER DEFAULT 0,
      created_at     TEXT DEFAULT (datetime('now')),
      updated_at     TEXT DEFAULT (datetime('now'))
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS scad_fts USING fts5(
      id UNINDEXED,
      name,
      description,
      folder,
      tags,
      content='',
      contentless_delete=1
    );

    CREATE TABLE IF NOT EXISTS assemblies (
      id                  TEXT PRIMARY KEY,
      name                TEXT NOT NULL,
      filename            TEXT NOT NULL,
      filepath            TEXT NOT NULL UNIQUE,
      folder              TEXT,
      thumbnail           TEXT,
      description         TEXT,
      print_profile       TEXT,
      metadata_json       TEXT,
      tags_json           TEXT,
      preferred_filament  TEXT,
      is_multicolor       INTEGER DEFAULT 0,
      rating              REAL DEFAULT 0,
      rating_count        INTEGER DEFAULT 0,
      created_at          TEXT DEFAULT (datetime('now')),
      updated_at          TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS filament_spools (
      id             TEXT PRIMARY KEY,
      brand          TEXT NOT NULL,
      type           TEXT NOT NULL,
      color          TEXT NOT NULL,
      weight_grams   REAL NOT NULL,
      remaining_percent REAL DEFAULT 100,
      ams_slot       INTEGER,
      purchase_date  TEXT,
      price          REAL,
      store          TEXT,
      created_at     TEXT DEFAULT (datetime('now')),
      updated_at     TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS filament_usage_events (
      id             TEXT PRIMARY KEY,
      spool_id       TEXT REFERENCES filament_spools(id) ON DELETE SET NULL,
      source_kind    TEXT,
      source_id      TEXT,
      print_job_id   TEXT UNIQUE,
      filename       TEXT,
      estimated_grams REAL,
      filament_source TEXT,
      created_at     TEXT DEFAULT (datetime('now'))
    );
  `);

  // Step 2: add columns that may be missing on older DBs (must run before indexes)
  ensureColumn('tags',   'parent_id', 'INTEGER REFERENCES tags(id) ON DELETE SET NULL');
  ensureColumn('models', 'status',    "TEXT DEFAULT 'new'");
  ensureColumn('models', 'preferred_filament', 'TEXT');
  ensureColumn('models', 'is_multicolor', 'INTEGER DEFAULT 0');
  ensureColumn('model_files', 'preview', 'TEXT');
  ensureColumn('model_files', 'is_gcode_3mf', 'INTEGER DEFAULT 0');
  ensureColumn('model_files', 'gcode_info_json', 'TEXT');
  ensureColumn('print_jobs', 'filament_source', 'TEXT');
  ensureColumn('print_jobs', 'selected_file_id', 'TEXT');
  ensureColumn('print_jobs', 'estimated_filament_grams', 'REAL');
  ensureColumn('assemblies', 'tags_json', 'TEXT');
  ensureColumn('assemblies', 'gcode_filename', 'TEXT');
  ensureColumn('assemblies', 'gcode_filepath', 'TEXT');
  ensureColumn('assemblies', 'gcode_info_json', 'TEXT');
  ensureColumn('scad_models', 'tags_json', 'TEXT');
  ensureColumn('filament_spools', 'remaining_percent', 'REAL DEFAULT 100');
  ensureColumn('filament_spools', 'ams_slot', 'INTEGER');

  // Step 3: indexes (after columns exist)
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_models_folder    ON models(folder);
    CREATE INDEX IF NOT EXISTS idx_models_status    ON models(status);
    CREATE INDEX IF NOT EXISTS idx_models_rating    ON models(rating DESC);
    CREATE INDEX IF NOT EXISTS idx_model_files_model ON model_files(model_id);
    CREATE INDEX IF NOT EXISTS idx_model_tags_model  ON model_tags(model_id);
    CREATE INDEX IF NOT EXISTS idx_tags_parent       ON tags(parent_id);
    CREATE INDEX IF NOT EXISTS idx_action_log_created ON action_log(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_action_log_action  ON action_log(action);
    CREATE INDEX IF NOT EXISTS idx_scad_models_name    ON scad_models(name);
    CREATE INDEX IF NOT EXISTS idx_assemblies_name     ON assemblies(name);
    CREATE INDEX IF NOT EXISTS idx_filament_store      ON filament_spools(store);
    CREATE INDEX IF NOT EXISTS idx_filament_brand_type ON filament_spools(brand, type);
    CREATE INDEX IF NOT EXISTS idx_filament_usage_spool ON filament_usage_events(spool_id, created_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS ux_filament_ams_slot ON filament_spools(ams_slot) WHERE ams_slot BETWEEN 1 AND 4;
  `);
}

function ensureColumn(table, column, definition) {
  const exists = db.prepare(
    `SELECT COUNT(*) as c FROM pragma_table_info('${table}') WHERE name=?`
  ).get(column).c > 0;
  if (!exists) {
    db.exec(`ALTER TABLE "${table}" ADD COLUMN ${column} ${definition}`);
    logger.info(`Schema: added column ${table}.${column}`);
  }
}

// ── V1 → V2 Migration ────────────────────────────────────────────────────────

function migrateV1toV2() {
  logger.info('Detected v1 schema — migrating to v2 (multi-file model groups)...');
  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      const v1Models = db.prepare('SELECT * FROM models').all();

      db.exec(`
        CREATE TABLE models_v2 (
          id           TEXT PRIMARY KEY,
          name         TEXT NOT NULL,
          description  TEXT,
          source_url   TEXT,
          designer     TEXT,
          status       TEXT DEFAULT 'new',
          thumbnail    TEXT,
          folder       TEXT,
          rating       REAL DEFAULT 0,
          rating_count INTEGER DEFAULT 0,
          print_count  INTEGER DEFAULT 0,
          created_at   TEXT DEFAULT (datetime('now')),
          updated_at   TEXT DEFAULT (datetime('now'))
        );
        CREATE TABLE model_files (
          id          TEXT PRIMARY KEY,
          model_id    TEXT NOT NULL,
          filename    TEXT NOT NULL,
          filepath    TEXT NOT NULL UNIQUE,
          filetype    TEXT NOT NULL,
          filesize    INTEGER DEFAULT 0,
          checksum    TEXT,
          thumbnail   TEXT,
          is_primary  INTEGER DEFAULT 0,
          created_at  TEXT DEFAULT (datetime('now'))
        );
      `);

      const insertGroup = db.prepare(`
        INSERT INTO models_v2
          (id,name,description,source_url,designer,thumbnail,folder,rating,rating_count,print_count,created_at,updated_at)
        VALUES
          (@id,@name,@description,@source_url,@designer,@thumbnail,@folder,@rating,@rating_count,@print_count,@created_at,@updated_at)
      `);
      const insertFile = db.prepare(`
        INSERT INTO model_files (id,model_id,filename,filepath,filetype,filesize,checksum,thumbnail,is_primary)
        VALUES (@id,@model_id,@filename,@filepath,@filetype,@filesize,@checksum,@thumbnail,1)
      `);

      for (const m of v1Models) {
        insertGroup.run(m);
        insertFile.run({
          id: uuidv4(),
          model_id: m.id,
          filename: m.filename,
          filepath: m.filepath,
          filetype: m.filetype,
          filesize: m.filesize || 0,
          checksum: m.checksum || null,
          thumbnail: m.thumbnail || null,
        });
      }

      db.exec('DROP TABLE models');
      db.exec('ALTER TABLE models_v2 RENAME TO models');
      db.exec('DELETE FROM models_fts');

      logger.info(`Migrated ${v1Models.length} v1 model(s) to v2 groups`);
    })();
  } finally {
    db.pragma('foreign_keys = ON');
  }
}

// ── Init ─────────────────────────────────────────────────────────────────────

function initDatabase() {
  fs.ensureDirSync(path.dirname(DB_PATH));
  db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  const tableExists = db.prepare(
    "SELECT COUNT(*) as c FROM sqlite_master WHERE type='table' AND name='models'"
  ).get().c > 0;

  const needsMigration = tableExists &&
    db.prepare("SELECT COUNT(*) as c FROM pragma_table_info('models') WHERE name='filepath'").get().c > 0;

  if (needsMigration) migrateV1toV2();

  createSchema();
  logger.info(`Database ready at ${DB_PATH}`);
  return db;
}

function getDb() {
  if (!db) throw new Error('Database not initialized');
  return db;
}

// ── Model Groups ──────────────────────────────────────────────────────────────

function createModelGroup({ id, name, folder = null, status = 'new' }) {
  getDb().prepare(
    'INSERT INTO models (id, name, folder, status) VALUES (@id, @name, @folder, @status)'
  ).run({ id, name, folder, status });
  return id;
}

function findGroupByFolder(folder) {
  return getDb().prepare('SELECT id FROM models WHERE folder = ?').get(folder);
}

function getModel(id) {
  const d = getDb();
  const model = d.prepare('SELECT * FROM models WHERE id = ?').get(id);
  if (!model) return null;

  const allFiles = d.prepare(
    'SELECT * FROM model_files WHERE model_id = ? ORDER BY is_primary DESC, filename ASC'
  ).all(id).map((f) => ({
    ...f,
    is_gcode_3mf: !!f.is_gcode_3mf,
    gcode_info: f.gcode_info_json ? safeJsonParse(f.gcode_info_json) : null,
  }));
  const printableFiles = allFiles.filter((f) => PRINTABLE_FILETYPES.has(String(f.filetype || '').toLowerCase()));
  const imageFiles = allFiles.filter((f) => IMAGE_FILETYPES.has(String(f.filetype || '').toLowerCase()));
  const assetFiles = allFiles.filter((f) => !PRINTABLE_FILETYPES.has(String(f.filetype || '').toLowerCase()));

  model.files = printableFiles;
  model.image_files = imageFiles;
  model.asset_files = assetFiles;

  model.tags = d.prepare(`
    SELECT t.name FROM tags t
    JOIN model_tags mt ON mt.tag_id = t.id
    WHERE mt.model_id = ?
    ORDER BY t.name
  `).all(id).map(r => r.name);

  model.file_count = printableFiles.length;
  model.filetypes = [...new Set(printableFiles.map(f => f.filetype))];
  model.filesize = printableFiles.reduce((s, f) => s + (f.filesize || 0), 0);
  return model;
}

function listModels({ folder, filetype, tag, status, sortBy = 'name', sortDir = 'ASC', limit = 50, offset = 0 } = {}) {
  const d = getDb();
  const conditions = [
    `EXISTS (
      SELECT 1
      FROM model_files mf0
      WHERE mf0.model_id = m.id
        AND LOWER(COALESCE(mf0.filetype, '')) IN ('stl','3mf')
    )`
  ];
  const params = [];

  if (folder)   { conditions.push('m.folder = ?'); params.push(folder); }
  if (status)   { conditions.push('m.status = ?'); params.push(status); }
  if (filetype) {
    conditions.push('EXISTS (SELECT 1 FROM model_files mf2 WHERE mf2.model_id=m.id AND mf2.filetype=? AND LOWER(COALESCE(mf2.filetype, \'\')) IN (\'stl\',\'3mf\'))');
    params.push(filetype);
  }
  if (tag) {
    const tagIds = getTagDescendants(tag);
    if (!tagIds.length) return { models: [], total: 0, limit, offset };
    conditions.push(`EXISTS (SELECT 1 FROM model_tags mt2 WHERE mt2.model_id=m.id AND mt2.tag_id IN (${tagIds.map(() => '?').join(',')}))`);
    params.push(...tagIds);
  }

  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  const sortMap = { name: 'm.name', rating: 'm.rating', print_count: 'm.print_count', created_at: 'm.created_at', filesize: 'total_size' };
  const orderBy = sortMap[sortBy] || 'm.name';
  const dir = sortDir === 'DESC' ? 'DESC' : 'ASC';

  const rows = d.prepare(`
    SELECT m.*,
      COUNT(DISTINCT CASE WHEN LOWER(COALESCE(mf.filetype, '')) IN ('stl','3mf') THEN mf.id END) as file_count,
      GROUP_CONCAT(DISTINCT CASE WHEN LOWER(COALESCE(mf.filetype, '')) IN ('stl','3mf') THEN mf.filetype END) as filetypes_csv,
      COALESCE(SUM(CASE WHEN LOWER(COALESCE(mf.filetype, '')) IN ('stl','3mf') THEN mf.filesize ELSE 0 END), 0) as total_size,
      MAX(COALESCE(mf.is_gcode_3mf, 0)) as has_gcode_3mf,
      GROUP_CONCAT(t.name) as tags_csv
    FROM models m
    LEFT JOIN model_files mf ON mf.model_id = m.id
    LEFT JOIN model_tags mt ON mt.model_id = m.id
    LEFT JOIN tags t ON t.id = mt.tag_id
    ${where}
    GROUP BY m.id
    ORDER BY ${orderBy} ${dir}
    LIMIT ? OFFSET ?
  `).all([...params, limit, offset]);

  const total = d.prepare(`SELECT COUNT(*) as c FROM models m ${where}`).get(params).c;

  return {
    models: rows.map(r => ({
      ...r,
      filesize: r.total_size,
      has_gcode_3mf: !!r.has_gcode_3mf,
      filetypes: r.filetypes_csv ? r.filetypes_csv.split(',') : [],
      tags: r.tags_csv ? r.tags_csv.split(',') : [],
    })),
    total, limit, offset
  };
}

function updateModelMeta(id, fields) {
  const allowed = ['name', 'description', 'source_url', 'designer', 'thumbnail', 'status', 'preferred_filament', 'is_multicolor'];
  const updates = [];
  const params = [];
  for (const key of allowed) {
    if (fields[key] !== undefined) { updates.push(`${key}=?`); params.push(fields[key]); }
  }
  if (!updates.length) return;
  params.push(id);
  getDb().prepare(`UPDATE models SET ${updates.join(', ')}, updated_at=datetime('now') WHERE id=?`).run(params);
}

function setGroupThumbnailIfEmpty(id, thumbnail) {
  if (!thumbnail) return;
  getDb().prepare("UPDATE models SET thumbnail=? WHERE id=? AND thumbnail IS NULL").run(thumbnail, id);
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

function incrementPrintCount(modelId) {
  getDb().prepare('UPDATE models SET print_count=print_count+1 WHERE id=?').run(modelId);
}

// ── Model Files ───────────────────────────────────────────────────────────────

function upsertModelFile({
  id, model_id, filename, filepath, filetype, filesize, checksum, thumbnail,
  preview = null, is_primary = 0, is_gcode_3mf = 0, gcode_info = null
}) {
  const d = getDb();
  const existing = d.prepare('SELECT id FROM model_files WHERE filepath=?').get(filepath);
  if (existing) {
    d.prepare(`
      UPDATE model_files SET filesize=@filesize, checksum=@checksum,
        thumbnail=COALESCE(@thumbnail, thumbnail),
        preview=COALESCE(@preview, preview),
        is_gcode_3mf=@is_gcode_3mf,
        gcode_info_json=@gcode_info_json
      WHERE id=@id
    `).run({
      id: existing.id,
      filesize,
      checksum,
      thumbnail,
      preview,
      is_gcode_3mf: is_gcode_3mf ? 1 : 0,
      gcode_info_json: gcode_info ? JSON.stringify(gcode_info) : null,
    });
    return existing.id;
  }
  const isPrimary = d.prepare('SELECT COUNT(*) as c FROM model_files WHERE model_id=?').get(model_id).c === 0 ? 1 : is_primary;
  d.prepare(`
    INSERT INTO model_files (id,model_id,filename,filepath,filetype,filesize,checksum,thumbnail,preview,is_primary,is_gcode_3mf,gcode_info_json)
    VALUES (@id,@model_id,@filename,@filepath,@filetype,@filesize,@checksum,@thumbnail,@preview,@is_primary,@is_gcode_3mf,@gcode_info_json)
  `).run({
    id,
    model_id,
    filename,
    filepath,
    filetype,
    filesize,
    checksum,
    thumbnail,
    preview,
    is_primary: isPrimary,
    is_gcode_3mf: is_gcode_3mf ? 1 : 0,
    gcode_info_json: gcode_info ? JSON.stringify(gcode_info) : null,
  });
  return id;
}

function getModelFileByPath(filepath) {
  return getDb().prepare('SELECT * FROM model_files WHERE filepath=?').get(filepath);
}

function deleteModelFile(fileId) {
  const d = getDb();
  const file = d.prepare('SELECT model_id FROM model_files WHERE id=?').get(fileId);
  d.prepare('DELETE FROM model_files WHERE id=?').run(fileId);
  if (file) {
    const remaining = d.prepare('SELECT COUNT(*) as c FROM model_files WHERE model_id=?').get(file.model_id).c;
    if (remaining === 0) d.prepare('DELETE FROM models WHERE id=?').run(file.model_id);
  }
}

function setPrimaryFile(fileId, modelId) {
  const d = getDb();
  d.prepare('UPDATE model_files SET is_primary=0 WHERE model_id=?').run(modelId);
  d.prepare('UPDATE model_files SET is_primary=1 WHERE id=?').run(fileId);
}

function updateModelFilePath(fileId, filepath) {
  getDb().prepare('UPDATE model_files SET filepath=? WHERE id=?').run(filepath, fileId);
}

function updateModelFileImages(fileId, { thumbnail, preview }) {
  const updates = [];
  const params = [];
  if (thumbnail !== undefined) { updates.push('thumbnail=?'); params.push(thumbnail); }
  if (preview !== undefined) { updates.push('preview=?'); params.push(preview); }
  if (!updates.length) return;
  params.push(fileId);
  getDb().prepare(`UPDATE model_files SET ${updates.join(', ')} WHERE id=?`).run(params);
}

// ── Tags ──────────────────────────────────────────────────────────────────────

function ensureTag(name, parentId = null) {
  const d = getDb();
  const existing = d.prepare('SELECT id FROM tags WHERE name=?').get(name);
  if (existing) return existing.id;
  return d.prepare('INSERT INTO tags (name, parent_id) VALUES (?, ?)').run(name, parentId).lastInsertRowid;
}

function resolveTagName(raw) {
  const parts = raw.trim().toLowerCase().split('/').map(s => s.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const parentId = ensureTag(parts[0], null);
    return ensureTag(parts.slice(1).join('/'), parentId);
  }
  return ensureTag(parts[0] || raw.trim().toLowerCase(), null);
}

function setModelTags(modelId, tagNames) {
  const d = getDb();
  d.prepare('DELETE FROM model_tags WHERE model_id=?').run(modelId);
  for (const name of tagNames) {
    if (!name.trim()) continue;
    const tagId = resolveTagName(name);
    d.prepare('INSERT OR IGNORE INTO model_tags (model_id,tag_id) VALUES (?,?)').run(modelId, tagId);
  }
  rebuildFts(modelId);
}

function getAllTags() {
  return getDb().prepare(`
    SELECT t.id, t.name, t.parent_id, COUNT(mt.model_id) as count
    FROM tags t
    LEFT JOIN model_tags mt ON mt.tag_id = t.id
    GROUP BY t.id
    ORDER BY count DESC, t.name ASC
  `).all();
}

function getTagDescendants(tagName) {
  try {
    return getDb().prepare(`
      WITH RECURSIVE tag_tree(id) AS (
        SELECT id FROM tags WHERE name = ?
        UNION ALL
        SELECT t.id FROM tags t JOIN tag_tree tt ON t.parent_id = tt.id
      )
      SELECT id FROM tag_tree
    `).all(tagName).map(r => r.id);
  } catch { return []; }
}

// ── FTS ───────────────────────────────────────────────────────────────────────

function rebuildFts(modelId) {
  const d = getDb();
  const m = d.prepare('SELECT * FROM models WHERE id=?').get(modelId);
  if (!m) return;
  const tags = d.prepare(
    'SELECT t.name FROM tags t JOIN model_tags mt ON mt.tag_id=t.id WHERE mt.model_id=?'
  ).all(modelId).map(r => r.name).join(' ');
  d.prepare('DELETE FROM models_fts WHERE id=?').run(modelId);
  d.prepare('INSERT INTO models_fts (id,name,description,designer,folder,tags) VALUES (?,?,?,?,?,?)')
    .run(modelId, m.name, m.description || '', m.designer || '', m.folder || '', tags);
}

function searchModels(query, { limit = 50, offset = 0 } = {}) {
  const d = getDb();
  const ftsQuery = query.split(' ').filter(Boolean).map(w => `"${w}"*`).join(' OR ');
  const ids = d.prepare(
    'SELECT id FROM models_fts WHERE models_fts MATCH ? ORDER BY rank LIMIT ? OFFSET ?'
  ).all(ftsQuery, limit, offset).map(r => r.id);
  if (!ids.length) return { models: [], total: 0 };

  const ph = ids.map(() => '?').join(',');
  const rows = d.prepare(`
    SELECT m.*,
      COUNT(DISTINCT mf.id) as file_count,
      GROUP_CONCAT(DISTINCT mf.filetype) as filetypes_csv,
      COALESCE(SUM(mf.filesize), 0) as total_size,
      GROUP_CONCAT(t.name) as tags_csv
    FROM models m
    LEFT JOIN model_files mf ON mf.model_id = m.id
    LEFT JOIN model_tags mt ON mt.model_id = m.id
    LEFT JOIN tags t ON t.id = mt.tag_id
    WHERE m.id IN (${ph})
    GROUP BY m.id
  `).all(ids).map(r => ({
    ...r,
    filesize: r.total_size,
    filetypes: r.filetypes_csv ? r.filetypes_csv.split(',') : [],
    tags: r.tags_csv ? r.tags_csv.split(',') : [],
  }));

  return { models: rows, total: rows.length };
}

// ── Print Jobs ────────────────────────────────────────────────────────────────

function createPrintJob(job) {
  getDb().prepare(
    `INSERT INTO print_jobs (
      id, model_id, status, filament, filament_source, selected_file_id, estimated_filament_grams, layer_height
    ) VALUES (
      @id, @model_id, @status, @filament, @filament_source, @selected_file_id, @estimated_filament_grams, @layer_height
    )`
  ).run(job);
}

function updatePrintJob(id, data) {
  const payload = {
    id,
    status: data?.status ?? null,
    progress: data?.progress ?? null,
    started_at: data?.started_at ?? null,
    finished_at: data?.finished_at ?? null,
  };
  getDb().prepare(`
    UPDATE print_jobs SET status=COALESCE(@status,status), progress=COALESCE(@progress,progress),
      started_at=COALESCE(@started_at,started_at), finished_at=COALESCE(@finished_at,finished_at)
    WHERE id=@id
  `).run(payload);
}

function getPrintJobs(modelId) {
  return getDb().prepare('SELECT * FROM print_jobs WHERE model_id=? ORDER BY created_at DESC').all(modelId);
}

// ── Cleanup Log ───────────────────────────────────────────────────────────────

function logCleanup(action, source, destination, details) {
  getDb().prepare(
    'INSERT INTO cleanup_log (action,source,destination,details) VALUES (?,?,?,?)'
  ).run(action, source, destination, details);
}

function getCleanupLog(limit = 100) {
  return getDb().prepare('SELECT * FROM cleanup_log ORDER BY created_at DESC LIMIT ?').all(limit);
}

function logAction({ level = 'info', action, message = null, modelId = null, sourcePath = null, destinationPath = null, details = null }) {
  getDb().prepare(`
    INSERT INTO action_log (level, action, message, model_id, source_path, destination_path, details)
    VALUES (@level, @action, @message, @modelId, @sourcePath, @destinationPath, @details)
  `).run({
    level,
    action,
    message,
    modelId,
    sourcePath,
    destinationPath,
    details: details ? JSON.stringify(details) : null,
  });
}

function getActionLog({ limit = 200, action = null, level = null } = {}) {
  const conditions = [];
  const params = [];
  if (action) { conditions.push('action = ?'); params.push(action); }
  if (level)  { conditions.push('level = ?');  params.push(level); }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  return getDb().prepare(`
    SELECT *
    FROM action_log
    ${where}
    ORDER BY created_at DESC, id DESC
    LIMIT ?
  `).all([...params, limit]).map(r => ({
    ...r,
    details: r.details ? safeJsonParse(r.details) : null,
  }));
}

function safeJsonParse(v) {
  try { return JSON.parse(v); }
  catch { return v; }
}

// ── SCAD Tags + FTS ───────────────────────────────────────────────────────────

/**
 * Replaces all tags on a scad_models record and rebuilds scad_fts.
 * @param {string} scadId - UUID of the scad_models row.
 * @param {string[]} tagNames - Array of tag strings.
 */
function setScadTags(scadId, tagNames) {
  const tags = tagNames.map(t => String(t).trim().toLowerCase()).filter(Boolean);
  getDb()
    .prepare("UPDATE scad_models SET tags_json=?, updated_at=datetime('now') WHERE id=?")
    .run(JSON.stringify(tags), scadId);
  rebuildScadFts(scadId);
}

/**
 * Rebuilds the scad_fts virtual table row for the given scad model.
 * @param {string} scadId - UUID of the scad_models row.
 */
function rebuildScadFts(scadId) {
  const d = getDb();
  const m = d.prepare('SELECT * FROM scad_models WHERE id=?').get(scadId);
  if (!m) return;
  const tags = m.tags_json ? safeJsonParse(m.tags_json) : [];
  d.prepare('DELETE FROM scad_fts WHERE id=?').run(scadId);
  d.prepare('INSERT INTO scad_fts (id,name,description,folder,tags) VALUES (?,?,?,?,?)')
    .run(scadId, m.name, m.description || '', m.folder || '', Array.isArray(tags) ? tags.join(' ') : '');
}

// ── Stats ──────────────────────────────────────────────────────────────────────

function getStats() {
  const d = getDb();
  const printableExists = `EXISTS (
    SELECT 1
    FROM model_files mf
    WHERE mf.model_id = m.id
      AND LOWER(COALESCE(mf.filetype, '')) IN ('stl','3mf')
  )`;
  const statusCounts = {};
  d.prepare(`SELECT m.status as status, COUNT(*) as c FROM models m WHERE ${printableExists} GROUP BY m.status`).all()
    .forEach(r => { statusCounts[r.status] = r.c; });

  return {
    totalModels:   d.prepare(`SELECT COUNT(*) as c FROM models m WHERE ${printableExists}`).get().c,
    totalFiles:    d.prepare('SELECT COUNT(*) as c FROM model_files').get().c,
    totalStl:      d.prepare("SELECT COUNT(*) as c FROM model_files WHERE filetype='stl'").get().c,
    totalThreeMf:  d.prepare("SELECT COUNT(*) as c FROM model_files WHERE filetype='3mf'").get().c,
    totalTags:     d.prepare('SELECT COUNT(*) as c FROM tags').get().c,
    totalPrints:   d.prepare('SELECT COALESCE(SUM(print_count),0) as c FROM models').get().c,
    statusCounts,
    topRated:      d.prepare('SELECT id,name,rating FROM models WHERE rating_count>0 ORDER BY rating DESC LIMIT 5').all(),
    recentlyAdded: d.prepare('SELECT id,name,created_at FROM models ORDER BY created_at DESC LIMIT 5').all(),
    topTags:       d.prepare('SELECT t.name, COUNT(mt.model_id) as c FROM tags t JOIN model_tags mt ON mt.tag_id=t.id GROUP BY t.id ORDER BY c DESC LIMIT 10').all(),
  };
}

function getFolders() {
  return getDb().prepare(
    `SELECT m.folder, COUNT(*) as count
     FROM models m
     WHERE m.folder IS NOT NULL
       AND EXISTS (
         SELECT 1
         FROM model_files mf
         WHERE mf.model_id = m.id
           AND LOWER(COALESCE(mf.filetype, '')) IN ('stl','3mf')
       )
     GROUP BY m.folder
     ORDER BY m.folder`
  ).all();
}

module.exports = {
  initDatabase, getDb,
  createModelGroup, findGroupByFolder,
  getModel, listModels, updateModelMeta, setGroupThumbnailIfEmpty, rateModel, deleteModel, incrementPrintCount,
  upsertModelFile, getModelFileByPath, deleteModelFile, setPrimaryFile,
  updateModelFilePath,
  updateModelFileImages,
  ensureTag, setModelTags, getAllTags, getTagDescendants,
  rebuildFts, searchModels,
  setScadTags, rebuildScadFts,
  createPrintJob, updatePrintJob, getPrintJobs,
  logCleanup, getCleanupLog,
  logAction, getActionLog,
  getStats, getFolders,
};
