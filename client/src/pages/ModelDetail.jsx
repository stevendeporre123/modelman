import { useState, useEffect, useMemo, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft, Star, Printer, Download, Edit2, Save, X, Trash2, Upload,
  Tag, RefreshCw, ExternalLink, Files, Crown, Camera, ChevronLeft, ChevronRight
} from 'lucide-react';
import { modelsApi, tagsApi, bambuApi } from '../lib/api';
import PreviewStudioModal from '../components/PreviewStudioModal';

const STATUSES = [
  { value: 'new',      label: 'New',      cls: 'status-new' },
  { value: 'to_test',  label: 'To Test',  cls: 'status-to_test' },
  { value: 'accepted', label: 'Accepted', cls: 'status-accepted' },
  { value: 'to_adapt', label: 'To Adapt', cls: 'status-to_adapt' },
  { value: 'garbage',  label: 'Garbage',  cls: 'status-garbage' },
];
const FILAMENT_OPTIONS = [
  '',
  'PLA',
  'PLA+',
  'PETG',
  'ABS',
  'ASA',
  'TPU',
  'PA (Nylon)',
  'PC',
  'PVB',
  'HIPS',
  'Wood PLA',
  'Silk PLA',
  'Matte PLA',
];

export default function ModelDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [model, setModel] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [editData, setEditData] = useState({});
  const [tagInput, setTagInput] = useState('');
  const [printing, setPrinting] = useState(false);
  const [printStatus, setPrintStatus] = useState(null);
  const [reindexingFolder, setReindexingFolder] = useState(false);
  const [autoTagging, setAutoTagging] = useState(false);
  const [processingPreview, setProcessingPreview] = useState(false);
  const [autoProcessedId, setAutoProcessedId] = useState(null);
  const [gcodeUploading, setGcodeUploading] = useState(false);
  const [userRating, setUserRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [studioOpen, setStudioOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const gcodeInputRef = useRef(null);

  const load = async () => {
    try {
      const m = await modelsApi.get(id);
      setModel(m);
      setEditData({
        name: m.name || '',
        description: m.description || '',
        source_url: m.source_url || '',
        designer: m.designer || '',
        preferred_filament: m.preferred_filament || '',
        is_multicolor: !!m.is_multicolor,
      });
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [id]);

  useEffect(() => {
    if (!model || processingPreview) return;
    const primary = model.files?.find(f => f.is_primary) || model.files?.[0];
    const needsPreview = primary && primary.filetype === 'stl' && !primary.preview;
    if (!needsPreview || autoProcessedId === model.id) return;
    setAutoProcessedId(model.id);
    setProcessingPreview(true);
    modelsApi.processPreview(model.id)
      .then(() => load())
      .catch(console.error)
      .finally(() => setProcessingPreview(false));
  }, [model, autoProcessedId, processingPreview]);

  const galleryImages = useMemo(() => {
    if (!model) return [];
    const items = [];
    const seenLarge = new Set();
    const push = ({ largeSrc, thumbSrc, label, fileId = null }) => {
      const large = largeSrc || thumbSrc;
      const thumb = thumbSrc || largeSrc;
      if (!large || !thumb || seenLarge.has(large)) return;
      seenLarge.add(large);
      items.push({ largeSrc: large, thumbSrc: thumb, label, fileId });
    };

    const primary = model.files?.find(f => f.is_primary) || model.files?.[0];
    if (primary) {
      push({
        largeSrc: primary.preview || primary.thumbnail,
        thumbSrc: primary.thumbnail || primary.preview,
        label: `${primary.filename} (primary)`,
        fileId: primary.id
      });
    }

    for (const file of model.files || []) {
      push({
        largeSrc: file.preview || file.thumbnail,
        thumbSrc: file.thumbnail || file.preview,
        label: file.filename,
        fileId: file.id
      });
      push({
        largeSrc: file.preview,
        thumbSrc: file.thumbnail || file.preview,
        label: `${file.filename} (preview)`,
        fileId: file.id
      });
    }
    for (const file of model.image_files || []) {
      const rawImage = modelsApi.imageUrl(model.id, file.id);
      push({
        largeSrc: rawImage,
        thumbSrc: file.thumbnail || rawImage,
        label: `${file.filename} (image)`,
        fileId: file.id
      });
    }

    push({
      largeSrc: model.thumbnail,
      thumbSrc: model.thumbnail,
      label: `${model.name} (model thumbnail)`
    });
    return items;
  }, [model]);

  useEffect(() => {
    if (!galleryOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setGalleryOpen(false);
      if (e.key === 'ArrowLeft') {
        setGalleryIndex(prev => (prev - 1 + galleryImages.length) % galleryImages.length);
      }
      if (e.key === 'ArrowRight') {
        setGalleryIndex(prev => (prev + 1) % galleryImages.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [galleryOpen, galleryImages.length]);

  const handleSave = async () => {
    await modelsApi.update(id, editData);
    setEditing(false);
    load();
  };

  const handleStatusChange = async (newStatus) => {
    await modelsApi.update(id, { status: newStatus });
    load();
  };

  const handleRate = async (r) => {
    setUserRating(r);
    await modelsApi.rate(id, r);
    load();
  };

  const handleSetTags = async (tags) => {
    await tagsApi.set(id, tags);
    load();
  };

  const addTag = async () => {
    const tag = tagInput.trim().toLowerCase();
    if (!tag) return;
    const currentTags = model.tags || [];
    if (!currentTags.includes(tag)) await handleSetTags([...currentTags, tag]);
    setTagInput('');
  };

  const removeTag = async (tag) => {
    await handleSetTags((model.tags || []).filter(t => t !== tag));
  };

  const handleAutoTag = async () => {
    setAutoTagging(true);
    try { await tagsApi.autotag(id); load(); }
    catch (e) { console.error(e); }
    finally { setAutoTagging(false); }
  };

  const handlePrint = async (fileId) => {
    setPrinting(true);
    try {
      const res = await bambuApi.print({ modelId: id, fileId });
      setPrintStatus({ success: true, message: `Print job sent! Job ID: ${res.jobId}` });
    } catch (e) {
      setPrintStatus({ success: false, message: e.message });
    } finally { setPrinting(false); }
  };

  const handleUploadGcode = async (files) => {
    const file = files?.[0];
    if (!file || gcodeUploading) return;
    setGcodeUploading(true);
    try {
      await modelsApi.uploadGcode(id, file);
      await load();
    } catch (e) {
      alert(e.message || 'Upload failed');
    } finally {
      setGcodeUploading(false);
      if (gcodeInputRef.current) gcodeInputRef.current.value = '';
    }
  };

  const handleReindexFolder = async () => {
    setReindexingFolder(true);
    try {
      const result = await modelsApi.reindexFolder(id);
      await load();
      const r = result?.report || {};
      alert(`Reindex done: ${r.indexedPrintables || 0} printable, ${r.indexedAssets || 0} assets`);
    } catch (e) {
      alert(e.message || 'Reindex failed');
    } finally {
      setReindexingFolder(false);
    }
  };

  const handleSetThumbnailFromImage = async (fileId) => {
    try {
      await modelsApi.setThumbnailFromImage(id, fileId);
      await load();
    } catch (e) {
      alert(e.message || 'Failed to set thumbnail');
    }
  };

  const handleDelete = async () => {
    if (!window.confirm(`Delete "${model.name}" from library?`)) return;
    await modelsApi.delete(id, false);
    navigate('/library');
  };

  const handleDeleteFile = async (fileId) => {
    if (model.files.length === 1) {
      if (!window.confirm('This is the last file. Deleting it will remove the whole model group.')) return;
    }
    await modelsApi.deleteFile(id, fileId, false);
    load();
  };

  const handleSetPrimary = async (fileId) => {
    await modelsApi.setPrimary(id, fileId);
    load();
  };

  const handleProcessPreview = async () => {
    setProcessingPreview(true);
    try {
      await modelsApi.processPreview(id);
      await load();
    } catch (e) {
      console.error(e);
      alert(e.message || 'Failed to process preview');
    } finally {
      setProcessingPreview(false);
    }
  };

  useEffect(() => {
    if (!galleryOpen || !galleryImages.length) return;
    if (galleryIndex > galleryImages.length - 1) setGalleryIndex(0);
  }, [galleryOpen, galleryImages, galleryIndex]);

  const openGalleryAtSource = (src, fileId = null) => {
    if (!galleryImages.length) return;
    let idx = -1;
    if (fileId) idx = galleryImages.findIndex(img => img.fileId === fileId);
    if (idx < 0 && src) {
      idx = galleryImages.findIndex(img => img.largeSrc === src || img.thumbSrc === src);
    }
    setGalleryIndex(idx >= 0 ? idx : 0);
    setGalleryOpen(true);
  };

  if (loading) return <div style={{ padding: 40, display: 'flex', gap: 12 }}><div className="spinner" /> Loading...</div>;
  if (!model) return <div style={{ padding: 40 }}>Model not found.</div>;

  const primaryFile = model.files?.find(f => f.is_primary) || model.files?.[0];
  const imageFiles = model.image_files || [];
  const isGcodeFile = (file) => !!(file && (file.is_gcode_3mf || /\.gcode\.3mf$/i.test(file.filename || '')));
  const firstGcodeFile = (model.files || []).find(isGcodeFile) || null;
  const gcodeInfo = firstGcodeFile?.gcode_info || null;
  const currentStatus = STATUSES.find(s => s.value === model.status) || STATUSES[0];
  const heroImage = model.thumbnail || primaryFile?.preview || primaryFile?.thumbnail;
  const filamentPreset = FILAMENT_OPTIONS.includes(editData.preferred_filament || '')
    ? (editData.preferred_filament || '')
    : '__custom__';

  return (
    <>
    <div className="fade-in" style={{ padding: 32, maxWidth: 960 }}>
      <Link to="/library" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--muted)', marginBottom: 20, fontSize: 13 }}>
        <ArrowLeft size={14} /> Back to Library
      </Link>

      <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: 24 }}>
        {/* Left: thumbnail + actions */}
        <div>
          <div style={{
            aspectRatio: '1', borderRadius: 10, overflow: 'hidden',
            background: (primaryFile?.filetype === '3mf')
              ? 'linear-gradient(135deg, #0f3460, #00d4aa)'
              : 'linear-gradient(135deg, #1a1a2e, #e94560)',
            marginBottom: 16,
            position: 'relative'
          }}>
            {heroImage
              ? <img
                  src={heroImage}
                  alt={model.name}
                  style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: 'center', cursor: galleryImages.length ? 'zoom-in' : 'default' }}
                  onClick={() => openGalleryAtSource(heroImage, primaryFile?.id || null)}
                />
              : <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 48, fontWeight: 700, color: 'rgba(255,255,255,0.5)', fontFamily: 'var(--font-mono)' }}>
                  {model.name.slice(0, 2).toUpperCase()}
                </div>}
            {processingPreview && (
              <div style={{
                position: 'absolute',
                inset: 0,
                background: 'rgba(8,10,18,0.45)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 10,
                color: '#fff'
              }}>
                <div className="spinner" />
                <div style={{ fontSize: 12, fontFamily: 'var(--font-mono)', opacity: 0.95 }}>
                  Preview opnieuw genereren...
                </div>
              </div>
            )}
          </div>

          {/* Actions */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button
              className="btn btn-ghost"
              style={{ width: '100%', justifyContent: 'center', color: 'var(--cyan)' }}
              onClick={async () => {
                try { await modelsApi.openInSlicer(id); }
                catch (e) { alert(e.message || 'Could not open in Bambu Studio'); }
              }}
            >
              <ExternalLink size={14} /> Open in Bambu Studio
            </button>
            <a href={modelsApi.downloadUrl(id, primaryFile?.id)} className="btn btn-ghost" style={{ width: '100%', justifyContent: 'center' }}>
              <Download size={14} /> Download Primary
            </a>
            <button className="btn btn-ghost" style={{ width: '100%', justifyContent: 'center' }} onClick={handleProcessPreview} disabled={processingPreview}>
              <RefreshCw size={14} className={processingPreview ? 'spin' : ''} />
              {processingPreview ? 'Processing Preview...' : 'Process Preview'}
            </button>
            <button className="btn btn-ghost" style={{ width: '100%', justifyContent: 'center' }} onClick={handleReindexFolder} disabled={reindexingFolder}>
              <RefreshCw size={14} className={reindexingFolder ? 'spin' : ''} />
              {reindexingFolder ? 'Reindexing Folder...' : 'Reindex Folder'}
            </button>
            <button className="btn btn-ghost" style={{ width: '100%', justifyContent: 'center' }} onClick={() => setStudioOpen(true)}>
              <Camera size={14} /> Preview Studio
            </button>
            <button
              className="btn btn-ghost"
              style={{ width: '100%', justifyContent: 'center', color: 'var(--cyan)' }}
              onClick={() => gcodeInputRef.current?.click()}
              disabled={gcodeUploading}
            >
              <Upload size={14} /> {gcodeUploading ? 'Uploading gcode...' : 'Upload gcode.3mf'}
            </button>
            <input
              ref={gcodeInputRef}
              type="file"
              accept=".gcode.3mf,.3mf"
              style={{ display: 'none' }}
              onChange={(e) => handleUploadGcode(e.target.files)}
            />
            <button className="btn btn-ghost" style={{ width: '100%', justifyContent: 'center', color: 'var(--accent)' }}
              onClick={handleDelete}>
              <Trash2 size={14} /> Remove from Library
            </button>
          </div>

          {printStatus && (
            <div style={{
              marginTop: 12, padding: '10px 12px', borderRadius: 6,
              background: printStatus.success ? 'rgba(0,212,170,0.1)' : 'rgba(230,57,70,0.1)',
              border: `1px solid ${printStatus.success ? 'var(--cyan)' : 'var(--accent)'}`,
              fontSize: 12
            }}>
              {printStatus.message}
            </div>
          )}

          {/* Meta info */}
          <div className="card" style={{ padding: 14, marginTop: 14 }}>
            <div style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Info</div>
            {[
              { label: 'Files',  value: `${model.file_count || model.files?.length || 1} file(s)` },
              { label: 'Types',  value: <div style={{ display: 'flex', gap: 3, justifyContent: 'flex-end' }}>{(model.filetypes || []).map(t => <span key={t} className={`badge badge-${t}`}>.{t}</span>)}</div> },
              { label: 'Size',   value: `${((model.filesize || 0) / 1024 / 1024).toFixed(2)} MB` },
              { label: 'GCode', value: firstGcodeFile ? 'Available' : 'Missing' },
              { label: 'Print time', value: gcodeInfo?.printTimeText || (gcodeInfo?.printTimeSeconds ? `${Math.round(gcodeInfo.printTimeSeconds / 60)} min` : '-') },
              { label: 'Filament g', value: gcodeInfo?.filamentWeightGrams != null ? Number(gcodeInfo.filamentWeightGrams).toFixed(2) : '-' },
              { label: 'Filament mm', value: gcodeInfo?.filamentUsedMm != null ? Number(gcodeInfo.filamentUsedMm).toFixed(0) : '-' },
              { label: 'Filament', value: model.preferred_filament || '-' },
              { label: 'Color mode', value: model.is_multicolor ? 'Multicolor' : 'Single color' },
              { label: 'Prints', value: model.print_count },
              { label: 'Added',  value: new Date(model.created_at).toLocaleDateString() },
            ].map(({ label, value }) => (
              <div key={label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 0', borderBottom: '1px solid var(--border)', fontSize: 12 }}>
                <span style={{ color: 'var(--muted)' }}>{label}</span>
                <span style={{ fontFamily: 'var(--font-mono)' }}>{value}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Right: details */}
        <div>
          {/* Title + status + edit */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
            <div>
              {editing ? (
                <input
                  value={editData.name || ''}
                  onChange={e => setEditData(d => ({ ...d, name: e.target.value }))}
                  placeholder="Model name"
                  style={{ width: '100%', maxWidth: 560, fontFamily: 'var(--font-mono)', fontSize: 20, fontWeight: 700, lineHeight: 1.2, marginBottom: 6 }}
                />
              ) : (
                <h1 style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 700, lineHeight: 1.2 }}>{model.name}</h1>
              )}
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6, flexWrap: 'wrap' }}>
                {!!model.is_multicolor && (
                  <span className="status-badge" style={{ background: 'rgba(255,214,10,0.16)', border: '1px solid rgba(255,214,10,0.35)', color: '#ffd60a' }}>
                    Multicolor
                  </span>
                )}
                {model.preferred_filament && (
                  <span className="tag" style={{ cursor: 'default' }}>Filament: {model.preferred_filament}</span>
                )}
              </div>
              {model.folder && (
                <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4, fontFamily: 'var(--font-mono)' }}>
                  {model.folder}
                </div>
              )}
            </div>
            <button className="btn btn-ghost btn-sm" onClick={() => setEditing(!editing)}>
              {editing ? <><X size={13} /> Cancel</> : <><Edit2 size={13} /> Edit</>}
            </button>
          </div>

          {/* Status selector */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>Status:</span>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {STATUSES.map(s => (
                <button key={s.value}
                  className={`status-badge ${s.cls}`}
                  style={{ cursor: 'pointer', opacity: model.status === s.value ? 1 : 0.4, border: model.status === s.value ? undefined : '1px solid transparent' }}
                  onClick={() => handleStatusChange(s.value)}>
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {/* Rating */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
            <div style={{ display: 'flex', gap: 3 }}>
              {[1,2,3,4,5].map(s => (
                <span key={s}
                  className={`star ${s <= (hoverRating || userRating || Math.round(model.rating)) ? 'filled' : ''}`}
                  onMouseEnter={() => setHoverRating(s)}
                  onMouseLeave={() => setHoverRating(0)}
                  onClick={() => handleRate(s)}
                  style={{ fontSize: 20 }}>★</span>
              ))}
            </div>
            <span style={{ fontSize: 13, color: 'var(--muted)' }}>
              {model.rating > 0 ? `${Number(model.rating).toFixed(1)} (${model.rating_count} rating${model.rating_count !== 1 ? 's' : ''})` : 'Not rated yet'}
            </span>
          </div>

          {/* Description */}
          <div style={{ marginBottom: 20 }}>
            <label style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)', textTransform: 'uppercase', letterSpacing: '0.06em', display: 'block', marginBottom: 6 }}>Description</label>
            {editing ? (
              <textarea value={editData.description}
                onChange={e => setEditData(d => ({ ...d, description: e.target.value }))}
                rows={3} style={{ width: '100%', resize: 'vertical' }}
                placeholder="Describe this model..." />
            ) : (
              <p style={{ fontSize: 14, color: model.description ? 'var(--text)' : 'var(--muted)', lineHeight: 1.6 }}>
                {model.description || 'No description. Click Edit to add one.'}
              </p>
            )}
          </div>

          {/* Designer + URL */}
          {editing && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 20 }}>
              <div>
                <label style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)', textTransform: 'uppercase', letterSpacing: '0.06em', display: 'block', marginBottom: 6 }}>Designer</label>
                <input value={editData.designer} onChange={e => setEditData(d => ({ ...d, designer: e.target.value }))} placeholder="Designer name" style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)', textTransform: 'uppercase', letterSpacing: '0.06em', display: 'block', marginBottom: 6 }}>Source URL</label>
                <input value={editData.source_url} onChange={e => setEditData(d => ({ ...d, source_url: e.target.value }))} placeholder="https://..." style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)', textTransform: 'uppercase', letterSpacing: '0.06em', display: 'block', marginBottom: 6 }}>Preferred Filament</label>
                <select
                  value={filamentPreset}
                  onChange={e => {
                    const v = e.target.value;
                    setEditData(d => ({ ...d, preferred_filament: v === '__custom__' ? (d.preferred_filament || '') : v }));
                  }}
                  style={{ width: '100%' }}
                >
                  <option value="">No preference</option>
                  {FILAMENT_OPTIONS.filter(Boolean).map(opt => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                  <option value="__custom__">Custom...</option>
                </select>
                {filamentPreset === '__custom__' && (
                  <input
                    value={editData.preferred_filament || ''}
                    onChange={e => setEditData(d => ({ ...d, preferred_filament: e.target.value }))}
                    placeholder="Type custom filament..."
                    style={{ width: '100%', marginTop: 8 }}
                  />
                )}
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text)', marginTop: 22 }}>
                <input
                  type="checkbox"
                  checked={!!editData.is_multicolor}
                  onChange={e => setEditData(d => ({ ...d, is_multicolor: e.target.checked }))}
                />
                Multicolor model
              </label>
            </div>
          )}
          {!editing && (model.designer || model.source_url) && (
            <div style={{ display: 'flex', gap: 16, marginBottom: 20 }}>
              {model.designer && <span style={{ fontSize: 13 }}>👤 {model.designer}</span>}
              {model.source_url && (
                <a href={model.source_url} target="_blank" rel="noopener noreferrer"
                  style={{ fontSize: 13, color: 'var(--cyan)', display: 'flex', alignItems: 'center', gap: 4 }}>
                  <ExternalLink size={12} /> Source
                </a>
              )}
            </div>
          )}
          {editing && (
            <button className="btn btn-primary" style={{ marginBottom: 20 }} onClick={handleSave}>
              <Save size={14} /> Save Changes
            </button>
          )}

          {/* Files list */}
          {model.files?.length > 0 && (
            <div style={{ marginBottom: 24 }}>
              <div style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Files size={12} /> Files ({model.files.length})
              </div>
              {model.files.map(file => {
                const filePreview = file.preview || file.thumbnail || primaryFile?.preview || model.thumbnail;
                return (
                <div key={file.id} className="card" style={{ padding: '10px 14px', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{ width: 44, height: 44, borderRadius: 6, overflow: 'hidden', background: 'var(--bg3)', flexShrink: 0 }}>
                    {filePreview
                      ? <img
                          src={filePreview}
                          alt=""
                          style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: 'center', cursor: galleryImages.length ? 'zoom-in' : 'default' }}
                          onClick={() => openGalleryAtSource(filePreview, file.id)}
                        />
                      : null}
                  </div>
                  <span className={`badge badge-${file.filetype}`}>.{file.filetype}</span>
	                  <div style={{ flex: 1, minWidth: 0 }}>
	                    <div style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{file.filename}</div>
	                    <div style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}>
	                      {(file.filesize / 1024 / 1024).toFixed(2)} MB
	                    </div>
                      {isGcodeFile(file) && file.gcode_info && (
                        <div style={{ fontSize: 11, color: 'var(--cyan)', fontFamily: 'var(--font-mono)' }}>
                          {file.gcode_info.printTimeText || (file.gcode_info.printTimeSeconds ? `${Math.round(file.gcode_info.printTimeSeconds / 60)} min` : '')}
                          {file.gcode_info.filamentWeightGrams != null ? ` • ${Number(file.gcode_info.filamentWeightGrams).toFixed(2)}g` : ''}
                        </div>
                      )}
	                  </div>
                  {file.is_primary ? (
                    <Crown size={13} color="#ffd60a" title="Primary file" />
                  ) : (
                    <button className="btn btn-ghost btn-sm" title="Set as primary" onClick={() => handleSetPrimary(file.id)}>
                      <Crown size={12} />
                    </button>
                  )}
	                  <button className="btn btn-cyan btn-sm" onClick={() => handlePrint(file.id)} disabled={printing || !isGcodeFile(file)} title={isGcodeFile(file) ? 'Send to printer' : 'Requires gcode.3mf'}>
	                    <Printer size={12} /> Print
	                  </button>
                  <a href={modelsApi.downloadUrl(id, file.id)} className="btn btn-ghost btn-sm">
                    <Download size={12} />
                  </a>
                  <button className="btn btn-ghost btn-sm" style={{ color: 'var(--accent)' }}
                    onClick={() => handleDeleteFile(file.id)}>
                    <Trash2 size={12} />
                  </button>
                </div>
              )})}
            </div>
          )}

          {/* Image files */}
          {imageFiles.length > 0 && (
            <div style={{ marginBottom: 24 }}>
              <div style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 }}>
                Images ({imageFiles.length})
              </div>
              {imageFiles.map((file) => {
                const rawImage = modelsApi.imageUrl(id, file.id);
                const isCurrentThumb = model.thumbnail === rawImage || model.thumbnail === file.thumbnail || model.thumbnail === file.preview;
                return (
                  <div key={file.id} className="card" style={{ padding: '10px 14px', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 10 }}>
                    <img src={rawImage} alt={file.filename} style={{ width: 44, height: 44, borderRadius: 6, objectFit: 'cover', background: 'var(--bg3)' }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{file.filename}</div>
                      <div style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}>
                        {(file.filesize / 1024 / 1024).toFixed(2)} MB
                      </div>
                    </div>
                    <button
                      className="btn btn-ghost btn-sm"
                      style={{ color: isCurrentThumb ? 'var(--cyan)' : 'var(--muted)' }}
                      onClick={() => handleSetThumbnailFromImage(file.id)}
                      disabled={isCurrentThumb}
                      title={isCurrentThumb ? 'Current thumbnail' : 'Set as thumbnail'}
                    >
                      <Camera size={12} /> {isCurrentThumb ? 'Thumbnail' : 'Set Thumb'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Tags */}
          <div style={{ marginBottom: 24 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <label style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Tags</label>
              <button className="btn btn-ghost btn-sm" onClick={handleAutoTag} disabled={autoTagging}>
                <RefreshCw size={11} className={autoTagging ? 'spin' : ''} />
                {autoTagging ? 'Tagging...' : 'Auto-tag'}
              </button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
              {(model.tags || []).map(t => (
                <span key={t} className="tag active" style={{ cursor: 'default' }}>
                  #{t}
                  <button onClick={() => removeTag(t)} style={{ color: 'rgba(255,255,255,0.7)', marginLeft: 2, lineHeight: 1 }}>×</button>
                </span>
              ))}
              {model.tags?.length === 0 && <span style={{ fontSize: 13, color: 'var(--muted)' }}>No tags yet</span>}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input value={tagInput} onChange={e => setTagInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && addTag()}
                placeholder="Add tag or parent/child..." style={{ flex: 1 }} />
              <button className="btn btn-ghost" onClick={addTag}><Tag size={13} /> Add</button>
            </div>
            <p style={{ fontSize: 11, color: 'var(--muted)', marginTop: 6 }}>
              Use <span style={{ fontFamily: 'var(--font-mono)' }}>parent/child</span> syntax for hierarchical tags, e.g. <span style={{ fontFamily: 'var(--font-mono)' }}>miniatures/dnd</span>
            </p>
          </div>

          {/* Print history */}
          {model.printJobs?.length > 0 && (
            <div>
              <div style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 }}>Print History</div>
              {model.printJobs.slice(0, 5).map(job => (
                <div key={job.id} className="card" style={{ padding: '8px 12px', marginBottom: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 12, fontFamily: 'var(--font-mono)', color: job.status === 'printing' ? 'var(--cyan)' : job.status === 'done' ? '#00c853' : 'var(--muted)' }}>
                    {job.status.toUpperCase()}
                  </span>
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>{new Date(job.created_at).toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
    <PreviewStudioModal
      open={studioOpen}
      model={model}
      initialFileId={primaryFile?.id}
      onClose={() => setStudioOpen(false)}
      onSaved={load}
    />
    {galleryOpen && galleryImages.length > 0 && (
      <div
        onClick={() => setGalleryOpen(false)}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 2200,
          background: 'rgba(6,8,14,0.92)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 20
        }}
      >
        <div
          onClick={e => e.stopPropagation()}
          style={{
            width: 'min(1280px, 96vw)',
            maxHeight: '92vh',
            background: 'rgba(17,17,24,0.96)',
            border: '1px solid var(--border)',
            borderRadius: 12,
            boxShadow: 'var(--shadow)',
            overflow: 'hidden',
            display: 'grid',
            gridTemplateRows: '1fr auto'
          }}
        >
          <div style={{ position: 'relative', minHeight: 420, height: 'min(72vh, calc(100vh - 240px))', padding: '20px 68px', background: 'rgba(9,11,20,0.88)', overflow: 'hidden' }}>
            <div style={{ position: 'relative', width: '100%', height: '100%' }}>
              <img
                src={galleryImages[galleryIndex].largeSrc}
                alt={galleryImages[galleryIndex].label}
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  transform: 'translate(-50%, -50%)',
                  display: 'block',
                  width: 'auto',
                  height: 'auto',
                  maxWidth: 'min(76vw, 980px)',
                  maxHeight: 'min(64vh, 760px)',
                  objectFit: 'contain',
                  objectPosition: '50% 50%'
                }}
              />
            </div>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setGalleryOpen(false)}
              style={{ position: 'absolute', right: 10, top: 10, zIndex: 6, background: 'rgba(8,10,18,0.6)' }}
            >
              <X size={14} /> Close
            </button>
            {galleryImages.length > 1 && (
              <>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => setGalleryIndex((galleryIndex - 1 + galleryImages.length) % galleryImages.length)}
                  style={{
                    position: 'absolute',
                    left: 12,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    zIndex: 6,
                    width: 36,
                    height: 36,
                    borderRadius: 999,
                    padding: 0,
                    justifyContent: 'center',
                    background: 'rgba(8,10,18,0.82)',
                    border: '1px solid rgba(160,170,200,0.45)',
                    color: '#fff'
                  }}
                >
                  <ChevronLeft size={18} />
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => setGalleryIndex((galleryIndex + 1) % galleryImages.length)}
                  style={{
                    position: 'absolute',
                    right: 12,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    zIndex: 6,
                    width: 36,
                    height: 36,
                    borderRadius: 999,
                    padding: 0,
                    justifyContent: 'center',
                    background: 'rgba(8,10,18,0.82)',
                    border: '1px solid rgba(160,170,200,0.45)',
                    color: '#fff'
                  }}
                >
                  <ChevronRight size={18} />
                </button>
              </>
            )}
          </div>
          <div style={{ borderTop: '1px solid var(--border)', padding: 12, background: 'rgba(10,10,15,0.85)' }}>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8, fontFamily: 'var(--font-mono)' }}>
              {galleryIndex + 1} / {galleryImages.length} - {galleryImages[galleryIndex].label}
            </div>
            <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
              {galleryImages.map((img, idx) => (
                <button
                  key={`${img.largeSrc}-${idx}`}
                  onClick={() => setGalleryIndex(idx)}
                  style={{
                    width: 86,
                    height: 86,
                    borderRadius: 8,
                    overflow: 'hidden',
                    border: idx === galleryIndex ? '2px solid var(--accent)' : '1px solid var(--border)',
                    background: 'var(--bg3)',
                    flexShrink: 0
                  }}
                >
                  <img src={img.thumbSrc} alt={img.label} style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: 'center' }} />
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    )}
  </>
  );
}
