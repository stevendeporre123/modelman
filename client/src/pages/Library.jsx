import { useState, useEffect, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Grid, List, Filter, ChevronDown, FolderOpen, Star } from 'lucide-react';
import { modelsApi, tagsApi } from '../lib/api';
import ModelCard from '../components/ModelCard';

export default function Library() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [models, setModels] = useState([]);
  const [total, setTotal] = useState(0);
  const [folders, setFolders] = useState([]);
  const [tags, setTags] = useState([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState('grid');
  const [page, setPage] = useState(1);

  const folder = searchParams.get('folder') || '';
  const tag = searchParams.get('tag') || '';
  const filetype = searchParams.get('filetype') || '';
  const sortBy = searchParams.get('sortBy') || 'name';
  const sortDir = searchParams.get('sortDir') || 'ASC';
  const LIMIT = 24;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page, limit: LIMIT, sortBy, sortDir };
      if (folder) params.folder = folder;
      if (tag) params.tag = tag;
      if (filetype) params.filetype = filetype;
      const data = await modelsApi.list(params);
      setModels(data.models);
      setTotal(data.total);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, [folder, tag, filetype, sortBy, sortDir, page]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    modelsApi.folders().then(setFolders).catch(console.error);
    tagsApi.list().then(setTags).catch(console.error);
  }, []);

  const setFilter = (key, val) => {
    setPage(1);
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (val) next.set(key, val); else next.delete(key);
      return next;
    });
  };

  const totalPages = Math.ceil(total / LIMIT);

  return (
    <div className="fade-in" style={{ padding: 32 }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 700 }}>Library</h1>
          <p style={{ color: 'var(--muted)', fontSize: 13, marginTop: 3 }}>
            {total} model{total !== 1 ? 's' : ''}
            {folder && ` in ${folder}`}
            {tag && ` tagged "${tag}"`}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className={`btn btn-ghost btn-sm ${view==='grid'?'btn-primary':''}`} onClick={() => setView('grid')}><Grid size={14}/></button>
          <button className={`btn btn-ghost btn-sm ${view==='list'?'btn-primary':''}`} onClick={() => setView('list')}><List size={14}/></button>
        </div>
      </div>

      {/* Filters */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 20, flexWrap: 'wrap', alignItems: 'center' }}>
        {/* Folder filter */}
        <select value={folder} onChange={e => setFilter('folder', e.target.value)} style={{ minWidth: 140 }}>
          <option value="">All Folders</option>
          {folders.map(f => <option key={f.folder} value={f.folder}>{f.folder} ({f.count})</option>)}
        </select>

        {/* Filetype */}
        <select value={filetype} onChange={e => setFilter('filetype', e.target.value)}>
          <option value="">All Types</option>
          <option value="stl">.STL</option>
          <option value="3mf">.3MF</option>
        </select>

        {/* Sort */}
        <select value={`${sortBy}:${sortDir}`} onChange={e => {
          const [sb, sd] = e.target.value.split(':');
          setFilter('sortBy', sb); setFilter('sortDir', sd);
        }}>
          <option value="name:ASC">Name A–Z</option>
          <option value="name:DESC">Name Z–A</option>
          <option value="rating:DESC">Top Rated</option>
          <option value="print_count:DESC">Most Printed</option>
          <option value="created_at:DESC">Newest</option>
          <option value="filesize:DESC">Largest</option>
        </select>

        {/* Active tag filter */}
        {tag && (
          <button className="tag active" onClick={() => setFilter('tag', '')}>
            #{tag} ×
          </button>
        )}
      </div>

      {/* Tag cloud (top tags) */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 20 }}>
        {tags.slice(0, 15).map(t => (
          <button key={t.name} className={`tag ${tag === t.name ? 'active' : ''}`}
            onClick={() => setFilter('tag', tag === t.name ? '' : t.name)}>
            #{t.name}
            <span style={{ opacity: 0.6, fontSize: 10 }}>{t.count}</span>
          </button>
        ))}
      </div>

      {/* Grid */}
      {loading ? (
        <div style={{ padding: 60, display: 'flex', justifyContent: 'center', gap: 12 }}>
          <div className="spinner" /> Loading...
        </div>
      ) : models.length === 0 ? (
        <div style={{ padding: 60, textAlign: 'center', color: 'var(--muted)' }}>
          <FolderOpen size={40} style={{ marginBottom: 12, opacity: 0.4 }} />
          <p>No models found. Upload some .stl or .3mf files!</p>
        </div>
      ) : view === 'grid' ? (
        <div className="grid-3">
          {models.map(m => <ModelCard key={m.id} model={m} onTagClick={t => setFilter('tag', t)} />)}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {models.map(m => <ModelListRow key={m.id} model={m} />)}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginTop: 32 }}>
          <button className="btn btn-ghost btn-sm" disabled={page === 1} onClick={() => setPage(p => p - 1)}>← Prev</button>
          <span style={{ padding: '6px 12px', fontFamily: 'var(--font-mono)', fontSize: 13 }}>
            {page} / {totalPages}
          </span>
          <button className="btn btn-ghost btn-sm" disabled={page === totalPages} onClick={() => setPage(p => p + 1)}>Next →</button>
        </div>
      )}
    </div>
  );
}

function ModelListRow({ model }) {
  return (
    <Link to={`/library/${model.id}`} style={{ textDecoration: 'none' }}>
      <div className="card" style={{
        display: 'flex', alignItems: 'center', gap: 14, padding: '10px 14px',
        marginBottom: 4, cursor: 'pointer'
      }}>
        <div style={{
          width: 40, height: 40, borderRadius: 6, overflow: 'hidden',
          background: 'var(--bg3)', flexShrink: 0
        }}>
          {model.thumbnail
            ? <img src={model.thumbnail} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            : <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}>
                {model.filetype.toUpperCase()}
              </div>}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{model.name}</div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>{model.folder || '/'}</div>
        </div>
        <span className={`badge badge-${model.filetype}`}>.{model.filetype}</span>
        {model.rating > 0 && <span style={{ fontSize: 12, color: '#ffd60a', fontFamily: 'var(--font-mono)' }}>★ {Number(model.rating).toFixed(1)}</span>}
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', maxWidth: 200 }}>
          {(model.tags || []).slice(0, 3).map(t => (
            <span key={t} className="tag" style={{ fontSize: 10 }}>#{t}</span>
          ))}
        </div>
        <span style={{ fontSize: 12, color: 'var(--muted)', fontFamily: 'var(--font-mono)', flexShrink: 0 }}>
          {(model.filesize / 1024 / 1024).toFixed(1)}MB
        </span>
      </div>
    </Link>
  );
}
