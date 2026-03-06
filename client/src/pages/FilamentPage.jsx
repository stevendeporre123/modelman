import { useEffect, useMemo, useState } from 'react';
import feather from 'feather-icons';
import { Droplets, Plus, RefreshCw, Save, X } from 'lucide-react';
import DataTable from '../components/DataTable';
import { filamentApi } from '../lib/api';

const DEFAULT_TYPES = ['PLA', 'PLA+', 'PETG', 'ABS', 'ASA', 'TPU', 'Nylon', 'PC', 'PVB', 'HIPS'];
const DEFAULT_COLORS = [
  { label: 'Black', hex: '#111111' },
  { label: 'White', hex: '#f5f5f5' },
  { label: 'Gray', hex: '#9ca3af' },
  { label: 'Red', hex: '#dc2626' },
  { label: 'Orange', hex: '#f97316' },
  { label: 'Yellow', hex: '#facc15' },
  { label: 'Green', hex: '#16a34a' },
  { label: 'Blue', hex: '#2563eb' },
  { label: 'Purple', hex: '#7c3aed' },
  { label: 'Brown', hex: '#8b5e3c' },
  { label: 'Transparent', hex: '#cbd5e1' },
];

function emptyDraft() {
  return {
    brand: '',
    type: 'PLA',
    color: '#111111',
    weight_grams: '',
    remaining_percent: 100,
    ams_slot: '',
    purchase_date: '',
    price: '',
    store: '',
  };
}

