import { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Grid, List, FolderOpen, Plus, Save, X } from 'lucide-react';
import feather from 'feather-icons';
import { modelsApi, tagsApi } from '../lib/api';

async function openInSlicer(modelId) {
  try {
    await modelsApi.openInSlicer(modelId);
  } catch (e) {
    alert(e.message || 'Could not open in Bambu Studio');
  }
}
import ModelCard from '../components/ModelCard';
import DataTable from '../components/DataTable';
import UploadModal from '../components/UploadModal';

const STATUSES = [
  { value: '', label: 'All Statuses' },
  { value: 'new', label: 'New' },
  { value: 'to_test', label: 'To Test' },
  { value: 'accepted', label: 'Accepted' },
  { value: 'to_adapt', label: 'To Adapt' },
  { value: 'garbage', label: 'Garbage' },
];

function escapeHtml(value) {
  return String(value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function featherSvg(name) {
  return feather.icons[name]
    ? feather.icons[name].toSvg({ width: 14, height: 14, 'stroke-width': 2 })
    : '';
}

export default function Library() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [models, setModels] = useState([]);
  const [total, setTotal] = useState(0);
  const [folders, setFolders] = useState([]);
  const [tags, setTags] = useState([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState('list');
  const [page, setPage] = useState(1);

  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkDeleteFiles, setBulkDeleteFiles] = useState(false);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingModel, setEditingModel] = useState(null);
  const [editBusy, setEditBusy] = useState(false);
  const [gcodeUploadModelId, setGcodeUploadModelId] = useState(null);
  const [gcodeUploading, setGcodeUploading] = useState(false);
  const gcodeInputRef = useRef(null);

  const folder = searchParams.get('folder') || '';
  const tag = searchParams.get('tag') || '';
  const filetype = searchParams.get('filetype') || '';
  const status = searchParams.get('status') || '';
  const sortBy = searchParams.get('sortBy') || 'name';
  const sortDir = searchParams.get('sortDir') || 'ASC';
  const LIMIT = 2000;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page, limit: LIMIT, sortBy, sortDir };
      if (folder) params.folder = folder;
      if (tag) params.tag = tag;
      if (filetype) params.filetype = filetype;
      if (status) params.status = status;
      const data = await modelsApi.list(params);
      setModels(data.models || []);
      setTotal(data.total || 0);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [folder, tag, filetype, status, sortBy, sortDir, page]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    modelsApi.folders().then(setFolders).catch(console.error);
    tagsApi.list().then(setTags).catch(console.error);
  }, []);

  useEffect(() => {
    setSelectedIds((prev) => prev.filter((id) => models.some((m) => m.id === id)));
  }, [models]);

  const setFilter = (key, val) => {
    setPage(1);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (val) next.set(key, val);
      else next.delete(key);
      return next;
    });
  };

  const totalPages = Math.ceil(total / Math.max(1, LIMIT));
  const selectedSet = new Set(selectedIds);
  const topTags = [...tags].sort((a, b) => (b.count || 0) - (a.count || 0)).slice(0, 5);

  const selectAllPage = () => setSelectedIds(models.map((m) => m.id));
  const clearSelection = () => setSelectedIds([]);

  const runBulkDelete = async () => {
    if (!selectedIds.length || bulkRunning) return;

    const question = bulkDeleteFiles
      ? `Delete ${selectedIds.length} selected models and remove files from disk?`
      : `Delete ${selectedIds.length} selected models from library database?`;

    if (!window.confirm(question)) return;

    setBulkRunning(true);
    try {
      try {
        await modelsApi.bulkAction('delete', selectedIds, { deleteFiles: bulkDeleteFiles });
      } catch (err) {
        if (!String(err.message || '').includes('Not Found')) throw err;
        for (const id of selectedIds) {
          await modelsApi.delete(id, bulkDeleteFiles);
        }
      }
      clearSelection();
      await load();
    } catch (err) {
      alert(err.message || 'Bulk delete failed');
    } finally {
      setBulkRunning(false);
    }
  };

  const tableRows = models.map((m) => {
    const thumb = m.thumbnail
      ? `<img src="${m.thumbnail}" alt="" style="width:40px;height:40px;border-radius:6px;object-fit:cover;background:#171822" />`
      : `<img src="/logo/modelman_logo_64.png" alt="" style="width:40px;height:40px;border-radius:6px;object-fit:contain;background:#25293a;border:1px solid rgba(255,255,255,0.18);padding:2px;opacity:0.98" />`;

    const types = (m.filetypes || []).map((t) => `<span class="badge badge-${escapeHtml(t)}">.${escapeHtml(t)}</span>`).join(' ');
    const tagsInline = (m.tags || []).slice(0, 3).map((t) => `<span class="tag" style="font-size:10px;cursor:default;">#${escapeHtml(t)}</span>`).join(' ');

    return {
      id: m.id,
      select: `<input type="checkbox" data-row-select="1" data-id="${m.id}" ${selectedSet.has(m.id) ? 'checked' : ''} />`,
      preview: thumb,
      name: `<a href="/library/${m.id}" style="color:inherit;text-decoration:none;font-weight:600;">${escapeHtml(m.name)}</a><div style="color:var(--muted);font-size:11px;">${escapeHtml(m.folder || '/')} · ${m.file_count || 1} file(s)</div>`,
      status: `<span class="status-badge status-${escapeHtml(m.status || 'new')}">${escapeHtml(m.status || 'new')}</span>`,
      types,
      rating: m.rating > 0 ? Number(m.rating).toFixed(1) : '-',
      tags: tagsInline,
      actions: `
        <div style="display:flex;gap:6px;justify-content:flex-end;">
          <button type="button" data-action="open-in-slicer" data-id="${m.id}" class="btn btn-ghost btn-sm" title="Open in Bambu Studio" style="padding:5px 8px;line-height:0;color:var(--cyan);">${featherSvg('external-link')}</button>
          <button type="button" data-action="upload-gcode" data-id="${m.id}" class="btn btn-ghost btn-sm" title="Upload gcode.3mf" style="padding:5px 8px;line-height:0;color:var(--cyan);">${featherSvg('upload')}</button>
          <button type="button" data-action="edit" data-id="${m.id}" class="btn btn-ghost btn-sm" title="Edit" style="padding:5px 8px;line-height:0;">${featherSvg('edit-2')}</button>
          <a href="${modelsApi.downloadUrl(m.id)}" class="btn btn-ghost btn-sm" title="Download" style="padding:5px 8px;line-height:0;">${featherSvg('download')}</a>
          <button type="button" data-action="delete" data-id="${m.id}" class="btn btn-ghost btn-sm" style="color:var(--accent);padding:5px 8px;line-height:0;" title="Delete">${featherSvg('trash-2')}</button>
        </div>
      `,
    };
  });

  const handleTableAction = async (action, modelId) => {
    if (action === 'open-in-slicer') {
      openInSlicer(modelId);
      return;
    }
    if (action === 'upload-gcode') {
      setGcodeUploadModelId(modelId);
      gcodeInputRef.current?.click();
      return;
    }
    if (action === 'edit') {
      const model = models.find((m) => m.id === modelId);
      if (model) setEditingModel(model);
      return;
    }
    if (action !== 'delete') return;
    const model = models.find((m) => m.id === modelId);
    if (!model) return;
    if (!window.confirm(`Delete "${model.name}" from library?`)) return;
    try {
      await modelsApi.delete(modelId, false);
      await load();
    } catch (err) {
      alert(err.message || 'Delete failed');
    }
  };

  const handleSelectToggle = (modelId, checked) => {
    setSelectedIds((prev) => {
      if (checked) return prev.includes(modelId) ? prev : [...prev, modelId];
      return prev.filter((x) => x !== modelId);
    });
  };

  const onUploadGcode = async (files) => {
    const file = files?.[0];
    if (!file || !gcodeUploadModelId || gcodeUploading) return;
    setGcodeUploading(true);
    try {
      await modelsApi.uploadGcode(gcodeUploadModelId, file);
      await load();
    } catch (err) {
      alert(err.message || 'Upload failed');
    } finally {
      setGcodeUploading(false);
      setGcodeUploadModelId(null);
      if (gcodeInputRef.current) gcodeInputRef.current.value = '';
    }
  };

  return (
    <div className="fade-in" style={{ padding: 32 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 700 }}>Library</h1>
          <p style={{ color: 'var(--muted)', fontSize: 13, marginTop: 3 }}>
            {total} model{total !== 1 ? 's' : ''}
            {folder && ` in ${folder}`}
            {tag && ` tagged "${tag}"`}
            {status && ` · ${STATUSES.find((s) => s.value === status)?.label}`}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button className={`btn btn-ghost btn-sm ${view === 'grid' ? 'btn-primary' : ''}`} onClick={() => setView('grid')}><Grid size={14} /></button>
          <button className={`btn btn-ghost btn-sm ${view === 'list' ? 'btn-primary' : ''}`} onClick={() => setView('list')}><List size={14} /></button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, marginBottom: 20, flexWrap: 'wrap', alignItems: 'center' }}>
        <select value={folder} onChange={(e) => setFilter('folder', e.target.value)} style={{ minWidth: 140 }}>
          <option value="">All Folders</option>
          {folders.map((f) => <option key={f.folder} value={f.folder}>{f.folder} ({f.count})</option>)}
        </select>

        <select value={status} onChange={(e) => setFilter('status', e.target.value)}>
          {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>

        <select value={filetype} onChange={(e) => setFilter('filetype', e.target.value)}>
          <option value="">All Types</option>
          <option value="stl">.STL</option>
          <option value="3mf">.3MF</option>
        </select>
        <select value={tag} onChange={(e) => setFilter('tag', e.target.value)} style={{ minWidth: 220 }}>
          <option value="">All Tags</option>
          {[...tags].sort((a, b) => a.name.localeCompare(b.name)).map((t) => (
            <option key={t.name} value={t.name}>
              #{t.name} ({t.count})
            </option>
          ))}
        </select>

        <select value={`${sortBy}:${sortDir}`} onChange={(e) => {
          const [sb, sd] = e.target.value.split(':');
          setFilter('sortBy', sb);
          setFilter('sortDir', sd);
        }}>
          <option value="name:ASC">Name A-Z</option>
          <option value="name:DESC">Name Z-A</option>
          <option value="rating:DESC">Top Rated</option>
          <option value="print_count:DESC">Most Printed</option>
          <option value="created_at:DESC">Newest</option>
          <option value="filesize:DESC">Largest</option>
        </select>

        {tag && <button className="tag active" onClick={() => setFilter('tag', '')}>#{tag} x</button>}
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 20, alignItems: 'center' }}>
        {topTags.map((t) => (
          <button key={t.name} className={`tag ${tag === t.name ? 'active' : ''}`} onClick={() => setFilter('tag', tag === t.name ? '' : t.name)}>
            #{t.name}
            <span style={{ opacity: 0.6, fontSize: 10 }}>{t.count}</span>
          </button>
        ))}
      </div>

      {loading ? (
        <div style={{ padding: 60, display: 'flex', justifyContent: 'center', gap: 12 }}>
          <div className="spinner" /> Loading...
        </div>
      ) : models.length === 0 ? (
        <div style={{ padding: 60, textAlign: 'center', color: 'var(--muted)' }}>
          <FolderOpen size={40} style={{ marginBottom: 12, opacity: 0.4 }} />
          <p>No models found. Upload some .stl or .3mf files.</p>
        </div>
      ) : view === 'grid' ? (
        <div className="grid-3">
          {models.map((m) => <ModelCard key={m.id} model={m} onTagClick={(t) => setFilter('tag', t)} onOpenInSlicer={openInSlicer} />)}
        </div>
      ) : (
        <>
          <div className="card" style={{ padding: 10, marginBottom: 10, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn btn-ghost btn-sm" onClick={selectedIds.length ? clearSelection : selectAllPage}>
              {selectedIds.length ? 'Clear Selection' : 'Select Page'}
            </button>
            <span className="muted" style={{ fontSize: 12 }}>Selected: {selectedIds.length}</span>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--muted)' }}>
              <input type="checkbox" checked={bulkDeleteFiles} onChange={(e) => setBulkDeleteFiles(e.target.checked)} />
              Delete files on disk
            </label>
            <button className="btn btn-sm" style={{ background: 'var(--accent)', color: '#fff' }} onClick={runBulkDelete} disabled={!selectedIds.length || bulkRunning}>
              {bulkRunning ? 'Deleting...' : 'Delete Selected'}
            </button>
          </div>

          <DataTable
            data={tableRows}
            columns={[
              { title: '', data: 'select', orderable: false, searchable: false, width: '30px' },
              { title: 'Preview', data: 'preview', orderable: false, searchable: false, width: '56px' },
              { title: 'Name', data: 'name' },
              { title: 'Status', data: 'status' },
              { title: 'Types', data: 'types', orderable: false },
              { title: 'Rating', data: 'rating' },
              { title: 'Tags', data: 'tags', orderable: false },
              { title: 'Actions', data: 'actions', orderable: false, searchable: false, className: 'dt-actions' },
            ]}
            order={[[2, 'asc']]}
            pageLength={25}
            onAction={handleTableAction}
            onSelectToggle={handleSelectToggle}
            toolbarRight={(
              <button className="btn btn-primary btn-sm" onClick={() => setShowCreateModal(true)}>
                <Plus size={13} /> Create
              </button>
            )}
          />
        </>
      )}

      {showCreateModal && (
        <UploadModal onClose={() => { setShowCreateModal(false); load(); }} />
      )}
      <input
        ref={gcodeInputRef}
        type="file"
        accept=".gcode.3mf,.3mf"
        style={{ display: 'none' }}
        onChange={(e) => onUploadGcode(e.target.files)}
      />

      {editingModel && (
        <ModelEditModal
          model={editingModel}
          busy={editBusy}
          onClose={() => setEditingModel(null)}
          onSave={async (patch) => {
            setEditBusy(true);
            try {
              const { tags, ...metaPatch } = patch;
              await modelsApi.update(editingModel.id, metaPatch);
              await tagsApi.set(editingModel.id, tags);
              await load();
              setEditingModel(null);
            } finally {
              setEditBusy(false);
            }
          }}
        />
      )}

      {totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginTop: 32 }}>
          <button className="btn btn-ghost btn-sm" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>{'<-'} Prev</button>
          <span style={{ padding: '6px 12px', fontFamily: 'var(--font-mono)', fontSize: 13 }}>{page} / {totalPages}</span>
          <button className="btn btn-ghost btn-sm" disabled={page === totalPages} onClick={() => setPage((p) => p + 1)}>Next {'->'}</button>
        </div>
      )}
    </div>
  );
}

