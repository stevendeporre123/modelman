const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../services/database');
const { reprocessModelPrintJobs } = require('../services/filamentUsage');

const router = express.Router();

function normalizePayload(body = {}) {
  const brand = String(body.brand || '').trim();
  const type = String(body.type || '').trim();
  const color = String(body.color || '').trim();
  const weightRaw = Number(body.weight_grams);
  const purchase_date = body.purchase_date ? String(body.purchase_date).trim() : null;
  const price = body.price === '' || body.price === null || body.price === undefined ? null : Number(body.price);
  const store = body.store ? String(body.store).trim() : null;
  const remainingRaw = body.remaining_percent === '' || body.remaining_percent === null || body.remaining_percent === undefined
    ? 100
    : Number(body.remaining_percent);
  const amsSlotRaw = body.ams_slot === '' || body.ams_slot === null || body.ams_slot === undefined
    ? null
    : Number(body.ams_slot);

  if (!brand) throw new Error('brand is required');
  if (!type) throw new Error('type is required');
  if (!color) throw new Error('color is required');
  if (!Number.isFinite(weightRaw) || weightRaw <= 0) throw new Error('weight_grams must be a positive number');
  if (purchase_date && !/^\d{4}-\d{2}-\d{2}$/.test(purchase_date)) throw new Error('purchase_date must be YYYY-MM-DD');
  if (price !== null && (!Number.isFinite(price) || price < 0)) throw new Error('price must be >= 0');
  if (!Number.isFinite(remainingRaw) || remainingRaw < 0 || remainingRaw > 100) throw new Error('remaining_percent must be between 0 and 100');
  if (amsSlotRaw !== null && (!Number.isFinite(amsSlotRaw) || amsSlotRaw < 1 || amsSlotRaw > 4)) throw new Error('ams_slot must be 1..4');

  return {
    brand,
    type,
    color,
    weight_grams: weightRaw,
    remaining_percent: remainingRaw,
    ams_slot: amsSlotRaw,
    purchase_date,
    price,
    store,
  };
}

router.get('/spools', (req, res) => {
  try {
    const rows = getDb().prepare(`
      SELECT
        s.*,
        COALESCE(SUM(e.estimated_grams), 0) AS consumed_grams,
        COUNT(e.id) AS usage_count
      FROM filament_spools s
      LEFT JOIN filament_usage_events e ON e.spool_id = s.id
      GROUP BY s.id
      ORDER BY datetime(s.created_at) DESC, s.brand ASC, s.type ASC, s.color ASC
    `).all();
    const items = rows.map((r) => {
      const rp = Number(r.remaining_percent ?? 100);
      const safeRp = Number.isFinite(rp) ? Math.max(0, Math.min(100, rp)) : 100;
      return {
        ...r,
        remaining_percent: safeRp,
        low_stock: safeRp <= 30,
        consumed_grams: Number(r.consumed_grams || 0),
        usage_count: Number(r.usage_count || 0),
      };
    });
    res.json({ items, total: items.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/spools', (req, res) => {
  try {
    const payload = normalizePayload(req.body);
    const id = uuidv4();
    getDb().prepare(`
      INSERT INTO filament_spools (id, brand, type, color, weight_grams, remaining_percent, ams_slot, purchase_date, price, store, created_at, updated_at)
      VALUES (@id, @brand, @type, @color, @weight_grams, @remaining_percent, @ams_slot, @purchase_date, @price, @store, datetime('now'), datetime('now'))
    `).run({ id, ...payload });
    res.json({ success: true, id });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.patch('/spools/:id', (req, res) => {
  try {
    const existing = getDb().prepare('SELECT * FROM filament_spools WHERE id=?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Spool not found' });

    const merged = {
      brand: req.body.brand !== undefined ? req.body.brand : existing.brand,
      type: req.body.type !== undefined ? req.body.type : existing.type,
      color: req.body.color !== undefined ? req.body.color : existing.color,
      weight_grams: req.body.weight_grams !== undefined ? req.body.weight_grams : existing.weight_grams,
      remaining_percent: req.body.remaining_percent !== undefined ? req.body.remaining_percent : existing.remaining_percent,
      ams_slot: req.body.ams_slot !== undefined ? req.body.ams_slot : existing.ams_slot,
      purchase_date: req.body.purchase_date !== undefined ? req.body.purchase_date : existing.purchase_date,
      price: req.body.price !== undefined ? req.body.price : existing.price,
      store: req.body.store !== undefined ? req.body.store : existing.store,
    };
    const payload = normalizePayload(merged);

    getDb().prepare(`
      UPDATE filament_spools
      SET brand=@brand, type=@type, color=@color, weight_grams=@weight_grams, remaining_percent=@remaining_percent, ams_slot=@ams_slot,
          purchase_date=@purchase_date, price=@price, store=@store, updated_at=datetime('now')
      WHERE id=@id
    `).run({ id: req.params.id, ...payload });
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/spools/:id', (req, res) => {
  try {
    const out = getDb().prepare('DELETE FROM filament_spools WHERE id=?').run(req.params.id);
    if (!out.changes) return res.status(404).json({ error: 'Spool not found' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/stores', (req, res) => {
  try {
    const rows = getDb().prepare(`
      SELECT store, COUNT(*) as count
      FROM filament_spools
      WHERE store IS NOT NULL AND TRIM(store) <> ''
      GROUP BY store
      ORDER BY store COLLATE NOCASE ASC
    `).all();
    res.json({ items: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/brands', (req, res) => {
  try {
    const rows = getDb().prepare(`
      SELECT brand, COUNT(*) as count
      FROM filament_spools
      WHERE brand IS NOT NULL AND TRIM(brand) <> ''
      GROUP BY brand
      ORDER BY brand COLLATE NOCASE ASC
    `).all();
    res.json({ items: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/reprocess-prints', (req, res) => {
  try {
    const report = reprocessModelPrintJobs();
    res.json({ success: true, report });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
