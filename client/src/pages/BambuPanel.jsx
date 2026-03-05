import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Printer, Wifi, WifiOff, Play, Pause, Square, Layers, Clock, AlertCircle, Settings } from 'lucide-react';
import { bambuApi } from '../lib/api';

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
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px',
      borderRadius: 999, border: `1px solid ${s.color}`, color: s.color, fontSize: 12,
      fontFamily: 'var(--font-mono)', background: `${s.color}15`
    }}>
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

export default function BambuPanel() {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const timerRef = useRef(null);
  const navigate = useNavigate();

  const fetchStatus = async () => {
    try {
      const s = await bambuApi.status();
      setStatus(s);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  useEffect(() => {
    fetchStatus();
    timerRef.current = setInterval(fetchStatus, 3000);
    return () => clearInterval(timerRef.current);
  }, []);

  const handleControl = async (action) => {
    try {
      if (action === 'pause') await bambuApi.pause();
      else if (action === 'resume') await bambuApi.resume();
      else if (action === 'stop') {
        if (!window.confirm('Stop the current print?')) return;
        await bambuApi.stop();
      }
      fetchStatus();
    } catch (e) { alert(e.message); }
  };

  if (loading) return <div style={{ padding: 40, display: 'flex', gap: 12 }}><div className="spinner" /> Connecting to printer...</div>;

  const s = status || {};
  const isPrinting = s.state === 'RUNNING';
  const isPaused = s.state === 'PAUSE';
  const remainingMins = Math.floor((s.remainingTime || 0));
  const remainingHrs = Math.floor(remainingMins / 60);
  const remainingDisplay = remainingHrs > 0
    ? `${remainingHrs}h ${remainingMins % 60}m`
    : `${remainingMins}m`;

  return (
    <div className="fade-in" style={{ padding: 32, maxWidth: 800 }}>
      <div style={{ marginBottom: 28 }}>
        <h1 style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 10 }}>
          <Printer size={20} color="var(--accent)" /> Bambu A1
        </h1>
        <p style={{ color: 'var(--muted)', marginTop: 4, fontSize: 13 }}>Live printer status and control</p>
      </div>

      {/* Connection status */}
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
          {/* Connection + state */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 24 }}>
            {s.connected
              ? <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--cyan)', fontSize: 13 }}><Wifi size={14} /> Connected</span>
              : <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--muted)', fontSize: 13 }}><WifiOff size={14} /> Disconnected</span>}
            <StatusBadge state={s.state} />
            {s.currentFile && (
              <span style={{ fontSize: 12, color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}>
                📄 {s.currentFile}
              </span>
            )}
          </div>
          {!s.connected && s.lastError && (
            <div className="card" style={{ padding: '10px 12px', borderColor: 'rgba(230,57,70,0.45)', marginBottom: 16 }}>
              <div style={{ fontSize: 12, color: 'var(--accent)' }}>
                Connection error: {s.lastError}
              </div>
            </div>
          )}

          {/* Progress */}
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

              {/* Controls */}
              <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
                {isPrinting && (
                  <button className="btn btn-ghost" onClick={() => handleControl('pause')}>
                    <Pause size={14} /> Pause
                  </button>
                )}
                {isPaused && (
                  <button className="btn btn-cyan" onClick={() => handleControl('resume')}>
                    <Play size={14} /> Resume
                  </button>
                )}
                <button className="btn btn-ghost" style={{ color: 'var(--accent)', borderColor: 'var(--accent)' }}
                  onClick={() => handleControl('stop')}>
                  <Square size={14} /> Stop Print
                </button>
              </div>
            </div>
          )}

          {/* Temperatures */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 20 }}>
            <TempGauge label="Nozzle" value={s.temperatures?.nozzle || 0} />
            <TempGauge label="Bed" value={s.temperatures?.bed || 0} />
            <TempGauge label="Chamber" value={s.temperatures?.chamber || 0} />
          </div>

          {/* AMS */}
          {s.ams && s.ams.length > 0 && (
            <div className="card" style={{ padding: 20 }}>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 14, color: 'var(--muted)' }}>
                AMS Filament
              </div>
              {s.ams.map(unit => (
                <div key={unit.id}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10 }}>
                    {unit.slots.map(slot => (
                      <div key={slot.id} className="card" style={{ padding: '10px 12px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                          {slot.color && (
                            <div style={{
                              width: 16, height: 16, borderRadius: 4, flexShrink: 0,
                              background: `#${slot.color?.slice(0, 6) || 'aaaaaa'}`
                            }} />
                          )}
                          <span style={{ fontSize: 11, fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                            S{parseInt(slot.id) + 1}
                          </span>
                        </div>
                        <div style={{ fontSize: 11, fontWeight: 600 }}>{slot.material || '—'}</div>
                        {slot.brand && <div style={{ fontSize: 10, color: 'var(--muted)' }}>{slot.brand}</div>}
                        {slot.remaining !== undefined && slot.remaining >= 0 && (
                          <div style={{ marginTop: 6 }}>
                            <div className="progress-bar" style={{ height: 3 }}>
                              <div className="progress-fill" style={{ width: `${slot.remaining}%`, background: `#${slot.color?.slice(0,6) || '00d4aa'}` }} />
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
