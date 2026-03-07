import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, NavLink } from 'react-router-dom';
import {
  Box, Printer, Trash2, BarChart2, Upload, Settings, FileText, SlidersHorizontal, Layers, Wifi, WifiOff, Droplets
} from 'lucide-react';
import Library from './pages/Library';
import ModelDetail from './pages/ModelDetail';
import BambuPanel from './pages/BambuPanel';
import CleanupPanel from './pages/CleanupPanel';
import Dashboard from './pages/Dashboard';
import SettingsPage from './pages/SettingsPage';
import LogsPage from './pages/LogsPage';
import UploadModal from './components/UploadModal';
import OpenScadPage from './pages/OpenScadPage';
import ScadDetailPage from './pages/ScadDetailPage';
import AssembliesPage from './pages/AssembliesPage';
import FilamentPage from './pages/FilamentPage';
import { bambuApi } from './lib/api';

function Sidebar({ onUpload }) {
  const [printerStatus, setPrinterStatus] = useState({ configured: false, connected: false, lastError: null });

  useEffect(() => {
    let cancelled = false;
    let timer = null;
    const tick = async () => {
      try {
        const s = await bambuApi.status();
        if (!cancelled) setPrinterStatus({ configured: !!s.configured, connected: !!s.connected, lastError: s.lastError || null });
      } catch (e) {
        if (!cancelled) setPrinterStatus((prev) => ({ ...prev, connected: false, lastError: e.message || 'Status unavailable' }));
      }
    };
    tick();
    timer = setInterval(tick, 8000);
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, []);

  const nav = [
    { to: '/',        icon: BarChart2, label: 'Dashboard' },
    { to: '/library', icon: Box,       label: 'Library' },
    { to: '/scad',    icon: SlidersHorizontal, label: 'OpenSCAD' },
    { to: '/assemblies', icon: Layers, label: 'Assemblies' },
    { to: '/filament', icon: Droplets, label: 'Filament' },
    { to: '/printer', icon: Printer,   label: 'Printer' },
    { to: '/cleanup', icon: Trash2,    label: 'Cleanup' },
    { to: '/logs',    icon: FileText,  label: 'Logs' },
  ];

  return (
    <aside style={{
      width: 220, minHeight: '100vh', background: 'var(--bg2)',
      borderRight: '1px solid var(--border)', display: 'flex',
      flexDirection: 'column', flexShrink: 0, position: 'sticky', top: 0,
    }}>
      <div style={{ padding: '20px 16px 12px', borderBottom: '1px solid var(--border)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{
            width: 40, height: 40, background: 'rgba(255,255,255,0.12)', borderRadius: 8, border: '1px solid rgba(255,255,255,0.16)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
          }}>
            <img src="/logo/modelman_logo_64.png" alt="ModelMan logo" style={{ width: 30, height: 30, objectFit: 'contain' }} />
          </div>
          <div>
            <div style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, fontSize: 15, lineHeight: 1 }}>
              ModelMan
            </div>
            <div style={{ fontSize: 10, color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}>
              3D MODEL MANAGER
            </div>
          </div>
        </div>
      </div>

      <nav style={{ flex: 1, padding: '12px 8px' }}>
        {nav.map(({ to, icon: Icon, label }) => (
          <NavLink key={to} to={to} end={to === '/'}
            style={({ isActive }) => ({
              display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px',
              borderRadius: 6, marginBottom: 2, fontSize: 14, fontWeight: 500,
              color: isActive ? '#fff' : 'var(--muted)',
              background: isActive ? 'var(--accent)' : 'transparent',
              transition: 'all 0.15s',
            })}>
            <Icon size={16} />
            {label}
          </NavLink>
        ))}
      </nav>

      <div style={{ padding: '8px 8px 4px', borderTop: '1px solid var(--border)' }}>
        <div
          title={printerStatus.lastError || ''}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '6px 10px',
            marginBottom: 6,
            borderRadius: 6,
            border: '1px solid var(--border)',
            color: !printerStatus.configured ? 'var(--muted)' : (printerStatus.connected ? 'var(--cyan)' : 'var(--accent)'),
            fontSize: 11,
            fontFamily: 'var(--font-mono)'
          }}
        >
          {!printerStatus.configured ? <WifiOff size={13} /> : (printerStatus.connected ? <Wifi size={13} /> : <WifiOff size={13} />)}
          {!printerStatus.configured ? 'Printer not configured' : (printerStatus.connected ? 'Printer connected' : 'Printer disconnected')}
        </div>
        <NavLink to="/settings"
          style={({ isActive }) => ({
            display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px',
            borderRadius: 6, marginBottom: 6, fontSize: 14, fontWeight: 500,
            color: isActive ? '#fff' : 'var(--muted)',
            background: isActive ? 'var(--accent)' : 'transparent',
            transition: 'all 0.15s',
          })}>
          <Settings size={16} />
          Settings
        </NavLink>
        <button className="btn btn-ghost" style={{ width: '100%', justifyContent: 'center' }} onClick={onUpload}>
          <Upload size={14} /> Upload Models
        </button>
      </div>
    </aside>
  );
}

function App() {
  const [showUpload, setShowUpload] = useState(false);

  return (
    <BrowserRouter>
      <div style={{ display: 'flex', minHeight: '100vh' }}>
        <Sidebar onUpload={() => setShowUpload(true)} />
        <main style={{ flex: 1, overflow: 'auto', minWidth: 0 }}>
          <Routes>
            <Route path="/"            element={<Dashboard />} />
            <Route path="/library"     element={<Library />} />
            <Route path="/library/:id" element={<ModelDetail />} />
            <Route path="/scad"        element={<OpenScadPage />} />
            <Route path="/scad/:id"    element={<ScadDetailPage />} />
            <Route path="/assemblies"  element={<AssembliesPage />} />
            <Route path="/filament"    element={<FilamentPage />} />
            <Route path="/printer"     element={<BambuPanel />} />
            <Route path="/cleanup"     element={<CleanupPanel />} />
            <Route path="/logs"        element={<LogsPage />} />
            <Route path="/settings"    element={<SettingsPage />} />
          </Routes>
        </main>
        {showUpload && <UploadModal onClose={() => setShowUpload(false)} />}
      </div>
    </BrowserRouter>
  );
}

export default App;
