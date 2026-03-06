import { useEffect, useState } from 'react';
import { Upload, Save, Trash2, RefreshCw, FolderOpen, ArrowRight } from 'lucide-react';
import feather from 'feather-icons';
import { scadApi } from '../lib/api';
import DataTable from '../components/DataTable';

function Stars({ value = 0, onRate }) {
  return (
    <div style={{ display: 'flex', gap: 3 }}>
      {[1, 2, 3, 4, 5].map((s) => (
        <button key={s} onClick={() => onRate && onRate(s)} style={{ color: s <= Math.round(value || 0) ? '#ffd60a' : 'var(--border)', fontSize: 14 }}>
          *
        </button>
      ))}
    </div>
  );
}

function iconSvg(name) {
  return feather.icons[name]
    ? feather.icons[name].toSvg({ width: 14, height: 14, 'stroke-width': 2 })
    : '';
}

function esc(value) {
  return String(value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

export default function OpenScadPage() {
  const [data, setData] = useState({ items: [], total: 0, fullPath: '' });
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [params, setParams] = useState([]);
  const [paramValues, setParamValues] = useState({});
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [metadataText, setMetadataText] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const list = await scadApi.list();
      setData(list);
      setSelectedId((prev) => {
        if (prev && list.items.some((i) => i.id === prev)) return prev;
        return list.items[0]?.id || null;
      });
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const loadDetail = async (id) => {
    if (!id) {
      setDetail(null);
      setParams([]);
      setParamValues({});
      return;
    }
    try {
      const [d, p] = await Promise.all([scadApi.get(id), scadApi.parameters(id)]);
      setDetail(d);
      setName(d.name || '');
      setDescription(d.description || '');
      setMetadataText(d.metadata ? JSON.stringify(d.metadata, null, 2) : '');
      const list = p.parameters || [];
      setParams(list);
      const values = {};
      list.forEach((x) => { values[x.name] = x.value; });
      setParamValues(values);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => { load(); }, []);
  useEffect(() => { loadDetail(selectedId); }, [selectedId]);

  const upload = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setUploading(true);
    try {
      const rel = files.map((f) => f.webkitRelativePath || f.name);
      await scadApi.upload(files, rel);
      await load();
    } catch (e) {
      alert(e.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const saveMeta = async () => {
    if (!detail) return;
    let metadata = null;
    if (metadataText.trim()) {
      try {
        metadata = JSON.parse(metadataText);
      } catch {
        alert('Metadata is not valid JSON');
        return;
      }
    }
    setBusy(true);
    try {
      await scadApi.update(detail.id, { name, description, metadata });
      await load();
      await loadDetail(detail.id);
    } finally {
      setBusy(false);
    }
  };

  const rate = async (r) => {
    if (!detail) return;
    setBusy(true);
    try {
      await scadApi.rate(detail.id, r);
      await load();
      await loadDetail(detail.id);
    } finally {
      setBusy(false);
    }
  };

  const saveToLibrary = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      await scadApi.saveToLibrary(detail.id, paramValues);
      alert('Saved to library');
    } catch (e) {
      alert(e.message || 'Failed to save to library');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id = detail?.id) => {
    if (!id) return;
    if (!window.confirm('Delete this OpenSCAD item?')) return;
    setBusy(true);
    try {
      await scadApi.remove(id, true);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const onTableAction = (action, id) => {
    if (action === 'open') setSelectedId(id);
    if (action === 'delete') remove(id);
  };

  const tableRows = (data.items || []).map((item) => ({
    id: item.id,
    preview: item.thumbnail
      ? `<img src="${item.thumbnail}" alt="" style="width:40px;height:40px;border-radius:6px;object-fit:cover;background:#171822" />`
      : '<img src="/logo/modelman_logo_64.png" alt="" style="width:40px;height:40px;border-radius:6px;object-fit:contain;background:#25293a;border:1px solid rgba(255,255,255,0.18);padding:2px;opacity:0.98" />',
    name: `<div style="font-weight:600;">${esc(item.name)}</div><div style="font-size:11px;color:var(--muted)">${esc(item.filename)}</div>`,
    rating: item.rating > 0 ? Number(item.rating).toFixed(1) : '-',
    actions: `<div style="display:flex;gap:6px;justify-content:flex-end;">
      <button type="button" data-action="open" data-id="${item.id}" class="btn btn-ghost btn-sm" style="padding:5px 8px;line-height:0;" title="Open">${iconSvg('eye')}</button>
      <button type="button" data-action="delete" data-id="${item.id}" class="btn btn-ghost btn-sm" style="color:var(--accent);padding:5px 8px;line-height:0;" title="Delete">${iconSvg('trash-2')}</button>
    </div>`,
  }));

  if (loading) return <div style={{ padding: 32, display: 'flex', gap: 10 }}><div className="spinner" /> Loading OpenSCAD...</div>;

  return (
    <div className="fade-in" style={{ padding: 32 }}>
      <div style={{ marginBottom: 20 }}>
        <h1 style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 700 }}>OpenSCAD</h1>
        <p className="muted" style={{ marginTop: 4, fontSize: 13 }}>
          Parametric models ({data.total}) • {data.fullPath}
        </p>
      </div>

      <div className="card" style={{ padding: 14, marginBottom: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <label className="btn btn-ghost btn-sm">
          <Upload size={13} /> Upload SCAD
          <input type="file" accept=".scad,.png,.jpg,.jpeg,.webp,.gif,.bmp,.json,.txt,.md" multiple style={{ display: 'none' }} onChange={(e) => upload(e.target.files)} />
        </label>
        <label className="btn btn-ghost btn-sm">
          <FolderOpen size={13} /> Upload Folder
          <input type="file" multiple directory="" webkitdirectory="" style={{ display: 'none' }} onChange={(e) => upload(e.target.files)} />
        </label>
        <button className="btn btn-ghost btn-sm" onClick={load} disabled={uploading}>
          <RefreshCw size={13} className={uploading ? 'spin' : ''} /> Refresh
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(520px, 1fr) minmax(420px, 1fr)', gap: 14 }}>
        <DataTable
          data={tableRows}
          columns={[
            { title: 'Preview', data: 'preview', orderable: false, searchable: false, width: '56px' },
            { title: 'Name', data: 'name' },
            { title: 'Rating', data: 'rating' },
            { title: 'Actions', data: 'actions', orderable: false, searchable: false, className: 'dt-actions' },
          ]}
          order={[[1, 'asc']]}
          pageLength={25}
          onAction={onTableAction}
        />

        <div className="card" style={{ padding: 14 }}>
          {!detail ? (
            <div className="muted" style={{ fontSize: 13 }}>No OpenSCAD model selected.</div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div>
                  <div style={{ fontSize: 16, fontWeight: 700 }}>{detail.name}</div>
                  <div className="muted" style={{ fontSize: 11 }}>{detail.filename}</div>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <Stars value={detail.rating} onRate={rate} />
                  <span className="muted" style={{ fontSize: 11 }}>{detail.rating_count || 0} ratings</span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <div className="card" style={{ overflow: 'hidden' }}>
                    <div style={{ aspectRatio: '1', background: 'var(--bg3)' }}>
                      {detail.thumbnail ? <img src={detail.thumbnail} alt={detail.name} style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : null}
                    </div>
                  </div>
                  <textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={4}
                    placeholder="Description"
                    style={{ width: '100%', marginTop: 10 }}
                  />
                  <textarea
                    value={metadataText}
                    onChange={(e) => setMetadataText(e.target.value)}
                    rows={4}
                    style={{ width: '100%', marginTop: 10, fontFamily: 'var(--font-mono)', fontSize: 11 }}
                    placeholder='{"param":"value"}'
                  />
                </div>

                <div>
                  <div style={{ fontSize: 11, fontFamily: 'var(--font-mono)', marginBottom: 8 }}>Parameters</div>
                  {params.length === 0 && <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>No simple parameters detected.</div>}
                  <div style={{ maxHeight: 380, overflow: 'auto', paddingRight: 4 }}>
                    {params.map((p) => (
                      <div key={p.name} style={{ marginBottom: 8 }}>
                        <label style={{ display: 'block', fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>{p.name}</label>
                        {p.type === 'boolean' ? (
                          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                            <input
                              type="checkbox"
                              checked={!!paramValues[p.name]}
                              onChange={(e) => setParamValues((v) => ({ ...v, [p.name]: e.target.checked }))}
                            />
                            {String(!!paramValues[p.name])}
                          </label>
                        ) : (
                          <input
                            type={p.type === 'number' ? 'number' : 'text'}
                            value={paramValues[p.name] ?? ''}
                            onChange={(e) => setParamValues((v) => ({
                              ...v,
                              [p.name]: p.type === 'number' ? Number(e.target.value) : e.target.value,
                            }))}
                            style={{ width: '100%' }}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                <input value={name} onChange={(e) => setName(e.target.value)} style={{ minWidth: 260 }} />
                <button className="btn btn-primary btn-sm" onClick={saveMeta} disabled={busy}><Save size={12} /> Save Meta</button>
                <button className="btn btn-ghost btn-sm" onClick={saveToLibrary} disabled={busy}><ArrowRight size={12} /> Save to Library (Generate STL)</button>
                <button className="btn btn-ghost btn-sm" onClick={() => remove()} disabled={busy} style={{ color: 'var(--accent)' }}><Trash2 size={12} /></button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
