import { useEffect, useRef, useState } from 'react';
import { Upload, Save, Trash2, RefreshCw, FolderOpen, Printer, Edit2, X } from 'lucide-react';
import feather from 'feather-icons';
import { assembliesApi, bambuApi } from '../lib/api';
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

export default function AssembliesPage() {
  const [data, setData] = useState({ items: [], total: 0, fullPath: '' });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [printerConfigured, setPrinterConfigured] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [gcodeUploadTargetId, setGcodeUploadTargetId] = useState(null);
  const [uploadingGcodeForId, setUploadingGcodeForId] = useState(null);
  const gcodeInputRef = useRef(null);

  const load = async () => {
    setLoading(true);
    try {
      setData(await assembliesApi.list());
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);
  useEffect(() => {
    bambuApi.status().then((s) => setPrinterConfigured(!!s.configured)).catch(() => setPrinterConfigured(false));
  }, []);

  const upload = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setUploading(true);
    try {
      const rel = files.map((f) => f.webkitRelativePath || f.name);
      await assembliesApi.upload(files, rel);
      await load();
    } catch (e) {
      alert(e.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const updateItem = async (id, patch) => {
    setBusyId(id);
    try {
      await assembliesApi.update(id, patch);
      await load();
    } finally {
      setBusyId(null);
    }
  };

  const removeItem = async (id) => {
    if (!window.confirm('Delete this assembly?')) return;
    setBusyId(id);
    try {
      await assembliesApi.remove(id, true);
      await load();
    } finally {
      setBusyId(null);
    }
  };

  const printItem = async (id) => {
    setBusyId(id);
    try {
      await assembliesApi.print(id, {});
      alert('Print job sent');
    } catch (e) {
      alert(e.message || 'Failed to send print');
    } finally {
      setBusyId(null);
    }
  };

  const onTableAction = (action, id) => {
    if (action === 'upload-gcode') {
      setGcodeUploadTargetId(id);
      gcodeInputRef.current?.click();
      return;
    }
    if (action === 'edit') {
      const item = data.items.find((x) => x.id === id);
      if (item) setEditingItem(item);
      return;
    }
    if (action === 'print') {
      printItem(id);
      return;
    }
    if (action === 'delete') {
      removeItem(id);
    }
  };

  const onUploadGcode = async (files) => {
    const file = files?.[0];
    if (!file || !gcodeUploadTargetId) return;
    setUploadingGcodeForId(gcodeUploadTargetId);
    try {
      await assembliesApi.uploadGcode(gcodeUploadTargetId, file);
      await load();
    } catch (e) {
      alert(e.message || 'Upload failed');
    } finally {
      setUploadingGcodeForId(null);
      setGcodeUploadTargetId(null);
      if (gcodeInputRef.current) gcodeInputRef.current.value = '';
    }
  };

  const tableRows = (data.items || []).map((item) => ({
    id: item.id,
    preview: item.thumbnail
      ? `<img src="${item.thumbnail}" alt="" style="width:40px;height:40px;border-radius:6px;object-fit:cover;background:#171822" />`
      : '<img src="/logo/modelman_logo_64.png" alt="" style="width:40px;height:40px;border-radius:6px;object-fit:contain;background:#25293a;border:1px solid rgba(255,255,255,0.18);padding:2px;opacity:0.98" />',
    name: `<div style="font-weight:600;">${esc(item.name)}</div><div style="font-size:11px;color:var(--muted)">${esc(item.filename)}</div>`,
    profile: esc(item.print_profile || '-'),
    filament: esc(item.preferred_filament || '-'),
    rating: item.rating > 0 ? Number(item.rating).toFixed(1) : '-',
    tags: (item.tags || []).slice(0, 3).map((t) => `<span class="tag" style="font-size:10px;cursor:default;">#${esc(t)}</span>`).join(' '),
    gcode: item.has_gcode_3mf
      ? `<span class="status-badge" style="background:rgba(0,212,170,0.15);border:1px solid rgba(0,212,170,0.45);color:var(--cyan);">Ready</span>`
      : `<span class="status-badge" style="background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.16);color:var(--muted);">Missing</span>`,
    actions: `<div style="display:flex;gap:6px;justify-content:flex-end;">
      <button type="button" data-action="upload-gcode" data-id="${item.id}" class="btn btn-ghost btn-sm" style="padding:5px 8px;line-height:0;color:var(--cyan);" title="Upload gcode.3mf">${iconSvg('upload')}</button>
      <button type="button" data-action="edit" data-id="${item.id}" class="btn btn-ghost btn-sm" style="padding:5px 8px;line-height:0;" title="Edit">${iconSvg('edit-2')}</button>
      <button type="button" data-action="print" data-id="${item.id}" class="btn btn-ghost btn-sm" style="padding:5px 8px;line-height:0;color:${(printerConfigured && item.has_gcode_3mf) ? 'var(--cyan)' : 'var(--muted)'};" title="Send to printer" ${(!printerConfigured || !item.has_gcode_3mf || uploadingGcodeForId === item.id) ? 'disabled' : ''}>${iconSvg('printer')}</button>
      <button type="button" data-action="delete" data-id="${item.id}" class="btn btn-ghost btn-sm" style="color:var(--accent);padding:5px 8px;line-height:0;" title="Delete">${iconSvg('trash-2')}</button>
    </div>`,
  }));

  if (loading) return <div style={{ padding: 32, display: 'flex', gap: 10 }}><div className="spinner" /> Loading assemblies...</div>;

  return (
    <div className="fade-in" style={{ padding: 32 }}>
      <div style={{ marginBottom: 20 }}>
        <h1 style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 700 }}>Assemblies</h1>
        <p className="muted" style={{ marginTop: 4, fontSize: 13 }}>
          Ready-to-print build plates ({data.total}) • {data.fullPath}
        </p>
      </div>

      <div className="card" style={{ padding: 14, marginBottom: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <label className="btn btn-ghost btn-sm">
          <Upload size={13} /> Upload 3MF
          <input type="file" accept=".3mf,.png,.jpg,.jpeg,.webp,.gif,.bmp,.json,.txt,.md" multiple style={{ display: 'none' }} onChange={(e) => upload(e.target.files)} />
        </label>
        <label className="btn btn-ghost btn-sm">
          <FolderOpen size={13} /> Upload Folder
          <input type="file" multiple directory="" webkitdirectory="" style={{ display: 'none' }} onChange={(e) => upload(e.target.files)} />
        </label>
        <button className="btn btn-ghost btn-sm" onClick={load} disabled={uploading}>
          <RefreshCw size={13} className={uploading ? 'spin' : ''} /> Refresh
        </button>
      </div>

      <DataTable
        data={tableRows}
        columns={[
          { title: 'Preview', data: 'preview', orderable: false, searchable: false, width: '56px' },
          { title: 'Name', data: 'name' },
          { title: 'Profile', data: 'profile' },
          { title: 'Filament', data: 'filament' },
          { title: 'GCode', data: 'gcode', orderable: false, searchable: false },
          { title: 'Rating', data: 'rating' },
          { title: 'Tags', data: 'tags', orderable: false },
          { title: 'Actions', data: 'actions', orderable: false, searchable: false, className: 'dt-actions' },
        ]}
        order={[[1, 'asc']]}
        pageLength={25}
        onAction={onTableAction}
      />
      <input
        ref={gcodeInputRef}
        type="file"
        accept=".gcode.3mf,.3mf"
        style={{ display: 'none' }}
        onChange={(e) => onUploadGcode(e.target.files)}
      />

      {editingItem && (
        <AssemblyEditModal
          item={editingItem}
          busy={busyId === editingItem.id}
          onClose={() => setEditingItem(null)}
          onSave={async (patch) => {
            await updateItem(editingItem.id, patch);
            const refreshed = (await assembliesApi.list()).items.find((x) => x.id === editingItem.id);
            setEditingItem(refreshed || null);
          }}
        />
      )}
    </div>
  );
}

function AssemblyEditModal({ item, busy, onClose, onSave }) {
  const [name, setName] = useState(item.name || '');
  const [description, setDescription] = useState(item.description || '');
  const [printProfile, setPrintProfile] = useState(item.print_profile || '');
  const [preferredFilament, setPreferredFilament] = useState(item.preferred_filament || '');
  const [isMulticolor, setIsMulticolor] = useState(!!item.is_multicolor);
  const [tagsText, setTagsText] = useState((item.tags || []).join(', '));
  const [metadataText, setMetadataText] = useState(item.metadata ? JSON.stringify(item.metadata, null, 2) : '');

  useEffect(() => {
    setName(item.name || '');
    setDescription(item.description || '');
    setPrintProfile(item.print_profile || '');
    setPreferredFilament(item.preferred_filament || '');
    setIsMulticolor(!!item.is_multicolor);
    setTagsText((item.tags || []).join(', '));
    setMetadataText(item.metadata ? JSON.stringify(item.metadata, null, 2) : '');
  }, [item]);

  const save = async () => {
    let metadata = null;
    if (metadataText.trim()) {
      try {
        metadata = JSON.parse(metadataText);
      } catch {
        alert('Metadata is not valid JSON');
        return;
      }
    }
    await onSave({
      name,
      description,
      print_profile: printProfile,
      preferred_filament: preferredFilament,
      is_multicolor: isMulticolor,
      tags: tagsText.split(',').map((t) => t.trim()).filter(Boolean),
      metadata,
    });
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 1400, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div className="card" style={{ width: 'min(760px, 96vw)', padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <div style={{ fontWeight: 700 }}>Edit Assembly</div>
          <button className="btn btn-ghost btn-sm" onClick={onClose}><X size={14} /></button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" />
          <input value={printProfile} onChange={(e) => setPrintProfile(e.target.value)} placeholder="Print profile" />
          <input value={preferredFilament} onChange={(e) => setPreferredFilament(e.target.value)} placeholder="Preferred filament" />
          <input value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="Tags (comma separated)" />
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} style={{ gridColumn: '1 / span 2' }} placeholder="Description" />
          <textarea value={metadataText} onChange={(e) => setMetadataText(e.target.value)} rows={4} style={{ gridColumn: '1 / span 2', fontFamily: 'var(--font-mono)', fontSize: 11 }} placeholder='{"profile":"A1-0.2mm"}' />
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
            <input type="checkbox" checked={isMulticolor} onChange={(e) => setIsMulticolor(e.target.checked)} />
            Multicolor
          </label>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={save} disabled={busy}><Save size={13} /> Save</button>
        </div>
      </div>
    </div>
  );
}
