import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { searchApi } from '../lib/api';
import ModelCard from '../components/ModelCard';

export default function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [results, setResults] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState(searchParams.get('q') || '');

  const query = searchParams.get('q') || '';

  const doSearch = useCallback(async (q) => {
    if (!q.trim()) { setResults([]); setTotal(0); return; }
    setLoading(true);
    try {
      const data = await searchApi.query(q);
      setResults(data.models);
      setTotal(data.total);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { if (query) doSearch(query); }, [query]);

  const handleSubmit = (e) => {
    e?.preventDefault();
    setSearchParams(input.trim() ? { q: input.trim() } : {});
  };

  return (
    <div className="fade-in" style={{ padding: 32 }}>
      <div style={{ marginBottom: 28 }}>
        <h1 style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 700 }}>Search</h1>
        <p style={{ color: 'var(--muted)', marginTop: 4, fontSize: 13 }}>Full-text search across model names, descriptions, tags, and designers</p>
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'flex', gap: 10, marginBottom: 28, maxWidth: 600 }}>
        <div style={{ flex: 1, position: 'relative' }}>
          <Search size={15} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }} />
          <input value={input} onChange={e => setInput(e.target.value)}
            placeholder="Search models, tags, designers..."
            style={{ width: '100%', paddingLeft: 36, height: 42, fontSize: 15 }} />
        </div>
        <button type="submit" className="btn btn-primary" style={{ height: 42, padding: '0 20px' }}>
          Search
        </button>
      </form>

      {query && !loading && (
        <p style={{ color: 'var(--muted)', fontSize: 13, marginBottom: 16 }}>
          {total} result{total !== 1 ? 's' : ''} for <strong style={{ color: 'var(--text)' }}>"{query}"</strong>
        </p>
      )}

      {loading && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, color: 'var(--muted)' }}>
          <div className="spinner" /> Searching...
        </div>
      )}

      {!loading && results.length > 0 && (
        <div className="grid-3">
          {results.map(m => <ModelCard key={m.id} model={m} />)}
        </div>
      )}

      {!loading && query && results.length === 0 && (
        <div style={{ padding: 60, textAlign: 'center', color: 'var(--muted)' }}>
          <Search size={40} style={{ marginBottom: 12, opacity: 0.3 }} />
          <p>No models found for "{query}"</p>
          <p style={{ fontSize: 12, marginTop: 6 }}>Try different keywords or check your tags</p>
        </div>
      )}

      {!query && (
        <div style={{ padding: 60, textAlign: 'center', color: 'var(--muted)' }}>
          <Search size={40} style={{ marginBottom: 12, opacity: 0.3 }} />
          <p>Enter a search term to find models</p>
        </div>
      )}
    </div>
  );
}
