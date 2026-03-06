import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Printer, Wifi, WifiOff, Play, Pause, Square, Layers, Clock, AlertCircle, Settings, RefreshCw,
} from 'lucide-react';
import { assembliesApi, bambuApi } from '../lib/api';

function StatusBadge({ state }) {
  const map = {
    RUNNING: { color: 'var(--cyan)', label: 'Printing' },
    PAUSE: { color: '#ffd60a', label: 'Paused' },
    FINISH: { color: '#00c853', label: 'Finished' },
    FAILED: { color: 'var(--accent)', label: 'Failed' },
    IDLE: { color: 'var(--muted)', label: 'Idle' },
    unknown: { color: 'var(--border)', label: 'Unknown' },
  };
  const s = map[state] || map.unknown;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 10px',
        borderRadius: 999,
        border: `1px solid ${s.color}`,
        color: s.color,
        fontSize: 12,
        fontFamily: 'var(--font-mono)',
        background: `${s.color}15`,
      }}
    >
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: s.color, display: 'inline-block' }} />
      {s.label}
    </span>
  );
}

function TempGauge({ label, value, target = 0 }) {
  return (
    <div className="card" style={{ padding: '16px 20px', textAlign: 'center' }}>
      <div style={{ fontSize: 28, fontWeight: 700, fontFamily: 'var(--font-mono)', color: value > 40 ? 'var(--accent2)' : 'var(--text)' }}>
        {value}°
      </div>
      <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>{label}</div>
      {target > 0 && <div style={{ fontSize: 10, color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}>→ {target}°</div>}
    </div>
  );
}

function formatPrintTime(info) {
  if (!info) return '-';
  if (info.printTimeText) return info.printTimeText;
  if (Number.isFinite(info.printTimeSeconds)) {
    const mins = Math.max(0, Math.round(info.printTimeSeconds / 60));
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  }
  return '-';
}

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = n;
  let u = 0;
  while (size >= 1024 && u < units.length - 1) {
    size /= 1024;
    u += 1;
  }
  return `${size >= 10 || u === 0 ? Math.round(size) : size.toFixed(1)} ${units[u]}`;
}

