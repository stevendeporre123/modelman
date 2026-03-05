import { useEffect, useState } from 'react';
import { logsApi } from '../lib/api';

const LEVELS = ['', 'info', 'warn', 'error'];

export default function LogsPage() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [limit, setLimit] = useState(300);
  const [level, setLevel] = useState('');
  const [action, setAction] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await logsApi.list({ limit, level, action });
      setRows(Array.isArray(data) ? data : []);
    } catch (e) {
      console.error(e);
      setRows([]);
      setError(e.message || 'Failed to load logs');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  return (
    <div className="fade-in" style={{ padding: 32 }}>
      <div style={{ marginBottom: 16 }}>
        <h1 style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 700 }}>Action Logs</h1>
        <p className="muted" style={{ marginTop: 4 }}>Full-path activity log for uploads, moves, indexing, downloads and deletes.</p>
      </div>

      <div className="card" style={{ padding: 12, marginBottom: 12, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input value={action} onChange={e => setAction(e.target.value)} placeholder="action filter (e.g. model.upload.file)" style={{ minWidth: 280 }} />
        <select value={level} onChange={e => setLevel(e.target.value)}>
          {LEVELS.map(l => <option key={l} value={l}>{l || 'all levels'}</option>)}
        </select>
        <select value={limit} onChange={e => setLimit(parseInt(e.target.value, 10))}>
          <option value={100}>100</option>
          <option value={300}>300</option>
          <option value={500}>500</option>
          <option value={1000}>1000</option>
        </select>
        <button className="btn btn-ghost btn-sm" onClick={load}>Refresh</button>
      </div>

      {loading ? (
        <div style={{ padding: 30, display: 'flex', alignItems: 'center', gap: 10 }}><div className="spinner" /> Loading logs...</div>
      ) : error ? (
        <div className="card" style={{ padding: 20, color: 'var(--accent)' }}>
          {error}
        </div>
      ) : rows.length === 0 ? (
        <div className="card" style={{ padding: 20 }}>No log entries found.</div>
      ) : (
        <div className="card" style={{ overflow: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ background: 'var(--bg3)' }}>
                <Th>Time</Th>
                <Th>Level</Th>
                <Th>Action</Th>
                <Th>Message</Th>
                <Th>Source Path</Th>
                <Th>Destination Path</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id} style={{ borderTop: '1px solid var(--border)' }}>
                  <Td mono>{r.created_at}</Td>
                  <Td><span className="badge" style={{ background: 'var(--bg3)', border: '1px solid var(--border)' }}>{r.level}</span></Td>
                  <Td mono>{r.action}</Td>
                  <Td>{r.message || ''}</Td>
                  <Td mono>{r.source_path || ''}</Td>
                  <Td mono>{r.destination_path || ''}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Th({ children }) {
  return <th style={{ textAlign: 'left', padding: '8px 10px', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{children}</th>;
}

function Td({ children, mono }) {
  return <td style={{ padding: '8px 10px', verticalAlign: 'top', fontFamily: mono ? 'var(--font-mono)' : 'var(--font-body)', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{children}</td>;
}