function ModelEditModal({ model, busy, onClose, onSave }) {
  const [name, setName] = useState(model.name || '');
  const [description, setDescription] = useState(model.description || '');
  const [designer, setDesigner] = useState(model.designer || '');
  const [sourceUrl, setSourceUrl] = useState(model.source_url || '');
  const [status, setStatus] = useState(model.status || 'new');
  const [preferredFilament, setPreferredFilament] = useState(model.preferred_filament || '');
  const [isMulticolor, setIsMulticolor] = useState(!!model.is_multicolor);
  const [tagsText, setTagsText] = useState((model.tags || []).join(', '));

  useEffect(() => {
    setName(model.name || '');
    setDescription(model.description || '');
    setDesigner(model.designer || '');
    setSourceUrl(model.source_url || '');
    setStatus(model.status || 'new');
    setPreferredFilament(model.preferred_filament || '');
    setIsMulticolor(!!model.is_multicolor);
    setTagsText((model.tags || []).join(', '));
  }, [model]);

  const save = async () => {
    await onSave({
      name: name.trim(),
      description,
      designer: designer.trim(),
      source_url: sourceUrl.trim(),
      status,
      preferred_filament: preferredFilament.trim(),
      is_multicolor: isMulticolor,
      tags: tagsText.split(',').map((t) => t.trim()).filter(Boolean),
    });
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 1400, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div className="card" style={{ width: 'min(760px, 96vw)', padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <div style={{ fontWeight: 700 }}>Edit Model</div>
          <button className="btn btn-ghost btn-sm" onClick={onClose} disabled={busy}><X size={14} /></button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" />
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {STATUSES.filter((s) => s.value).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <input value={designer} onChange={(e) => setDesigner(e.target.value)} placeholder="Designer" />
          <input value={preferredFilament} onChange={(e) => setPreferredFilament(e.target.value)} placeholder="Preferred filament" />
          <input value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} style={{ gridColumn: '1 / span 2' }} placeholder="Source URL" />
          <input value={tagsText} onChange={(e) => setTagsText(e.target.value)} style={{ gridColumn: '1 / span 2' }} placeholder="Tags (comma separated)" />
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} style={{ gridColumn: '1 / span 2' }} placeholder="Description" />
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
            <input type="checkbox" checked={isMulticolor} onChange={(e) => setIsMulticolor(e.target.checked)} />
            Multicolor
          </label>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          <button className="btn btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn btn-primary" onClick={save} disabled={busy}><Save size={13} /> Save</button>
        </div>
      </div>
    </div>
  );
}