export default function BambuPanel() {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyControl, setBusyControl] = useState(false);
  const [remoteFiles, setRemoteFiles] = useState([]);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [selectedRemote, setSelectedRemote] = useState('');
  const [localItems, setLocalItems] = useState([]);
  const [loadingLocal, setLoadingLocal] = useState(false);
  const [busyItemKey, setBusyItemKey] = useState('');
  const [filamentSource, setFilamentSource] = useState('auto');
  const timerRef = useRef(null);
  const navigate = useNavigate();

  const filamentChoices = (() => {
    const opts = [{ value: 'auto', label: 'Auto AMS' }];
    const amsUnits = status?.ams || [];
    for (const unit of amsUnits) {
      for (const slot of unit.slots || []) {
        const slotIndex = Number(slot.id);
        const slotHuman = Number.isFinite(slotIndex) ? slotIndex + 1 : String(slot.id);
        const mat = slot.material || 'Unknown';
        const rem = (slot.remaining !== undefined && slot.remaining >= 0) ? ` (${slot.remaining}%)` : '';
        opts.push({
          value: `slot:${unit.id}:${slot.id}`,
          label: `AMS ${unit.id} / A${slotHuman} - ${mat}${rem}`,
        });
      }
    }
    opts.push({ value: 'external', label: 'External Spool' });
    return opts;
  })();

  const fetchStatus = async () => {
    try {
      const s = await bambuApi.status();
      setStatus(s);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const fetchRemoteFiles = async () => {
    setLoadingRemote(true);
    try {
      const out = await bambuApi.files();
      const items = out?.items || [];
      setRemoteFiles(items);
      if (!selectedRemote && items.length) setSelectedRemote(items[0].name);
      if (selectedRemote && !items.find((x) => x.name === selectedRemote)) {
        setSelectedRemote(items[0]?.name || '');
      }
    } catch (e) {
      console.error(e);
      setRemoteFiles([]);
    } finally {
      setLoadingRemote(false);
    }
  };

  const fetchLocalItems = async () => {
    setLoadingLocal(true);
    try {
      const out = await bambuApi.localModels();
      setLocalItems(out?.items || []);
    } catch (e) {
      console.error(e);
      setLocalItems([]);
    } finally {
      setLoadingLocal(false);
    }
  };

  useEffect(() => {
    fetchStatus();
    fetchRemoteFiles();
    fetchLocalItems();
    timerRef.current = setInterval(() => {
      fetchStatus();
    }, 3000);
    return () => clearInterval(timerRef.current);
  }, []);

  const handleControl = async (action) => {
    setBusyControl(true);
    try {
      if (action === 'pause') await bambuApi.pause();
      else if (action === 'resume') await bambuApi.resume();
      else if (action === 'stop') {
        if (!window.confirm('Stop the current print?')) return;
        await bambuApi.stop();
      }
      await fetchStatus();
    } catch (e) {
      alert(e.message);
    } finally {
      setBusyControl(false);
    }
  };

  const handleStartRemote = async () => {
    if (!selectedRemote) return;
    setBusyControl(true);
    try {
      await bambuApi.printRemote({ remoteName: selectedRemote, filamentSource });
      await fetchStatus();
      alert(`Start command sent for ${selectedRemote}`);
    } catch (e) {
      alert(e.message || 'Failed to start remote file');
    } finally {
      setBusyControl(false);
    }
  };

  const handleStartLocal = async (item) => {
    const key = `${item.kind}:${item.id}:${item.file_id || ''}`;
    setBusyItemKey(key);
    try {
      if (item.kind === 'assembly') {
        await assembliesApi.print(item.id, { filamentSource });
      } else {
        await bambuApi.print({ modelId: item.id, fileId: item.file_id, filamentSource });
      }
      await Promise.all([fetchStatus(), fetchRemoteFiles()]);
      alert(`Print command sent for ${item.name}`);
    } catch (e) {
      alert(e.message || 'Failed to send print');
    } finally {
      setBusyItemKey('');
    }
  };

  if (loading) return <div style={{ padding: 40, display: 'flex', gap: 12 }}><div className="spinner" /> Connecting to printer...</div>;

  const s = status || {};
  const isPrinting = s.state === 'RUNNING';
  const isPaused = s.state === 'PAUSE';
  const remainingMins = Math.floor((s.remainingTime || 0));
  const remainingHrs = Math.floor(remainingMins / 60);
  const remainingDisplay = remainingHrs > 0 ? `${remainingHrs}h ${remainingMins % 60}m` : `${remainingMins}m`;

  return (
    <div className="fade-in" style={{ padding: 32, maxWidth: 980 }}>
      <div style={{ marginBottom: 28 }}>
        <h1 style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 10 }}>
          <Printer size={20} color="var(--accent)" /> Bambu A1
        </h1>
        <p style={{ color: 'var(--muted)', marginTop: 4, fontSize: 13 }}>Live printer status, start controls, and local print-ready files</p>
      </div>

      {!s.configured ? (
        <div className="card" style={{ padding: 32, textAlign: 'center', borderColor: 'var(--border)' }}>
          <AlertCircle size={32} color="var(--muted)" style={{ marginBottom: 12 }} />
          <h3 style={{ fontFamily: 'var(--font-mono)', marginBottom: 8 }}>No Printer Configured</h3>
          <p style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.6, marginBottom: 20 }}>
            Add a printer in Settings to enable live status and print controls.
          </p>
          <button className="btn btn-primary" onClick={() => navigate('/settings')}>
            <Settings size={14} /> Go to Settings
          </button>
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 24, flexWrap: 'wrap' }}>
            {s.connected
              ? <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--cyan)', fontSize: 13 }}><Wifi size={14} /> Connected</span>
              : <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--muted)', fontSize: 13 }}><WifiOff size={14} /> Disconnected</span>}
            <StatusBadge state={s.state} />
            {s.currentFile && (
              <span style={{ fontSize: 12, color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}>
                File: {s.currentFile}
              </span>
            )}
            <button className="btn btn-ghost btn-sm" onClick={fetchStatus} disabled={busyControl}>
              <RefreshCw size={13} /> Refresh Status
            </button>
          </div>

          {!s.connected && s.lastError && (
            <div className="card" style={{ padding: '10px 12px', borderColor: 'rgba(230,57,70,0.45)', marginBottom: 16 }}>
              <div style={{ fontSize: 12, color: 'var(--accent)' }}>
                Connection error: {s.lastError}
              </div>
            </div>
          )}

          {(isPrinting || isPaused) && (
            <div className="card" style={{ padding: '20px 24px', marginBottom: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, fontSize: 28 }}>{s.progress}%</span>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 12, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Layers size={12} /> Layer {s.layer} / {s.totalLayers}
                  </div>
                  {s.remainingTime > 0 && (
                    <div style={{ fontSize: 12, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 4, justifyContent: 'flex-end' }}>
                      <Clock size={12} /> {remainingDisplay} remaining
                    </div>
                  )}
                </div>
              </div>
              <div className="progress-bar">
                <div className="progress-fill" style={{ width: `${s.progress}%` }} />
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
                {isPrinting && (
                  <button className="btn btn-ghost" onClick={() => handleControl('pause')} disabled={busyControl}>
                    <Pause size={14} /> Pause
                  </button>
                )}
                {isPaused && (
                  <button className="btn btn-cyan" onClick={() => handleControl('resume')} disabled={busyControl}>
                    <Play size={14} /> Resume
                  </button>
                )}
                <button className="btn btn-ghost" style={{ color: 'var(--accent)', borderColor: 'var(--accent)' }} onClick={() => handleControl('stop')} disabled={busyControl}>
                  <Square size={14} /> Stop Print
                </button>
              </div>
            </div>
          )}

          <div className="card" style={{ padding: 16, marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
              <label style={{ fontSize: 12, color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}>Filament Source</label>
              <select value={filamentSource} onChange={(e) => setFilamentSource(e.target.value)} style={{ minWidth: 280 }}>
                {filamentChoices.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <div style={{ fontSize: 12, fontFamily: 'var(--font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--muted)' }}>
                Printer Cache Files
              </div>
              <button className="btn btn-ghost btn-sm" onClick={fetchRemoteFiles} disabled={loadingRemote || busyControl}>
                <RefreshCw size={13} className={loadingRemote ? 'spin' : ''} /> Refresh Files
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
              <select value={selectedRemote} onChange={(e) => setSelectedRemote(e.target.value)} style={{ minWidth: 320, flex: 1 }}>
                <option value="">Select uploaded file...</option>
                {remoteFiles.map((f) => (
                  <option key={f.name} value={f.name}>{f.name}</option>
                ))}
              </select>
              <button className="btn btn-cyan" onClick={handleStartRemote} disabled={!selectedRemote || busyControl || !s.connected}>
                <Play size={14} /> Start Selected
              </button>
            </div>

            <div style={{ maxHeight: 180, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
              {(remoteFiles || []).slice(0, 50).map((f) => (
                <div key={f.name} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 10, padding: '8px 10px', borderBottom: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 12, fontFamily: 'var(--font-mono)' }}>{f.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>{formatBytes(f.size)}</div>
                </div>
              ))}
              {!remoteFiles.length && (
                <div style={{ padding: 10, fontSize: 12, color: 'var(--muted)' }}>
                  No files found in printer `/cache`.
                </div>
              )}
            </div>
          </div>

          <div className="card" style={{ padding: 16, marginBottom: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <div style={{ fontSize: 12, fontFamily: 'var(--font-mono)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--muted)' }}>
                Local Print-Ready Files
              </div>
              <button className="btn btn-ghost btn-sm" onClick={fetchLocalItems} disabled={loadingLocal}>
                <RefreshCw size={13} className={loadingLocal ? 'spin' : ''} /> Refresh Local
              </button>
            </div>

            <div style={{ maxHeight: 320, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
              {(localItems || []).slice(0, 100).map((item) => {
                const key = `${item.kind}:${item.id}:${item.file_id || ''}`;
                const busy = busyItemKey === key;
                return (
                  <div key={key} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 10, padding: '10px', borderBottom: '1px solid var(--border)' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 2 }}>
                        <span className="badge" style={{ fontSize: 10 }}>{item.kind === 'assembly' ? 'Assembly' : 'Model'}</span>
                        <span style={{ fontSize: 13, fontWeight: 600 }}>{item.name}</span>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}>{item.filename}</div>
                      <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                        Print time: {formatPrintTime(item.gcode_info)} • {item.exists ? 'on disk' : 'missing'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <button className="btn btn-cyan btn-sm" onClick={() => handleStartLocal(item)} disabled={busy || !item.exists || !s.connected}>
                        <Play size={13} /> {busy ? 'Sending...' : 'Start'}
                      </button>
                    </div>
                  </div>
                );
              })}
              {!localItems.length && (
                <div style={{ padding: 10, fontSize: 12, color: 'var(--muted)' }}>
                  No local gcode-ready items found yet.
                </div>
              )}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 20 }}>
            <TempGauge label="Nozzle" value={s.temperatures?.nozzle || 0} />
            <TempGauge label="Bed" value={s.temperatures?.bed || 0} />
            <TempGauge label="Chamber" value={s.temperatures?.chamber || 0} />
          </div>

          {s.ams && s.ams.length > 0 && (
            <div className="card" style={{ padding: 20 }}>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 14, color: 'var(--muted)' }}>
                AMS Filament
              </div>
              {s.ams.map((unit) => (
                <div key={unit.id}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10 }}>
                    {unit.slots.map((slot) => (
                      <div key={slot.id} className="card" style={{ padding: '10px 12px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                          {slot.color && (
                            <div
                              style={{
                                width: 16,
                                height: 16,
                                borderRadius: 4,
                                flexShrink: 0,
                                background: `#${slot.color?.slice(0, 6) || 'aaaaaa'}`,
                              }}
                            />
                          )}
                          <span style={{ fontSize: 11, fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                            S{parseInt(slot.id, 10) + 1}
                          </span>
                        </div>
                        <div style={{ fontSize: 11, fontWeight: 600 }}>{slot.material || '—'}</div>
                        {slot.brand && <div style={{ fontSize: 10, color: 'var(--muted)' }}>{slot.brand}</div>}
                        {slot.remaining !== undefined && slot.remaining >= 0 && (
                          <div style={{ marginTop: 6 }}>
                            <div className="progress-bar" style={{ height: 3 }}>
                              <div className="progress-fill" style={{ width: `${slot.remaining}%`, background: `#${slot.color?.slice(0, 6) || '00d4aa'}` }} />
                            </div>
                            <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 2 }}>{slot.remaining}%</div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {s.lastUpdate && (
            <p style={{ marginTop: 16, fontSize: 11, color: 'var(--muted)', textAlign: 'right', fontFamily: 'var(--font-mono)' }}>
              Last update: {new Date(s.lastUpdate).toLocaleTimeString()}
            </p>
          )}
        </>
      )}
    </div>
  );
}
