import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Settings, Printer, HardDrive, Cpu, Clock,
  Plus, Trash2, ChevronDown, ChevronUp,
  Check, X, Loader, AlertCircle, Wifi,
} from 'lucide-react';
import { settingsApi } from '../lib/api';

const genId = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

const PRINTER_TYPES = [
  { value: 'bambu', label: 'Bambu Lab (A1 / P1 / X1)' },
  // Future: { value: 'prusa', label: 'Prusa' },
  // Future: { value: 'creality', label: 'Creality' },
];

// ── Section wrapper ───────────────────────────────────────────────────────────

function Section({ icon: Icon, title, children }) {
  return (
    <div style={{ marginBottom: 32 }}>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 8,
        marginBottom: 16, paddingBottom: 12, borderBottom: '1px solid var(--border)',
      }}>
        <Icon size={16} color="var(--accent)" />
        <h2 style={{ fontFamily: 'var(--font-mono)', fontSize: 13, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
          {title}
        </h2>
      </div>
      {children}
    </div>
  );
}

// ── Printer editor ────────────────────────────────────────────────────────────

function PrinterForm({ printer, onSave, onCancel }) {
  const [form, setForm] = useState(printer);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);

  const set = (path, value) => {
    if (path.startsWith('config.')) {
      const key = path.slice(7);
      setForm(f => ({ ...f, config: { ...f.config, [key]: value } }));
    } else {
      setForm(f => ({ ...f, [path]: value }));
    }
    setTestResult(null);
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const result = await settingsApi.testPrinter(form.type, form.config);
      setTestResult(result);
    } catch (e) {
      setTestResult({ success: false, message: e.message });
    } finally {
      setTesting(false);
    }
  };

  const field = (label, key, opts = {}) => (
    <div style={{ marginBottom: 14 }}>
      <label style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>{label}</label>
      <input
        type={opts.type || 'text'}
        value={form.config?.[key] ?? form[key] ?? ''}
        onChange={e => set(opts.inConfig ? `config.${key}` : key, opts.type === 'number' ? parseInt(e.target.value) : e.target.value)}
        placeholder={opts.placeholder || ''}
        style={{ width: '100%' }}
      />
    </div>
  );

  return (
    <div style={{ padding: '16px 0' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div style={{ marginBottom: 14 }}>
          <label style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>Display name</label>
          <input value={form.name} onChange={e => set('name', e.target.value)} style={{ width: '100%' }} placeholder="My Printer" />
        </div>
        <div style={{ marginBottom: 14 }}>
          <label style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>Brand / Type</label>
          <select value={form.type} onChange={e => set('type', e.target.value)} style={{ width: '100%' }}>
            {PRINTER_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
      </div>

      {form.type === 'bambu' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          {field('IP Address', 'host', { inConfig: true, placeholder: '192.168.1.42' })}
          {field('Serial Number', 'serial', { inConfig: true, placeholder: '01P00A123456789' })}
          {field('Access Code', 'accessCode', { inConfig: true, placeholder: '8-character code from Bambu app' })}
          {field('FTP Port', 'ftpPort', { inConfig: true, type: 'number', placeholder: '990' })}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 4 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}>
          <input type="checkbox" checked={form.enabled} onChange={e => set('enabled', e.target.checked)} />
          Enabled
        </label>

        <button className="btn btn-ghost btn-sm" onClick={handleTest} disabled={testing}>
          {testing ? <Loader size={13} style={{ animation: 'spin 0.7s linear infinite' }} /> : <Wifi size={13} />}
          Test Connection
        </button>

        {testResult && (
          <span style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 4, color: testResult.success ? 'var(--cyan)' : 'var(--accent)' }}>
            {testResult.success ? <Check size={13} /> : <AlertCircle size={13} />}
            {testResult.message}
          </span>
        )}

        <div style={{ flex: 1 }} />
        <button className="btn btn-ghost btn-sm" onClick={onCancel}>Cancel</button>
        <button className="btn btn-primary btn-sm" onClick={() => onSave(form)}>Save Printer</button>
      </div>
    </div>
  );
}

