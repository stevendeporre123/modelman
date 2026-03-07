// OpenSCAD detail page — parameter customization, thumbnail re-render, metadata & tags editor.
import { useEffect, useState, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, RefreshCw, Save, ArrowRight, Trash2, Star, Tag, Code,
} from 'lucide-react';
import { scadApi } from '../lib/api';

// ── Helpers ───────────────────────────────────────────────────────────────────

function Stars({ value = 0, onRate, disabled }) {
  const [hover, setHover] = useState(0);
  return (
    <div style={{ display: 'flex', gap: 4 }}>
      {[1, 2, 3, 4, 5].map(s => (
        <button
          key={s}
          disabled={disabled}
          onClick={() => onRate && onRate(s)}
          onMouseEnter={() => setHover(s)}
          onMouseLeave={() => setHover(0)}
          style={{
            background: 'none',
            border: 'none',
            cursor: disabled ? 'default' : 'pointer',
            color: s <= (hover || Math.round(value || 0)) ? '#ffd60a' : 'var(--border)',
            fontSize: 20,
            padding: '0 2px',
            lineHeight: 1,
          }}
        >★</button>
      ))}
    </div>
  );
}

function TagInput({ tags, onChange }) {
  const [input, setInput] = useState('');

  const addTag = (raw) => {
    const newTags = raw.split(',').map(t => t.trim().toLowerCase()).filter(Boolean);
    const merged = [...new Set([...tags, ...newTags])];
    onChange(merged);
    setInput('');
  };

  const removeTag = (tag) => onChange(tags.filter(t => t !== tag));

  const handleKey = (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      if (input.trim()) addTag(input);
    }
    if (e.key === 'Backspace' && !input && tags.length) {
      removeTag(tags[tags.length - 1]);
    }
  };

  return (
    <div style={{
      display: 'flex', flexWrap: 'wrap', gap: 6, padding: '6px 8px',
      border: '1px solid var(--border)', borderRadius: 6, background: 'var(--bg)',
      cursor: 'text', minHeight: 38,
    }}>
      {tags.map(t => (
        <span key={t} style={{
          display: 'inline-flex', alignItems: 'center', gap: 4,
          padding: '2px 8px', borderRadius: 10,
          background: 'var(--bg3)', border: '1px solid var(--border)', fontSize: 12,
        }}>
          {t}
          <button
            onClick={() => removeTag(t)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)', padding: 0, lineHeight: 1, fontSize: 14 }}
          >×</button>
        </span>
      ))}
      <input
        value={input}
        onChange={e => setInput(e.target.value)}
        onKeyDown={handleKey}
        onBlur={() => { if (input.trim()) addTag(input); }}
        placeholder={tags.length ? '' : 'Add tags (comma or Enter)…'}
        style={{
          background: 'none', border: 'none', outline: 'none',
          color: 'var(--text)', fontSize: 13, flex: 1, minWidth: 120,
        }}
      />
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function ScadDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [detail, setDetail]           = useState(null);
  const [params, setParams]           = useState([]);
  const [paramValues, setParamValues] = useState({});
  const [loading, setLoading]         = useState(true);

  // Metadata edit state
  const [name, setName]               = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags]               = useState([]);

  // UI state
  const [rendering, setRendering]     = useState(false);
  const [thumbnailUrl, setThumbnailUrl] = useState(null);
  const [thumbnailTs, setThumbnailTs] = useState(Date.now()); // cache-buster
  const [saving, setSaving]           = useState(false);
  const [savingTags, setSavingTags]   = useState(false);
  const [exporting, setExporting]     = useState(false);
  const [toast, setToast]             = useState(null);
  const [showSource, setShowSource]   = useState(false);
  const [source, setSource]           = useState('');
  const toastTimer = useRef(null);

  const notify = (msg, type = 'success') => {
    setToast({ msg, type });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  };

  const load = async () => {
    setLoading(true);
    try {
      const [d, p] = await Promise.all([scadApi.get(id), scadApi.parameters(id)]);
      setDetail(d);
      setName(d.name || '');
      setDescription(d.description || '');
      setTags(Array.isArray(d.tags) ? d.tags : []);
      setThumbnailUrl(d.thumbnail || null);
      const list = p.parameters || [];
      setParams(list);
      const values = {};
      list.forEach(x => { values[x.name] = x.value; });
      setParamValues(values);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [id]);

  // ── Actions ───────────────────────────────────────────────────────────────

  const handleRenderPreview = async () => {
    setRendering(true);
    try {
      const res = await scadApi.renderPreview(id, paramValues);
      setThumbnailUrl(res.thumbnail);
      setThumbnailTs(Date.now());
      notify('Preview rendered');
    } catch (e) {
      notify(e.message || 'Render failed', 'error');
    } finally {
      setRendering(false);
    }
  };

  const handleSaveMeta = async () => {
    setSaving(true);
    try {
      await scadApi.update(id, { name, description });
      notify('Metadata saved');
    } catch (e) {
      notify(e.message || 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTags = async () => {
    setSavingTags(true);
    try {
      await scadApi.setTags(id, tags);
      notify('Tags saved');
    } catch (e) {
      notify(e.message || 'Save tags failed', 'error');
    } finally {
      setSavingTags(false);
    }
  };

  const handleRate = async (r) => {
    try {
      const res = await scadApi.rate(id, r);
      setDetail(prev => ({ ...prev, rating: res.rating, rating_count: res.rating_count }));
    } catch (e) {
      notify(e.message || 'Rating failed', 'error');
    }
  };

  const handleSaveToLibrary = async () => {
    setExporting(true);
    try {
      const res = await scadApi.saveToLibrary(id, paramValues);
      notify('Saved to library — STL generated');
      setTimeout(() => navigate(`/library/${res.modelId}`), 1200);
    } catch (e) {
      notify(e.message || 'Export failed', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm(`Delete "${detail?.name}"? This will also remove the file from disk.`)) return;
    try {
      await scadApi.remove(id, true);
      navigate('/scad');
    } catch (e) {
      notify(e.message || 'Delete failed', 'error');
    }
  };

  const handleToggleSource = async () => {
    if (!showSource && !source) {
      try {
        const res = await scadApi.source(id);
        setSource(res.source || '');
      } catch (e) {
        notify('Could not load source', 'error');
        return;
      }
    }
    setShowSource(v => !v);
  };

  const setParamValue = (name, value) =>
    setParamValues(prev => ({ ...prev, [name]: value }));

  // ── Render ────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div style={{ padding: 32, display: 'flex', gap: 10, alignItems: 'center' }}>
        <div className="spinner" /> Loading…
      </div>
    );
  }

  if (!detail) {
    return (
      <div style={{ padding: 32 }}>
        <button className="btn btn-ghost btn-sm" onClick={() => navigate('/scad')}>
          <ArrowLeft size={14} /> Back
        </button>
        <p style={{ marginTop: 16, color: 'var(--muted)' }}>Model not found.</p>
      </div>
    );
  }

  const thumbSrc = thumbnailUrl
    ? `${thumbnailUrl}?t=${thumbnailTs}`
    : '/logo/modelman_logo_64.png';

  return (
    <div className="fade-in" style={{ padding: 32 }}>

      {/* Toast */}
      {toast && (
        <div style={{
          position: 'fixed', top: 24, right: 24, zIndex: 9999,
          padding: '10px 18px', borderRadius: 8, fontSize: 13, fontWeight: 500,
          background: toast.type === 'error' ? 'var(--accent)' : 'var(--cyan)',
          color: '#fff', boxShadow: '0 4px 16px rgba(0,0,0,0.4)',
          animation: 'fadeIn 0.2s',
        }}>
          {toast.msg}
        </div>
      )}

      {/* Back + title */}
      <div style={{ marginBottom: 20 }}>
        <button className="btn btn-ghost btn-sm" onClick={() => navigate('/scad')} style={{ marginBottom: 12 }}>
          <ArrowLeft size={14} /> OpenSCAD Library
        </button>
        <h1 style={{ fontFamily: 'var(--font-mono)', fontSize: 20, fontWeight: 700, margin: 0 }}>
          {detail.name}
        </h1>
        <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
          {detail.filename}{detail.folder ? ` · ${detail.folder}` : ''}
        </div>
      </div>

      {/* Main grid: left preview + right panels */}
      <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: 16, alignItems: 'start' }}>

        {/* ── Left: thumbnail + rating ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>

          {/* Thumbnail */}
          <div className="card" style={{ overflow: 'hidden', padding: 0 }}>
            <div style={{ aspectRatio: '1', background: 'var(--bg3)', position: 'relative' }}>
              <img
                src={thumbSrc}
                alt={detail.name}
                style={{ width: '100%', height: '100%', objectFit: thumbnailUrl ? 'cover' : 'contain', padding: thumbnailUrl ? 0 : 24 }}
              />
              {rendering && (
                <div style={{
                  position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.55)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 13,
                }}>
                  <div className="spinner" /> Rendering…
                </div>
              )}
            </div>
            <div style={{ padding: '10px 12px', borderTop: '1px solid var(--border)' }}>
              <button
                className="btn btn-ghost btn-sm"
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={handleRenderPreview}
                disabled={rendering}
              >
                <RefreshCw size={13} className={rendering ? 'spin' : ''} />
                {rendering ? 'Rendering…' : 'Re-render Preview'}
              </button>
            </div>
          </div>

          {/* Rating */}
          <div className="card" style={{ padding: '12px 14px' }}>
            <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 8, fontFamily: 'var(--font-mono)' }}>RATING</div>
            <Stars value={detail.rating} onRate={handleRate} />
            <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 6 }}>
              {detail.rating_count > 0
                ? `${Number(detail.rating).toFixed(1)} / 5 · ${detail.rating_count} vote${detail.rating_count !== 1 ? 's' : ''}`
                : 'Not yet rated'}
            </div>
          </div>

          {/* Source toggle */}
          <button
            className="btn btn-ghost btn-sm"
            onClick={handleToggleSource}
            style={{ justifyContent: 'center' }}
          >
            <Code size={13} /> {showSource ? 'Hide Source' : 'View Source'}
          </button>

        </div>

        {/* ── Right: panels ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>

          {/* Parameters card */}
          <div className="card" style={{ padding: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 600 }}>PARAMETERS</div>
              <button
                className="btn btn-primary btn-sm"
                onClick={handleRenderPreview}
                disabled={rendering}
              >
                <RefreshCw size={12} className={rendering ? 'spin' : ''} />
                {rendering ? 'Rendering…' : 'Re-render with these params'}
              </button>
            </div>

            {params.length === 0 ? (
              <p style={{ color: 'var(--muted)', fontSize: 13, margin: 0 }}>
                No simple parameters detected in this file.
              </p>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '8px 16px' }}>
                {params.map(p => (
                  <div key={p.name}>
                    <label style={{ display: 'block', fontSize: 11, color: 'var(--muted)', marginBottom: 3 }}>
                      {p.name}
                      <span style={{ marginLeft: 4, opacity: 0.5, fontStyle: 'italic' }}>({p.type})</span>
                    </label>
                    {p.type === 'boolean' ? (
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={!!paramValues[p.name]}
                          onChange={e => setParamValue(p.name, e.target.checked)}
                        />
                        {String(!!paramValues[p.name])}
                      </label>
                    ) : (
                      <input
                        type={p.type === 'number' ? 'number' : 'text'}
                        value={paramValues[p.name] ?? ''}
                        onChange={e => setParamValue(
                          p.name,
                          p.type === 'number' ? Number(e.target.value) : e.target.value
                        )}
                        style={{ width: '100%' }}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Metadata card */}
          <div className="card" style={{ padding: 16 }}>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 600, marginBottom: 12 }}>METADATA</div>

            <div style={{ marginBottom: 10 }}>
              <label style={{ display: 'block', fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>Name</label>
              <input
                value={name}
                onChange={e => setName(e.target.value)}
                style={{ width: '100%' }}
              />
            </div>

            <div style={{ marginBottom: 14 }}>
              <label style={{ display: 'block', fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>Description</label>
              <textarea
                value={description}
                onChange={e => setDescription(e.target.value)}
                rows={3}
                style={{ width: '100%', resize: 'vertical' }}
                placeholder="What does this model do?"
              />
            </div>

            <button
              className="btn btn-primary btn-sm"
              onClick={handleSaveMeta}
              disabled={saving}
              style={{ marginBottom: 0 }}
            >
              <Save size={12} /> {saving ? 'Saving…' : 'Save Metadata'}
            </button>
          </div>

          {/* Tags card */}
          <div className="card" style={{ padding: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <Tag size={13} style={{ color: 'var(--muted)' }} />
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 600 }}>TAGS</span>
            </div>

            <TagInput tags={tags} onChange={setTags} />

            <button
              className="btn btn-ghost btn-sm"
              onClick={handleSaveTags}
              disabled={savingTags}
              style={{ marginTop: 10 }}
            >
              <Save size={12} /> {savingTags ? 'Saving…' : 'Save Tags'}
            </button>
          </div>

          {/* Action bar */}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', paddingTop: 4 }}>
            <button
              className="btn btn-primary"
              onClick={handleSaveToLibrary}
              disabled={exporting}
              style={{ flex: 1, justifyContent: 'center' }}
            >
              <ArrowRight size={14} />
              {exporting ? 'Generating STL…' : 'Save to Library — Generate STL'}
            </button>
            <button
              className="btn btn-ghost"
              onClick={handleDelete}
              style={{ color: 'var(--accent)' }}
            >
              <Trash2 size={14} />
            </button>
          </div>

        </div>
      </div>

      {/* Source viewer */}
      {showSource && (
        <div className="card" style={{ marginTop: 16, padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 600 }}>SOURCE — {detail.filename}</span>
            <button className="btn btn-ghost btn-sm" onClick={() => setShowSource(false)}>×</button>
          </div>
          <pre style={{
            margin: 0, padding: '14px 16px', fontFamily: 'var(--font-mono)', fontSize: 12,
            overflowX: 'auto', lineHeight: 1.6, background: 'var(--bg)', maxHeight: 500,
            overflowY: 'auto',
          }}>
            <code>{source}</code>
          </pre>
        </div>
      )}

    </div>
  );
}
