const { v4: uuidv4 } = require('uuid');
const { getDb } = require('./database');

function parseAmsSlotFromFilamentSource(filamentSource) {
  const raw = String(filamentSource || '').trim();
  let m = raw.match(/^slot:\d+:(\d+)$/i);
  if (m) {
    const slot = Number(m[1]) + 1;
    if (Number.isFinite(slot) && slot >= 1 && slot <= 4) return slot;
  }
  m = raw.match(/^ams_slot:(\d)$/i);
  if (m) {
    const slot = Number(m[1]);
    if (Number.isFinite(slot) && slot >= 1 && slot <= 4) return slot;
  }
  if (/^[1-4]$/.test(raw)) return Number(raw);
  return null;
}

function findSpoolIdForFilamentSource(filamentSource) {
  const d = getDb();
  const slot = parseAmsSlotFromFilamentSource(filamentSource);
  if (!slot) return null;
  const row = d.prepare('SELECT id FROM filament_spools WHERE ams_slot=?').get(slot);
  return row?.id || null;
}

function recordFilamentUsageEvent({
  printJobId = null,
  sourceKind = 'model',
  sourceId = null,
  filename = null,
  estimatedGrams = null,
  filamentSource = null,
  spoolId = null,
  createdAt = null,
}) {
  const d = getDb();
  const grams = Number(estimatedGrams);
  const safeGrams = Number.isFinite(grams) && grams > 0 ? grams : 0;
  const resolvedSpoolId = spoolId || findSpoolIdForFilamentSource(filamentSource);

  const out = d.prepare(`
    INSERT OR IGNORE INTO filament_usage_events (
      id, spool_id, source_kind, source_id, print_job_id, filename, estimated_grams, filament_source, created_at
    ) VALUES (
      @id, @spool_id, @source_kind, @source_id, @print_job_id, @filename, @estimated_grams, @filament_source, COALESCE(@created_at, datetime('now'))
    )
  `).run({
    id: uuidv4(),
    spool_id: resolvedSpoolId,
    source_kind: sourceKind,
    source_id: sourceId,
    print_job_id: printJobId,
    filename,
    estimated_grams: safeGrams,
    filament_source: filamentSource || null,
    created_at: createdAt || null,
  });

  if (!out.changes) return { inserted: false, spoolId: resolvedSpoolId, estimatedGrams: safeGrams };

  if (resolvedSpoolId && safeGrams > 0) {
    const spool = d.prepare('SELECT id, weight_grams FROM filament_spools WHERE id=?').get(resolvedSpoolId);
    if (spool?.weight_grams > 0) {
      const decrement = (safeGrams / spool.weight_grams) * 100;
      d.prepare(`
        UPDATE filament_spools
        SET remaining_percent = MAX(0, COALESCE(remaining_percent, 100) - ?),
            updated_at = datetime('now')
        WHERE id=?
      `).run(decrement, resolvedSpoolId);
    }
  }
  return { inserted: true, spoolId: resolvedSpoolId, estimatedGrams: safeGrams };
}

function estimateFilamentFromModelFile(modelId, selectedFileId = null) {
  const d = getDb();
  const fromFile = (fileId) => {
    if (!fileId) return null;
    const row = d.prepare('SELECT gcode_info_json FROM model_files WHERE id=? AND model_id=?').get(fileId, modelId);
    if (!row?.gcode_info_json) return null;
    try {
      const info = JSON.parse(row.gcode_info_json);
      const grams = Number(info?.filamentWeightGrams);
      return Number.isFinite(grams) && grams > 0 ? grams : null;
    } catch {
      return null;
    }
  };

  const direct = fromFile(selectedFileId);
  if (direct != null) return direct;

  const anyGcode = d.prepare(`
    SELECT gcode_info_json
    FROM model_files
    WHERE model_id=? AND (COALESCE(is_gcode_3mf, 0)=1 OR LOWER(COALESCE(filename,'')) LIKE '%.gcode.3mf')
    ORDER BY is_primary DESC, created_at DESC
    LIMIT 1
  `).get(modelId);
  if (!anyGcode?.gcode_info_json) return null;
  try {
    const info = JSON.parse(anyGcode.gcode_info_json);
    const grams = Number(info?.filamentWeightGrams);
    return Number.isFinite(grams) && grams > 0 ? grams : null;
  } catch {
    return null;
  }
}

function reprocessModelPrintJobs() {
  const d = getDb();
  const jobs = d.prepare(`
    SELECT id, model_id, selected_file_id, estimated_filament_grams, filament_source, filament, created_at
    FROM print_jobs
    ORDER BY datetime(created_at) ASC, id ASC
  `).all();

  let scanned = 0;
  let inserted = 0;
  let skipped = 0;
  let withSpool = 0;
  for (const job of jobs) {
    scanned += 1;
    const grams = Number(job.estimated_filament_grams);
    const estimated = Number.isFinite(grams) && grams > 0
      ? grams
      : estimateFilamentFromModelFile(job.model_id, job.selected_file_id);
    const filamentSource = job.filament_source || job.filament || null;
    const result = recordFilamentUsageEvent({
      printJobId: job.id,
      sourceKind: 'model',
      sourceId: job.model_id,
      filename: null,
      estimatedGrams: estimated,
      filamentSource,
      spoolId: null,
      createdAt: job.created_at || null,
    });
    if (result.inserted) {
      inserted += 1;
      if (result.spoolId) withSpool += 1;
    } else {
      skipped += 1;
    }
  }
  return { scanned, inserted, skipped, withSpool };
}

module.exports = {
  parseAmsSlotFromFilamentSource,
  findSpoolIdForFilamentSource,
  recordFilamentUsageEvent,
  reprocessModelPrintJobs,
};