function esc(v) {
  return String(v || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function isHexColor(v) {
  return /^#[0-9a-fA-F]{6}$/.test(String(v || '').trim());
}

function iconSvg(name) {
  return feather.icons[name]
    ? feather.icons[name].toSvg({ width: 14, height: 14, 'stroke-width': 2 })
    : '';
}

export default function FilamentPage() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [spools, setSpools] = useState([]);
  const [stores, setStores] = useState([]);
  const [brands, setBrands] = useState([]);
  const [draft, setDraft] = useState(emptyDraft());
  const [editingId, setEditingId] = useState('');
  const [modalOpen, setModalOpen] = useState(false);

  const typeOptions = useMemo(() => {
    const fromData = (spools || []).map((s) => String(s.type || '').trim()).filter(Boolean);
    return [...new Set([...DEFAULT_TYPES, ...fromData])];
  }, [spools]);

  const load = async () => {
    const [spoolRes, storeRes, brandRes] = await Promise.all([
      filamentApi.listSpools(),
      filamentApi.stores(),
      filamentApi.brands(),
    ]);
    setSpools(spoolRes.items || []);
    setStores((storeRes.items || []).map((x) => x.store).filter(Boolean));
    setBrands((brandRes.items || []).map((x) => x.brand).filter(Boolean));
  };

  useEffect(() => {
    (async () => {
      await filamentApi.reprocessPrints().catch(() => {});
      await load();
      setLoading(false);
    })();
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  const openCreate = () => {
    setEditingId('');
    setDraft(emptyDraft());
    setModalOpen(true);
  };

  const openEdit = (id) => {
    const item = spools.find((s) => s.id === id);
    if (!item) return;
    setEditingId(item.id);
    setDraft({
      brand: item.brand || '',
      type: item.type || 'PLA',
      color: isHexColor(item.color) ? item.color : '#111111',
      weight_grams: item.weight_grams ?? '',
      remaining_percent: item.remaining_percent ?? 100,
      ams_slot: item.ams_slot ?? '',
      purchase_date: item.purchase_date || '',
      price: item.price ?? '',
      store: item.store || '',
    });
    setModalOpen(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      const payload = {
        ...draft,
        weight_grams: Number(draft.weight_grams),
        remaining_percent: Number(draft.remaining_percent),
        ams_slot: draft.ams_slot === '' ? null : Number(draft.ams_slot),
        purchase_date: draft.purchase_date || null,
        price: draft.price === '' ? null : Number(draft.price),
        store: draft.store || null,
      };
      if (editingId) await filamentApi.updateSpool(editingId, payload);
      else await filamentApi.createSpool(payload);
      await load();
      setModalOpen(false);
      setEditingId('');
      setDraft(emptyDraft());
    } catch (e) {
      alert(e.message || 'Failed to save spool');
    } finally {
      setSaving(false);
    }
  };

  const processHistory = async () => {
    setProcessing(true);
    try {
      const out = await filamentApi.reprocessPrints();
      await load();
      const r = out?.report || {};
      alert(`Processed print history: scanned ${r.scanned || 0}, inserted ${r.inserted || 0}, mapped to spool ${r.withSpool || 0}`);
    } catch (e) {
      alert(e.message || 'Failed to process print history');
    } finally {
      setProcessing(false);
    }
  };

  const remove = async (id) => {
    if (!window.confirm('Delete this spool from stock?')) return;
    try {
      await filamentApi.deleteSpool(id);
      await load();
    } catch (e) {
      alert(e.message || 'Failed to delete spool');
    }
  };

  const onTableAction = (action, id) => {
    if (action === 'edit') openEdit(id);
    if (action === 'delete') remove(id);
  };

  const tableRows = (spools || []).map((s) => ({
    id: s.id,
    color: isHexColor(s.color)
      ? `<div style="display:flex;align-items:center;gap:8px;"><span style="width:14px;height:14px;border-radius:4px;border:1px solid rgba(255,255,255,0.25);background:${esc(s.color)};"></span><span style="font-family:var(--font-mono);font-size:12px;">${esc(s.color)}</span></div>`
      : esc(s.color),
    brand: `<span style="font-weight:600;">${esc(s.brand)}</span>`,
    type: esc(s.type),
    weight: `${Number(s.weight_grams || 0).toFixed(0)} g`,
    price: s.price != null ? Number(s.price).toFixed(2) : '-',
    remaining: `<span style="color:${Number(s.remaining_percent) <= 30 ? 'var(--accent)' : 'var(--text)'};font-weight:${Number(s.remaining_percent) <= 30 ? 700 : 500};">${Number(s.remaining_percent || 0).toFixed(0)}%</span>`,
    ams_slot: s.ams_slot ? `A${Number(s.ams_slot)}` : '-',
    usage: `${Number(s.consumed_grams || 0).toFixed(1)} g / ${Number(s.usage_count || 0)} jobs`,
    warning: Number(s.remaining_percent) <= 30
      ? `<span class="status-badge" style="background:rgba(230,57,70,0.15);border:1px solid rgba(230,57,70,0.45);color:var(--accent);">Restock</span>`
      : `<span class="status-badge" style="background:rgba(0,212,170,0.12);border:1px solid rgba(0,212,170,0.35);color:var(--cyan);">OK</span>`,
    purchase_date: esc(s.purchase_date || '-'),
    store: esc(s.store || '-'),
    actions: `<div style="display:flex;gap:6px;justify-content:flex-end;">
      <button type="button" data-action="edit" data-id="${s.id}" class="btn btn-ghost btn-sm" style="padding:5px 8px;line-height:0;" title="Edit">${iconSvg('edit-2')}</button>
      <button type="button" data-action="delete" data-id="${s.id}" class="btn btn-ghost btn-sm" style="color:var(--accent);padding:5px 8px;line-height:0;" title="Delete">${iconSvg('trash-2')}</button>
    </div>`,
  }));

  if (loading) return <div style={{ padding: 40, display: 'flex', gap: 12 }}><div className="spinner" /> Loading filament stock...</div>;

  return (
    <div className="fade-in" style={{ padding: 32 }}>
      <div style={{ marginBottom: 20 }}>
        <h1 style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 10 }}>
          <Droplets size={20} color="var(--accent)" /> Filament Stock
        </h1>
        <p style={{ color: 'var(--muted)', marginTop: 4, fontSize: 13 }}>
          Inventory of your spools (brand, type, color, weight, purchase details).
        </p>
      </div>

      <DataTable
        data={tableRows}
        columns={[
          { title: 'Brand', data: 'brand' },
          { title: 'Type', data: 'type' },
          { title: 'Color', data: 'color' },
          { title: 'Weight', data: 'weight' },
          { title: '% Left', data: 'remaining' },
          { title: 'AMS', data: 'ams_slot' },
          { title: 'Usage', data: 'usage' },
          { title: 'Restock', data: 'warning' },
          { title: 'Price', data: 'price' },
          { title: 'Purchase Date', data: 'purchase_date' },
          { title: 'Store', data: 'store' },
          { title: 'Actions', data: 'actions', orderable: false, searchable: false, className: 'dt-actions' },
        ]}
        order={[[0, 'asc']]}
        pageLength={25}
        onAction={onTableAction}
        toolbarRight={(
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-ghost btn-sm" onClick={refresh} disabled={refreshing}>
              <RefreshCw size={13} className={refreshing ? 'spin' : ''} /> Refresh
            </button>
            <button className="btn btn-ghost btn-sm" onClick={processHistory} disabled={processing}>
              <RefreshCw size={13} className={processing ? 'spin' : ''} /> Process Print History
            </button>
            <button className="btn btn-cyan btn-sm" onClick={openCreate}>
              <Plus size={13} /> Add Spool
            </button>
          </div>
        )}
      />

      {modalOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 1400, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div className="card" style={{ width: 'min(760px, 96vw)', padding: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <div style={{ fontWeight: 700 }}>{editingId ? 'Edit Spool' : 'Add Spool'}</div>
              <button className="btn btn-ghost btn-sm" onClick={() => setModalOpen(false)}><X size={14} /></button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <input list="filament-brand-options" value={draft.brand} onChange={(e) => setDraft((x) => ({ ...x, brand: e.target.value }))} placeholder="Brand*" />
              <input type="number" min="1" step="1" value={draft.weight_grams} onChange={(e) => setDraft((x) => ({ ...x, weight_grams: e.target.value }))} placeholder="Weight g*" />

              <input list="filament-type-options" value={draft.type} onChange={(e) => setDraft((x) => ({ ...x, type: e.target.value }))} placeholder="Type*" />
              <input list="filament-store-options" value={draft.store} onChange={(e) => setDraft((x) => ({ ...x, store: e.target.value }))} placeholder="Store (optional)" />

              <datalist id="filament-type-options">
                {typeOptions.map((t) => <option key={t} value={t} />)}
              </datalist>
              <datalist id="filament-brand-options">
                {brands.map((b) => <option key={b} value={b} />)}
              </datalist>
              <datalist id="filament-store-options">
                {stores.map((store) => <option key={store} value={store} />)}
              </datalist>

              <div style={{ gridColumn: '1 / span 2', display: 'grid', gridTemplateColumns: '1fr auto', gap: 10 }}>
                <select
                  value={DEFAULT_COLORS.some((c) => c.hex.toLowerCase() === String(draft.color || '').toLowerCase()) ? draft.color : '__custom__'}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v !== '__custom__') setDraft((x) => ({ ...x, color: v }));
                  }}
                >
                  {DEFAULT_COLORS.map((c) => <option key={c.hex} value={c.hex}>{c.label} ({c.hex})</option>)}
                  <option value="__custom__">Custom…</option>
                </select>
                <input type="color" value={isHexColor(draft.color) ? draft.color : '#111111'} onChange={(e) => setDraft((x) => ({ ...x, color: e.target.value }))} title="Pick color" />
              </div>

              <input type="date" value={draft.purchase_date} onChange={(e) => setDraft((x) => ({ ...x, purchase_date: e.target.value }))} />
              <input type="number" min="0" step="0.01" value={draft.price} onChange={(e) => setDraft((x) => ({ ...x, price: e.target.value }))} placeholder="Price (optional)" />
              <input type="number" min="0" max="100" step="1" value={draft.remaining_percent} onChange={(e) => setDraft((x) => ({ ...x, remaining_percent: e.target.value }))} placeholder="% left" />
              <select value={draft.ams_slot} onChange={(e) => setDraft((x) => ({ ...x, ams_slot: e.target.value }))}>
                <option value="">Not loaded</option>
                <option value="1">AMS A1</option>
                <option value="2">AMS A2</option>
                <option value="3">AMS A3</option>
                <option value="4">AMS A4</option>
              </select>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
              <button className="btn btn-ghost" onClick={() => setModalOpen(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={save} disabled={saving}>
                <Save size={13} /> {saving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
