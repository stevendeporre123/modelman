// OpenSCAD library list page — DataTable view, navigates to /scad/:id for detail.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Upload, FolderOpen, RefreshCw, FilePlus } from 'lucide-react';
import feather from 'feather-icons';
import { scadApi } from '../lib/api';
import DataTable from '../components/DataTable';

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

function renderTagBadges(tags) {
  if (!tags || !tags.length) return '<span style="color:var(--muted);font-size:11px;">—</span>';
  return tags
    .map(t => `<span style="display:inline-block;padding:2px 7px;border-radius:10px;background:var(--bg3);border:1px solid var(--border);font-size:11px;margin:1px 2px 1px 0;">${esc(t)}</span>`)
    .join('');
}

const STARTER_TEMPLATE = `// Parametric model
// Change the parameters below and click Re-render Preview.

width  = 30;   // mm
height = 20;   // mm
depth  = 15;   // mm

cube([width, depth, height]);
`;

export default function OpenScadPage() {
  const navigate = useNavigate();
  const [data, setData] = useState({ items: [], total: 0, fullPath: '' });
  const [loading, setLoading]     = useState(true);
  const [uploading, setUploading] = useState(false);
  const [showNew, setShowNew]     = useState(false);
  const [newName, setNewName]     = useState('');
  const [newCode, setNewCode]     = useState(STARTER_TEMPLATE);
  const [newSaving, setNewSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const list = await scadApi.list();
      setData(list);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const upload = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setUploading(true);
    try {
      const rel = files.map(f => f.webkitRelativePath || f.name);
      await scadApi.upload(files, rel);
      await load();
    } catch (e) {
      alert(e.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleCreate = async () => {
    if (!newCode.trim()) return;
    setNewSaving(true);
    try {
      const res = await scadApi.create(newName || 'untitled', newCode);
      setShowNew(false);
      setNewName('');
      setNewCode(STARTER_TEMPLATE);
      await load();
      if (res.id) navigate(`/scad/${res.id}`);
    } catch (e) {
      alert(e.message || 'Save failed');
    } finally {
      setNewSaving(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this OpenSCAD model (removes from library and disk)?')) return;
    try {
      await scadApi.remove(id, true);
      await load();
    } catch (e) {
      alert(e.message || 'Delete failed');
    }
  };

  const onTableAction = (action, id) => {
    if (action === 'open') navigate(`/scad/${id}`);
    if (action === 'delete') handleDelete(id);
  };

  const tableRows = (data.items || []).map(item => ({
    id: item.id,
    preview: item.thumbnail
      ? `<img src="${item.thumbnail}" alt="" style="width:44px;height:44px;border-radius:6px;object-fit:cover;background:#171822" />`
      : `<img src="/logo/modelman_logo_64.png" alt="" style="width:44px;height:44px;border-radius:6px;object-fit:contain;background:#25293a;border:1px solid rgba(255,255,255,0.14);padding:3px;opacity:0.7" />`,
    name: `<div style="font-weight:600;line-height:1.3;">${esc(item.name)}</div><div style="font-size:11px;color:var(--muted);margin-top:1px;">${esc(item.filename)}</div>`,
    folder: item.folder
      ? `<span style="font-size:12px;color:var(--muted);">${esc(item.folder)}</span>`
      : `<span style="color:var(--muted);font-size:11px;">—</span>`,
    tags: renderTagBadges(item.tags),
    rating: item.rating > 0
      ? `<span style="font-size:13px;">${Number(item.rating).toFixed(1)} <span style="color:#ffd60a;">★</span></span>`
      : `<span style="color:var(--muted);font-size:11px;">—</span>`,
    actions: `<div style="display:flex;gap:6px;justify-content:flex-end;">
      <button type="button" data-action="open" data-id="${item.id}" class="btn btn-ghost btn-sm" style="padding:5px 8px;line-height:0;" title="Open / Customize">${iconSvg('edit-2')}</button>
      <button type="button" data-action="delete" data-id="${item.id}" class="btn btn-ghost btn-sm" style="color:var(--accent);padding:5px 8px;line-height:0;" title="Delete">${iconSvg('trash-2')}</button>
    </div>`,
  }));

  if (loading) {
    return (
      <div style={{ padding: 32, display: 'flex', gap: 10, alignItems: 'center' }}>
        <div className="spinner" /> Loading OpenSCAD library...
      </div>
    );
  }

  return (
    <div className="fade-in" style={{ padding: 32 }}>

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 24 }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 700, margin: 0 }}>OpenSCAD Library</h1>
          <p className="muted" style={{ marginTop: 4, fontSize: 13 }}>
            {data.total} parametric model{data.total !== 1 ? 's' : ''} • {data.fullPath}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            className="btn btn-primary btn-sm"
            onClick={() => setShowNew(true)}
            title="Create a new SCAD model by pasting code"
          >
            <FilePlus size={13} /> New from Code
          </button>
          <button
            className="btn btn-ghost btn-sm"
            onClick={load}
            disabled={uploading}
            title="Refresh library"
          >
            <RefreshCw size={13} className={uploading ? 'spin' : ''} /> Refresh
          </button>
          <label className="btn btn-ghost btn-sm" title="Upload .scad files">
            <Upload size={13} /> Upload SCAD
            <input
              type="file"
              accept=".scad,.png,.jpg,.jpeg,.webp,.gif,.bmp,.json,.txt,.md"
              multiple
              style={{ display: 'none' }}
              onChange={e => upload(e.target.files)}
            />
          </label>
          <label className="btn btn-ghost btn-sm" title="Upload a folder containing .scad files">
            <FolderOpen size={13} /> Upload Folder
            <input
              type="file"
              multiple
              directory=""
              webkitdirectory=""
              style={{ display: 'none' }}
              onChange={e => upload(e.target.files)}
            />
          </label>
        </div>
      </div>

      {/* New-from-code modal */}
      {showNew && (
        <div
          style={{
            position: 'fixed', inset: 0, zIndex: 1000,
            background: 'rgba(0,0,0,0.6)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: 24,
          }}
          onClick={e => { if (e.target === e.currentTarget) setShowNew(false); }}
        >
          <div className="card" style={{ width: '100%', maxWidth: 760, padding: 24, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ fontFamily: 'var(--font-mono)', fontSize: 16, fontWeight: 700, margin: 0 }}>
                New SCAD Model from Code
              </h2>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowNew(false)}>✕</button>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>
                Model name (becomes the filename)
              </label>
              <input
                value={newName}
                onChange={e => setNewName(e.target.value)}
                placeholder="e.g. parametric_box"
                style={{ width: '100%' }}
                autoFocus
              />
            </div>

            <div style={{ flex: 1 }}>
              <label style={{ display: 'block', fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>
                OpenSCAD code
              </label>
              <textarea
                value={newCode}
                onChange={e => setNewCode(e.target.value)}
                spellCheck={false}
                style={{
                  width: '100%', height: 340, resize: 'vertical',
                  fontFamily: 'var(--font-mono)', fontSize: 12,
                  lineHeight: 1.6, padding: '10px 12px',
                }}
              />
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowNew(false)}>
                Cancel
              </button>
              <button
                className="btn btn-primary btn-sm"
                onClick={handleCreate}
                disabled={newSaving || !newCode.trim()}
              >
                <FilePlus size={13} />
                {newSaving ? 'Saving…' : 'Save & Open'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <DataTable
          data={tableRows}
          columns={[
            { title: '',        data: 'preview', orderable: false, searchable: false, width: '56px' },
            { title: 'Name',    data: 'name' },
            { title: 'Folder',  data: 'folder' },
            { title: 'Tags',    data: 'tags',   orderable: false },
            { title: 'Rating',  data: 'rating', width: '80px' },
            { title: 'Actions', data: 'actions', orderable: false, searchable: false, className: 'dt-actions', width: '90px' },
          ]}
          order={[[1, 'asc']]}
          pageLength={25}
          onAction={onTableAction}
        />
      </div>

    </div>
  );
}