function PrinterCard({ printer, onEdit, onDelete }) {
  const typeLabel = PRINTER_TYPES.find(t => t.value === printer.type)?.label || printer.type;
  return (
    <div className="card" style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
      <Printer size={18} color={printer.enabled ? 'var(--cyan)' : 'var(--muted)'} style={{ flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: 14 }}>{printer.name}</div>
        <div style={{ fontSize: 12, color: 'var(--muted)', display: 'flex', gap: 12, marginTop: 2 }}>
          <span>{typeLabel}</span>
          {printer.config?.host && <span style={{ fontFamily: 'var(--font-mono)' }}>{printer.config.host}</span>}
          {!printer.enabled && <span style={{ color: 'var(--accent)' }}>Disabled</span>}
        </div>
      </div>
      <button className="btn btn-ghost btn-sm" onClick={onEdit}>Edit</button>
      <button className="btn btn-ghost btn-sm" style={{ color: 'var(--accent)' }} onClick={onDelete}><Trash2 size={13} /></button>
    </div>
  );
}

// ── Samba share row ───────────────────────────────────────────────────────────

function SambaRow({ share, onChange, onDelete }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr auto auto auto', gap: 8, alignItems: 'center', marginBottom: 8 }}>
      <input value={share.name} onChange={e => onChange({ ...share, name: e.target.value })} placeholder="Share name" />
      <input
        value={share.path} onChange={e => onChange({ ...share, path: e.target.value })}
        placeholder="/data/samba/share1"
        style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}
      />
      <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap' }}>
        <input type="checkbox" checked={share.watch} onChange={e => onChange({ ...share, watch: e.target.checked })} />
        Watch
      </label>
      <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap' }}>
        <input type="checkbox" checked={share.cleanup} onChange={e => onChange({ ...share, cleanup: e.target.checked })} />
        Cleanup
      </label>
      <button className="btn btn-ghost btn-sm" style={{ color: 'var(--accent)', padding: '5px 8px' }} onClick={onDelete}>
        <Trash2 size={13} />
      </button>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function SettingsPage() {
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState('');
  const [saved, setSaved]   = useState('');
  const [editingPrinter, setEditingPrinter] = useState(null); // printer id or 'new'
  const [testingOpenScad, setTestingOpenScad] = useState(false);
  const [openScadResult, setOpenScadResult] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    settingsApi.get().then(s => { setSettings(s); setLoading(false); });
  }, []);

  const flash = (section) => {
    setSaved(section);
    setTimeout(() => setSaved(''), 2000);
  };

  const saveSection = async (section, patch) => {
    setSaving(section);
    try {
      const updated = { ...settings, ...patch };
      await settingsApi.save(patch);
      setSettings(updated);
      flash(section);
    } catch (e) {
      alert('Save failed: ' + e.message);
    } finally {
      setSaving('');
    }
  };

  // ── Printer handlers ──────────────────────────────────────────────────────

  const savePrinter = async (printer) => {
    const printers = editingPrinter === 'new'
      ? [...(settings.printers || []), printer]
      : settings.printers.map(p => p.id === printer.id ? printer : p);
    setEditingPrinter(null);
    await saveSection('printers', { printers });
  };

  const deletePrinter = async (id) => {
    if (!window.confirm('Remove this printer?')) return;
    const printers = settings.printers.filter(p => p.id !== id);
    await saveSection('printers', { printers });
  };

  const newPrinter = () => {
    setEditingPrinter('new');
  };

  // ── Samba handlers ────────────────────────────────────────────────────────

  const updateShare = (id, updated) => {
    setSettings(s => ({ ...s, sambaShares: s.sambaShares.map(sh => sh.id === id ? updated : sh) }));
  };

  const deleteShare = (id) => {
    setSettings(s => ({ ...s, sambaShares: s.sambaShares.filter(sh => sh.id !== id) }));
  };

  const addShare = () => {
    setSettings(s => ({
      ...s,
      sambaShares: [...(s.sambaShares || []), { id: genId(), name: '', path: '', watch: true, cleanup: true }],
    }));
  };

  // ──────────────────────────────────────────────────────────────────────────

  if (loading) return <div style={{ padding: 40, display: 'flex', gap: 12 }}><div className="spinner" /> Loading settings...</div>;

  const { printers = [], sambaShares = [], ollama = {}, cleanup = {}, tools = {} } = settings;
  const SaveBtn = ({ section, onClick }) => (
    <button className="btn btn-primary btn-sm" onClick={onClick} disabled={saving === section}>
      {saving === section ? <Loader size={13} style={{ animation: 'spin 0.7s linear infinite' }} /> : saved === section ? <Check size={13} /> : null}
      {saved === section ? 'Saved' : 'Save'}
    </button>
  );

  return (
    <div className="fade-in" style={{ padding: 32, maxWidth: 800 }}>
      <div style={{ marginBottom: 28 }}>
        <h1 style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 10 }}>
          <Settings size={20} color="var(--accent)" /> Settings
        </h1>
        <p style={{ color: 'var(--muted)', marginTop: 4, fontSize: 13 }}>Configure printers, storage, and integrations.</p>
      </div>

      {/* ── Printers ───────────────────────────────────────────────────────── */}
      <Section icon={Printer} title="Printers">
        {printers.map(p => (
          editingPrinter === p.id
            ? <div key={p.id} className="card" style={{ padding: '4px 18px 18px', marginBottom: 8 }}>
                <PrinterForm
                  printer={p}
                  onSave={savePrinter}
                  onCancel={() => setEditingPrinter(null)}
                />
              </div>
            : <PrinterCard key={p.id} printer={p} onEdit={() => setEditingPrinter(p.id)} onDelete={() => deletePrinter(p.id)} />
        ))}

        {editingPrinter === 'new' && (
          <div className="card" style={{ padding: '4px 18px 18px', marginBottom: 8 }}>
            <PrinterForm
              printer={{ id: genId(), name: 'New Printer', type: 'bambu', enabled: true, config: { host: '', serial: '', accessCode: '', ftpPort: 990 } }}
              onSave={savePrinter}
              onCancel={() => setEditingPrinter(null)}
            />
          </div>
        )}

        {editingPrinter === null && (
          <button className="btn btn-ghost btn-sm" onClick={newPrinter} style={{ marginTop: 4 }}>
            <Plus size={14} /> Add Printer
          </button>
        )}

        <p style={{ marginTop: 12, fontSize: 12, color: 'var(--muted)' }}>
          Only the first enabled Bambu printer is used for monitoring and printing.
          Multi-printer support is on the roadmap.
        </p>
      </Section>

      {/* ── Samba Shares ───────────────────────────────────────────────────── */}
      <Section icon={HardDrive} title="Samba / NAS Shares">
        <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 14, lineHeight: 1.7 }}>
          Shares must be mounted on the Docker host first (e.g. via <code style={{ fontFamily: 'var(--font-mono)', color: 'var(--text)' }}>/etc/fstab</code>)
          and then mapped as volumes in <code style={{ fontFamily: 'var(--font-mono)', color: 'var(--text)' }}>docker-compose.yml</code>.
          The path here is the container-side path. Storage changes require a server restart to take effect.
        </p>

        {sambaShares.length > 0 && (
          <div style={{ marginBottom: 10 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr auto auto auto', gap: 8, marginBottom: 6 }}>
              {['Name', 'Container path', 'Watch', 'Cleanup', ''].map((h, i) => (
                <div key={i} style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)', textTransform: 'uppercase' }}>{h}</div>
              ))}
            </div>
            {sambaShares.map(sh => (
              <SambaRow key={sh.id} share={sh} onChange={updated => updateShare(sh.id, updated)} onDelete={() => deleteShare(sh.id)} />
            ))}
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 8 }}>
          <button className="btn btn-ghost btn-sm" onClick={addShare}><Plus size={14} /> Add Share</button>
          <SaveBtn section="shares" onClick={() => saveSection('shares', { sambaShares })} />
        </div>
      </Section>

      {/* ── Auto-tagging ───────────────────────────────────────────────────── */}
      <Section icon={Cpu} title="Auto-tagging (Ollama)">
        <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 14, lineHeight: 1.7 }}>
          Optional: run <a href="https://ollama.ai" target="_blank" rel="noreferrer" style={{ color: 'var(--cyan)' }}>Ollama</a> on
          your home server to get AI-generated tags from model names and descriptions.
          Leave URL blank to use rule-based tagging only.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12, marginBottom: 14 }}>
          <div>
            <label style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>Ollama URL</label>
            <input
              value={ollama.url || ''}
              onChange={e => setSettings(s => ({ ...s, ollama: { ...s.ollama, url: e.target.value } }))}
              placeholder="http://192.168.1.xxx:11434"
              style={{ width: '100%' }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>Model</label>
            <input
              value={ollama.model || 'llama3'}
              onChange={e => setSettings(s => ({ ...s, ollama: { ...s.ollama, model: e.target.value } }))}
              placeholder="llama3"
              style={{ width: '100%' }}
            />
          </div>
        </div>
        <SaveBtn section="ollama" onClick={() => saveSection('ollama', { ollama })} />
      </Section>

      {/* ── Cleanup schedule ───────────────────────────────────────────────── */}
      <Section icon={Cpu} title="OpenSCAD">
        <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 14, lineHeight: 1.7 }}>
          Configure the OpenSCAD executable used for SCAD to STL generation.
          Leave empty to auto-detect from system PATH and common install locations.
        </p>
        <div style={{ marginBottom: 12 }}>
          <label style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>OpenSCAD binary path</label>
          <input
            value={tools.openscadBin || ''}
            onChange={e => { setSettings(s => ({ ...s, tools: { ...(s.tools || {}), openscadBin: e.target.value } })); setOpenScadResult(null); }}
            placeholder="C:\\Program Files\\OpenSCAD\\openscad.com or /usr/bin/openscad"
            style={{ width: '100%', fontFamily: 'var(--font-mono)', fontSize: 12 }}
          />
        </div>
        <div style={{ marginBottom: 12 }}>
          <label style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>Bambu Studio binary path</label>
          <input
            value={tools.bambuStudioBin || ''}
            onChange={e => setSettings(s => ({ ...s, tools: { ...(s.tools || {}), bambuStudioBin: e.target.value } }))}
            placeholder="C:\\Program Files\\Bambu Studio\\bambu-studio.exe or /usr/bin/bambu-studio"
            style={{ width: '100%', fontFamily: 'var(--font-mono)', fontSize: 12 }}
          />
          <p style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
            Leave blank to auto-detect from common installation paths.
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <SaveBtn section="tools" onClick={() => saveSection('tools', { tools })} />
          <button
            className="btn btn-ghost btn-sm"
            disabled={testingOpenScad}
            onClick={async () => {
              setTestingOpenScad(true);
              setOpenScadResult(null);
              try {
                const result = await settingsApi.testOpenScad(tools.openscadBin || '');
                setOpenScadResult({ success: true, message: `${result.version || 'OpenSCAD detected'} (${result.binary})` });
              } catch (e) {
                setOpenScadResult({ success: false, message: e.message });
              } finally {
                setTestingOpenScad(false);
              }
            }}
          >
            {testingOpenScad ? <Loader size={13} style={{ animation: 'spin 0.7s linear infinite' }} /> : <Wifi size={13} />}
            Test OpenSCAD
          </button>
          {openScadResult && (
            <span style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 4, color: openScadResult.success ? 'var(--cyan)' : 'var(--accent)' }}>
              {openScadResult.success ? <Check size={13} /> : <AlertCircle size={13} />}
              {openScadResult.message}
            </span>
          )}
        </div>
      </Section>

      <Section icon={Clock} title="Cleanup Schedule">
        <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 14, lineHeight: 1.7 }}>
          Cron schedule for automatic cleanup. The cleanup panel lets you run it manually at any time.
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
          <div style={{ flex: 1, maxWidth: 220 }}>
            <label style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>Cron expression</label>
            <input
              value={cleanup.cron || '0 2 * * *'}
              onChange={e => setSettings(s => ({ ...s, cleanup: { ...s.cleanup, cron: e.target.value } }))}
              placeholder="0 2 * * *"
              style={{ width: '100%', fontFamily: 'var(--font-mono)' }}
            />
          </div>
          <div style={{ paddingTop: 18, fontSize: 12, color: 'var(--muted)' }}>
            Default: 2:00 AM every day
          </div>
        </div>
        <SaveBtn section="cleanup" onClick={() => saveSection('cleanup', { cleanup })} />
      </Section>
    </div>
  );
}

