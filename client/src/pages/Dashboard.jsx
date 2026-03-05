import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Box, Tag, Star, Printer, Clock, Hash, Inbox, Upload, FolderOpen, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { bambuApi, modelsApi, statsApi } from '../lib/api';

function StatCard({ icon: Icon, label, value, color = 'var(--accent)' }) {
  return (
    <div className="card" style={{ padding: '20px 24px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{
          width: 40, height: 40, borderRadius: 8,
          background: `${color}20`, display: 'flex', alignItems: 'center', justifyContent: 'center'
        }}>
          <Icon size={18} color={color} />
        </div>
        <div>
          <div style={{ fontSize: 24, fontWeight: 700, fontFamily: 'var(--font-mono)', lineHeight: 1 }}>
            {value}
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>{label}</div>
        </div>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const filesInputRef = useRef(null);
  const folderInputRef = useRef(null);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [processingIncoming, setProcessingIncoming] = useState(false);
  const [processingPreviews, setProcessingPreviews] = useState(false);
  const [incoming, setIncoming] = useState(null);
  const [incomingLoading, setIncomingLoading] = useState(true);
  const [incomingUploading, setIncomingUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [incomingMessage, setIncomingMessage] = useState('');
  const [printerStatus, setPrinterStatus] = useState(null);
  const [printerDiagnostics, setPrinterDiagnostics] = useState(null);
  const [diagRunning, setDiagRunning] = useState(false);

  useEffect(() => {
    Promise.all([statsApi.get(), modelsApi.incomingList(), bambuApi.status().catch(() => null)])
      .then(([s, i, p]) => { setStats(s); setIncoming(i); setPrinterStatus(p); })
      .catch(console.error)
      .finally(() => { setLoading(false); setIncomingLoading(false); });
  }, []);

  useEffect(() => {
    let timer = null;
    const tick = async () => {
      try {
        const s = await bambuApi.status();
        setPrinterStatus(s);
      } catch {
        // ignore poll failures on dashboard
      }
    };
    timer = setInterval(tick, 10000);
    return () => { if (timer) clearInterval(timer); };
  }, []);

  const refreshIncoming = async () => {
    setIncomingLoading(true);
    try {
      setIncoming(await modelsApi.incomingList());
    } catch (e) {
      console.error(e);
    } finally {
      setIncomingLoading(false);
    }
  };

  const uploadToIncoming = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setIncomingUploading(true);
    setIncomingMessage('');
    try {
      const relativePaths = files.map(f => f.webkitRelativePath || f.name);
      const res = await modelsApi.uploadIncoming(files, relativePaths);
      setIncomingMessage(`${res.moved} file(s) toegevoegd aan INCOMING`);
      const [s, i] = await Promise.all([statsApi.get(), modelsApi.incomingList()]);
      setStats(s);
      setIncoming(i);
    } catch (e) {
      console.error(e);
      setIncomingMessage(e.message || 'Upload naar INCOMING mislukt');
    } finally {
      setIncomingUploading(false);
    }
  };

  const processIncomingNow = async () => {
    setProcessingIncoming(true);
    try {
      await modelsApi.processIncoming();
      const [fresh, i] = await Promise.all([statsApi.get(), modelsApi.incomingList()]);
      setStats(fresh);
      setIncoming(i);
    } catch (e) {
      console.error(e);
      alert(e.message || 'Failed processing incoming folder');
    } finally {
      setProcessingIncoming(false);
    }
  };

  const processAllPreviews = async () => {
    setProcessingPreviews(true);
    try {
      await modelsApi.processPreviewsAll();
      const fresh = await statsApi.get();
      setStats(fresh);
    } catch (e) {
      console.error(e);
      alert(e.message || 'Failed processing previews');
    } finally {
      setProcessingPreviews(false);
    }
  };

  const runPrinterDiagnostics = async () => {
    setDiagRunning(true);
    try {
      const diag = await bambuApi.diagnostics();
      setPrinterDiagnostics(diag);
      if (diag.status) setPrinterStatus({ ...printerStatus, ...diag.status, configured: diag.configured });
    } catch (e) {
      setPrinterDiagnostics({ error: e.message || 'Diagnostics failed' });
    } finally {
      setDiagRunning(false);
    }
  };

  if (loading) return (
    <div style={{ padding: 40, display: 'flex', alignItems: 'center', gap: 12 }}>
      <div className="spinner" /> Loading dashboard...
    </div>
  );

  if (!stats) return <div style={{ padding: 40 }}>Failed to load stats.</div>;

  return (
    <div className="fade-in" style={{ padding: 32 }}>
      <div style={{ marginBottom: 28 }}>
        <h1 style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 700 }}>Dashboard</h1>
        <p style={{ color: 'var(--muted)', marginTop: 4 }}>Overview of your 3D model library</p>
      </div>

      {/* Stats grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 14, marginBottom: 32 }}>
        <StatCard icon={Box} label="Total Models" value={stats.totalModels} color="var(--accent)" />
        <StatCard icon={Box} label="STL Files" value={stats.totalStl} color="#ff6b35" />
        <StatCard icon={Box} label="3MF Files" value={stats.totalThreeMf} color="var(--cyan)" />
        <StatCard icon={Tag} label="Tags" value={stats.totalTags} color="#7b61ff" />
        <StatCard icon={Printer} label="Total Prints" value={stats.totalPrints} color="#00d4aa" />
      </div>

      <div className="card" style={{ padding: 20, marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Printer size={14} color="var(--accent2)" />
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
              Printer Diagnostics
            </span>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={runPrinterDiagnostics} disabled={diagRunning}>
            <RefreshCw size={13} className={diagRunning ? 'spin' : ''} /> {diagRunning ? 'Running...' : 'Run Diagnostics'}
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
          <span className={`badge ${printerStatus?.configured ? 'badge-3mf' : 'badge-stl'}`}>
            {printerStatus?.configured ? 'Configured' : 'Not configured'}
          </span>
          {printerStatus?.configured && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: printerStatus?.connected ? 'var(--cyan)' : 'var(--accent)' }}>
              {printerStatus?.connected ? <Wifi size={12} /> : <WifiOff size={12} />}
              {printerStatus?.connected ? 'Connected (MQTT)' : 'Disconnected'}
            </span>
          )}
          {printerStatus?.state && (
            <span className="muted" style={{ fontSize: 12, fontFamily: 'var(--font-mono)' }}>
              State: {printerStatus.state}
            </span>
          )}
        </div>

        {printerStatus?.lastError && (
          <div style={{ fontSize: 12, color: 'var(--accent)', marginBottom: 8 }}>
            Last error: {printerStatus.lastError}
          </div>
        )}

        {printerDiagnostics?.error && (
          <div style={{ fontSize: 12, color: 'var(--accent)' }}>
            Diagnostics failed: {printerDiagnostics.error}
          </div>
        )}
        {printerDiagnostics?.diagnostics && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10, marginTop: 4 }}>
            <div className="card" style={{ padding: '10px 12px' }}>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>FTP (port {printerDiagnostics?.config?.ftpPort || 990})</div>
              <div style={{ fontSize: 13, color: printerDiagnostics.diagnostics.details?.ftp?.success ? 'var(--cyan)' : 'var(--accent)' }}>
                {printerDiagnostics.diagnostics.details?.ftp?.success ? 'OK' : 'FAILED'}
              </div>
              <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>{printerDiagnostics.diagnostics.details?.ftp?.message || '-'}</div>
            </div>
            <div className="card" style={{ padding: '10px 12px' }}>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>MQTT (port 8883)</div>
              <div style={{ fontSize: 13, color: printerDiagnostics.diagnostics.details?.mqtt?.success ? 'var(--cyan)' : 'var(--accent)' }}>
                {printerDiagnostics.diagnostics.details?.mqtt?.success ? 'OK' : 'FAILED'}
              </div>
              <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>{printerDiagnostics.diagnostics.details?.mqtt?.message || '-'}</div>
            </div>
            <div className="card" style={{ padding: '10px 12px' }}>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>Target</div>
              <div style={{ fontSize: 12, fontFamily: 'var(--font-mono)' }}>{printerDiagnostics?.config?.host || '-'}</div>
              <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>Serial: {printerDiagnostics?.config?.serial || '-'}</div>
            </div>
          </div>
        )}
      </div>

      <div className="card" style={{ padding: 20, marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          <Inbox size={14} color="var(--cyan)" />
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            Incoming Watch
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <span className={`badge ${stats.watcher?.incoming?.watching ? 'badge-3mf' : 'badge-stl'}`}>
            {stats.watcher?.incoming?.watching ? 'Watching' : 'Stopped'}
          </span>
          <span className="muted" style={{ fontSize: 12 }}>
            Processed: {stats.watcher?.incoming?.copiedCount ?? 0}
          </span>
          {stats.statusCounts?.new !== undefined && (
            <Link to="/library?status=new" className="muted" style={{ fontSize: 12 }}>
              New models: {stats.statusCounts.new}
            </Link>
          )}
        </div>
        <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>
          Path: {stats.watcher?.incoming?.path || 'N/A'}
        </div>
        <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>
          Full path: {stats.watcher?.incoming?.fullPath || 'N/A'}
        </div>
        {stats.watcher?.incoming?.lastCopiedAt && (
          <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>
            Last copy: {new Date(stats.watcher.incoming.lastCopiedAt).toLocaleString()}
          </div>
        )}
        {stats.watcher?.incoming?.lastError && (
          <div style={{ fontSize: 12, color: 'var(--accent)' }}>
            Last error: {stats.watcher.incoming.lastError}
          </div>
        )}
        <div style={{ marginTop: 10 }}>
          <button className="btn btn-ghost btn-sm" onClick={processIncomingNow} disabled={processingIncoming}>
            {processingIncoming ? 'Processing...' : 'Process INCOMING now'}
          </button>
          <button className="btn btn-ghost btn-sm" onClick={processAllPreviews} disabled={processingPreviews} style={{ marginLeft: 8 }}>
            {processingPreviews ? 'Generating...' : 'Process Previews (All Models)'}
          </button>
        </div>
      </div>

      <div className="card" style={{ padding: 20, marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Upload size={14} color="var(--accent2)" />
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
              INCOMING Upload Zone
            </span>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={refreshIncoming} disabled={incomingLoading || incomingUploading}>
            <RefreshCw size={13} className={incomingLoading ? 'spin' : ''} /> Refresh
          </button>
        </div>

        <div
          onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
          onDragEnter={(e) => { e.preventDefault(); setDragActive(true); }}
          onDragLeave={(e) => {
            e.preventDefault();
            if (!e.currentTarget.contains(e.relatedTarget)) setDragActive(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            uploadToIncoming(e.dataTransfer.files);
          }}
          style={{
            border: `1px dashed ${dragActive ? 'var(--accent)' : 'var(--border)'}`,
            background: dragActive ? 'rgba(230,57,70,0.08)' : 'var(--bg3)',
            borderRadius: 10,
            minHeight: 120,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            alignItems: 'center',
            gap: 8,
            padding: 16,
            marginBottom: 10,
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 600 }}>
            Sleep bestanden of mappen hierheen
          </div>
          <div className="muted" style={{ fontSize: 12 }}>
            Alles wordt naar de INCOMING-map geüpload en blijft pending tot je “Process INCOMING now” doet.
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button className="btn btn-ghost btn-sm" onClick={() => filesInputRef.current?.click()} disabled={incomingUploading}>
              <Upload size={12} /> Kies files
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => folderInputRef.current?.click()} disabled={incomingUploading}>
              <FolderOpen size={12} /> Kies map
            </button>
          </div>
          <input
            ref={filesInputRef}
            type="file"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => { uploadToIncoming(e.target.files); e.target.value = ''; }}
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            directory=""
            webkitdirectory=""
            style={{ display: 'none' }}
            onChange={(e) => { uploadToIncoming(e.target.files); e.target.value = ''; }}
          />
          {incomingUploading && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
              <div className="spinner" /> Uploading to INCOMING...
            </div>
          )}
        </div>

        {incomingMessage && (
          <div style={{ fontSize: 12, color: incomingMessage.toLowerCase().includes('mislukt') ? 'var(--accent)' : 'var(--cyan)', marginBottom: 10 }}>
            {incomingMessage}
          </div>
        )}

        <div style={{ fontSize: 12, marginBottom: 6 }}>
          Pending in INCOMING: <strong>{incoming?.total ?? 0}</strong> item(s), <strong>{incoming?.printableTotal ?? 0}</strong> printable files
        </div>
        <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
          {incoming?.fullPath || stats.watcher?.incoming?.fullPath || 'N/A'}
        </div>

        <div style={{ maxHeight: 180, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
          {(incoming?.items || []).length === 0 ? (
            <div className="muted" style={{ fontSize: 12, padding: 10 }}>
              {incomingLoading ? 'Loading incoming items...' : 'Geen pending items in INCOMING.'}
            </div>
          ) : (
            (incoming.items || []).map((item) => (
              <div key={`${item.type}-${item.name}`} style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.path}>
                  <span className={`badge ${item.type === 'zip' ? 'badge-stl' : 'badge-3mf'}`} style={{ marginRight: 6 }}>
                    {item.type}
                  </span>
                  {item.name}
                </div>
                <div className="muted" style={{ fontSize: 12, flexShrink: 0 }}>{item.fileCount || 0} printable</div>
              </div>
            ))
          )}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16 }}>
        {/* Top rated */}
        <div className="card" style={{ padding: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
            <Star size={14} color="var(--accent)" />
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Top Rated</span>
          </div>
          {stats.topRated.length === 0 && <p className="muted" style={{ fontSize: 13 }}>No ratings yet</p>}
          {stats.topRated.map(m => (
            <Link to={`/library/${m.id}`} key={m.id} style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              padding: '7px 0', borderBottom: '1px solid var(--border)', gap: 8
            }}>
              <span style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.name}</span>
              <span style={{ fontSize: 12, color: '#ffd60a', fontFamily: 'var(--font-mono)', flexShrink: 0 }}>
                ★ {Number(m.rating).toFixed(1)}
              </span>
            </Link>
          ))}
        </div>

        {/* Recently added */}
        <div className="card" style={{ padding: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
            <Clock size={14} color="var(--cyan)" />
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Recently Added</span>
          </div>
          {stats.recentlyAdded.map(m => (
            <Link to={`/library/${m.id}`} key={m.id} style={{
              display: 'flex', justifyContent: 'space-between',
              padding: '7px 0', borderBottom: '1px solid var(--border)', gap: 8
            }}>
              <span style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.name}</span>
              <span style={{ fontSize: 11, color: 'var(--muted)', flexShrink: 0 }}>
                {new Date(m.created_at).toLocaleDateString()}
              </span>
            </Link>
          ))}
        </div>

        {/* Top tags */}
        <div className="card" style={{ padding: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
            <Hash size={14} color="#7b61ff" />
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Top Tags</span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {stats.topTags.map(t => (
              <Link to={`/library?tag=${t.name}`} key={t.name}>
                <span className="tag active" style={{ background: 'var(--bg3)', borderColor: 'var(--border)', color: 'var(--text)' }}>
                  {t.name} <span style={{ color: 'var(--muted)' }}>{t.c}</span>
                </span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
