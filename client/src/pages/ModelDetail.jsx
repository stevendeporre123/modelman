import { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft, Star, Printer, Download, Edit2, Save, X, Trash2,
  Tag, RefreshCw, ExternalLink, Clock, HardDrive
} from 'lucide-react';
import { modelsApi, tagsApi, bambuApi } from '../lib/api';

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
  const [autoTagging, setAutoTagging] = useState(false);
  const [userRating, setUserRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);

  const load = async () => {
    try {
      const m = await modelsApi.get(id);
      setModel(m);
      setEditData({ description: m.description || '', source_url: m.source_url || '', designer: m.designer || '' });
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [id]);

  const handleSave = async () => {
    await modelsApi.update(id, editData);
    setEditing(false);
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
    if (!currentTags.includes(tag)) {
      await handleSetTags([...currentTags, tag]);
    }
    setTagInput('');
  };

  const removeTag = async (tag) => {
    await handleSetTags((model.tags || []).filter(t => t !== tag));
  };

  const handleAutoTag = async () => {
    setAutoTagging(true);
    try {
      const res = await tagsApi.autotag(id);
      load();
    } catch (e) { console.error(e); }
    finally { setAutoTagging(false); }
  };

  const handlePrint = async () => {
    setPrinting(true);
    try {
      const res = await bambuApi.print({ modelId: id });
      setPrintStatus({ success: true, message: `Print job sent! Job ID: ${res.jobId}` });
    } catch (e) {
      setPrintStatus({ success: false, message: e.message });
    } finally { setPrinting(false); }
  };

  const handleDelete = async () => {
    if (!window.confirm(`Delete "${model.name}" from library? (File on disk will be kept)`)) return;
    await modelsApi.delete(id, false);
    navigate('/library');
  };

  if (loading) return <div style={{ padding: 40, display: 'flex', gap: 12 }}><div className="spinner" /> Loading...</div>;
  if (!model) return <div style={{ padding: 40 }}>Model not found.</div>;

  return (
    <div className="fade-in" style={{ padding: 32, maxWidth: 900 }}>
      <Link to="/library" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--muted)', marginBottom: 20, fontSize: 13 }}>
        <ArrowLeft size={14} /> Back to Library
      </Link>

      <div style={{ display: 'grid', gridTemplateColumns: '300px 1fr', gap: 24 }}>
        {/* Left: thumbnail + actions */}
        <div>
          <div style={{
            aspectRatio: '1', borderRadius: 10, overflow: 'hidden',
            background: model.filetype === 'stl'
              ? 'linear-gradient(135deg, #1a1a2e, #e94560)'
              : 'linear-gradient(135deg, #0f3460, #00d4aa)',
            marginBottom: 16
          }}>
            {model.thumbnail
              ? <img src={model.thumbnail} alt={model.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              : <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 48, fontWeight: 700, color: 'rgba(255,255,255,0.5)', fontFamily: 'var(--font-mono)' }}>
                  {model.name.slice(0, 2).toUpperCase()}
                </div>}
          </div>

          {/* Actions */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button className="btn btn-cyan" style={{ width: '100%', justifyContent: 'center' }}
              onClick={handlePrint} disabled={printing}>
              <Printer size={14} /> {printing ? 'Sending...' : 'Print on Bambu A1'}
            </button>
            <a href={modelsApi.downloadUrl(id)} className="btn btn-ghost" style={{ width: '100%', justifyContent: 'center' }}>
              <Download size={14} /> Download
            </a>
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
            <div style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.06em' }}>File Info</div>
            {[
              { label: 'Type', value: <span className={`badge badge-${model.filetype}`}>.{model.filetype}</span> },
              { label: 'Size', value: `${(model.filesize / 1024 / 1024).toFixed(2)} MB` },
              { label: 'Prints', value: model.print_count },
              { label: 'Added', value: new Date(model.created_at).toLocaleDateString() },
            ].map(({ label, value }) => (
              <div key={label} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', borderBottom: '1px solid var(--border)', fontSize: 12 }}>
                <span style={{ color: 'var(--muted)' }}>{label}</span>
                <span style={{ fontFamily: 'var(--font-mono)' }}>{value}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Right: details */}
        <div>
          {/* Title + edit */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
            <div>
              <h1 style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 700, lineHeight: 1.2 }}>{model.name}</h1>
              {model.folder && (
                <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4, fontFamily: 'var(--font-mono)' }}>
                  📁 {model.folder}
                </div>
              )}
            </div>
            <button className="btn btn-ghost btn-sm" onClick={() => setEditing(!editing)}>
              {editing ? <><X size={13} /> Cancel</> : <><Edit2 size={13} /> Edit</>}
            </button>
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
                rows={4} style={{ width: '100%', resize: 'vertical' }}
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
                placeholder="Add a tag..." style={{ flex: 1 }} />
              <button className="btn btn-ghost" onClick={addTag}><Tag size={13} /> Add</button>
            </div>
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
  );
}
