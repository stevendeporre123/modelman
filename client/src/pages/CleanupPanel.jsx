import { useState, useEffect } from 'react';
import { Trash2, RefreshCw, Play, AlertTriangle, CheckCircle, FolderSync, FileX, Copy, Edit3 } from 'lucide-react';
import { cleanupApi } from '../lib/api';

const ACTION_ICONS = {
  'delete-junk': FileX,
  'delete-empty-dir': FolderSync,
  rename: Edit3,
  'move-to-library': FolderSync,
  duplicate: Copy,
};

const ACTION_COLORS = {
  'delete-junk': 'var(--accent)',
  'delete-empty-dir': '#ff6b35',
  rename: 'var(--cyan)',
  'move-to-library': '#00c853',
  duplicate: '#ffd60a',
};

function ActionRow({ item }) {
  const Icon = ACTION_ICONS[item.action] || Trash2;
  const color = ACTION_COLORS[item.action] || 'var(--muted)';
  return (
    <div style={{
      display: 'flex', alignItems: 'flex-start', gap: 10, padding: '8px 12px',
      borderBottom: '1px solid var(--border)', fontSize: 12
    }}>
      <Icon size={13} color={color} style={{ marginTop: 2, flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <span style={{ color, fontFamily: 'var(--font-mono)', fontWeight: 700, marginRight: 6 }}>
          {item.action}
        </span>
        <span style={{ color: 'var(--muted)', wordBreak: 'break-all' }}>
          {item.path || item.from}
          {item.to && <span style={{ color: 'var(--cyan)' }}> → {item.to}</span>}
        </span>
      </div>
    </div>
  );
}

export default function CleanupPanel() {
  const [preview, setPreview] = useState(null);
  const [log, setLog] = useState([]);
  const [running, setRunning] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [lastRunResult, setLastRunResult] = useState(null);
  const [activeTab, setActiveTab] = useState('preview');

  useEffect(() => {
    cleanupApi.log().then(setLog).catch(console.error);
  }, []);

  const handlePreview = async () => {
    setPreviewing(true);
    try {
      const r = await cleanupApi.preview([]);
      setPreview(r);
      setActiveTab('preview');
    } catch (e) { alert(e.message); }
    finally { setPreviewing(false); }
  };

  const handleRun = async () => {
    if (!preview) return;
    const total = countActions(preview);
    if (!window.confirm(`This will perform ${total} action(s) on your files. Continue?`)) return;

    setRunning(true);
    try {
      const r = await cleanupApi.run([]);
      setLastRunResult(r);
      setPreview(null);
      const newLog = await cleanupApi.log();
      setLog(newLog);
      setActiveTab('log');
    } catch (e) { alert(e.message); }
    finally { setRunning(false); }
  };

  const countActions = (report) => {
    if (!report?.actions) return 0;
    return report.actions.reduce((sum, r) =>
      sum + r.junk.length + r.renames.length + r.moves.length + r.dupes.length, 0);
  };

  const allPreviewItems = preview?.actions?.flatMap(r => [
    ...r.junk,
    ...r.renames,
    ...r.moves,
    ...r.dupes
  ]) || [];

  const previewCount = allPreviewItems.length;

  return (
    <div className="fade-in" style={{ padding: 32, maxWidth: 900 }}>
      <div style={{ marginBottom: 28 }}>
        <h1 style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 10 }}>
          <Trash2 size={20} color="var(--accent)" /> Cleanup Manager
        </h1>
        <p style={{ color: 'var(--muted)', marginTop: 4, fontSize: 13 }}>
          Deduplicate, rename, organize, and clean junk from your Samba shares
        </p>
      </div>

      {/* Legend */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, marginBottom: 24 }}>
        {Object.entries(ACTION_COLORS).map(([action, color]) => {
          const Icon = ACTION_ICONS[action];
          return (
            <div key={action} className="card" style={{ padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Icon size={14} color={color} />
              <span style={{ fontSize: 12, fontFamily: 'var(--font-mono)', color }}>{action}</span>
            </div>
          );
        })}
      </div>

      {/* Controls */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 24 }}>
        <button className="btn btn-ghost" onClick={handlePreview} disabled={previewing || running}>
          <RefreshCw size={14} className={previewing ? 'spin' : ''} />
          {previewing ? 'Scanning...' : 'Scan & Preview'}
        </button>
        {preview && previewCount > 0 && (
          <button className="btn btn-primary" onClick={handleRun} disabled={running}>
            <Play size={14} />
            {running ? 'Running...' : `Apply ${previewCount} Actions`}
          </button>
        )}
        {preview && previewCount === 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#00c853', fontSize: 13 }}>
            <CheckCircle size={14} /> Library is clean!
          </div>
        )}
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 4, marginBottom: 16, borderBottom: '1px solid var(--border)', paddingBottom: 0 }}>
        {['preview', 'log'].map(tab => (
          <button key={tab} onClick={() => setActiveTab(tab)}
            style={{
              padding: '8px 16px', fontFamily: 'var(--font-mono)', fontSize: 12,
              textTransform: 'uppercase', letterSpacing: '0.06em',
              borderBottom: `2px solid ${activeTab === tab ? 'var(--accent)' : 'transparent'}`,
              color: activeTab === tab ? 'var(--text)' : 'var(--muted)',
              background: 'none', cursor: 'pointer', transition: 'all 0.15s',
              marginBottom: -1
            }}>
            {tab}
            {tab === 'preview' && previewCount > 0 && (
              <span style={{ marginLeft: 6, background: 'var(--accent)', color: '#fff', borderRadius: 4, padding: '1px 5px', fontSize: 10 }}>
                {previewCount}
              </span>
            )}
            {tab === 'log' && log.length > 0 && (
              <span style={{ marginLeft: 6, color: 'var(--muted)', fontSize: 10 }}>
                ({log.length})
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Preview tab */}
      {activeTab === 'preview' && (
        <div className="card" style={{ overflow: 'hidden' }}>
          {!preview && (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>
              <Trash2 size={32} style={{ marginBottom: 12, opacity: 0.3 }} />
              <p>Click "Scan & Preview" to see what cleanup actions would be taken.</p>
            </div>
          )}
          {preview && previewCount === 0 && (
            <div style={{ padding: 40, textAlign: 'center', color: '#00c853' }}>
              <CheckCircle size={32} style={{ marginBottom: 12 }} />
              <p>Your library looks clean! No actions needed.</p>
            </div>
          )}
          {preview && previewCount > 0 && allPreviewItems.map((item, i) => (
            <ActionRow key={i} item={item} />
          ))}
        </div>
      )}

      {/* Log tab */}
      {activeTab === 'log' && (
        <div className="card" style={{ overflow: 'hidden' }}>
          {log.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>No cleanup history yet.</div>
          ) : log.map((entry, i) => (
            <div key={i} style={{
              display: 'flex', alignItems: 'flex-start', gap: 12, padding: '8px 14px',
              borderBottom: '1px solid var(--border)', fontSize: 12
            }}>
              <span style={{ color: ACTION_COLORS[entry.action] || 'var(--muted)', fontFamily: 'var(--font-mono)', fontWeight: 700, flexShrink: 0, minWidth: 120 }}>{entry.action}</span>
              <span style={{ flex: 1, color: 'var(--muted)', wordBreak: 'break-all' }}>{entry.source}</span>
              <span style={{ color: 'var(--muted)', flexShrink: 0, fontSize: 11 }}>{new Date(entry.created_at).toLocaleString()}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
