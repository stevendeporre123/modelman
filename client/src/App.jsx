import { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, NavLink, useNavigate } from 'react-router-dom';
import {
  Box, Search, Tag, Printer, Trash2, BarChart2, Upload, Menu, X, Zap
} from 'lucide-react';
import Library from './pages/Library';
import ModelDetail from './pages/ModelDetail';
import BambuPanel from './pages/BambuPanel';
import CleanupPanel from './pages/CleanupPanel';
import Dashboard from './pages/Dashboard';
import SearchPage from './pages/SearchPage';
import UploadModal from './components/UploadModal';
import { bambuApi } from './lib/api';

function Sidebar({ onUpload }) {
  const nav = [
    { to: '/', icon: BarChart2, label: 'Dashboard' },
    { to: '/library', icon: Box, label: 'Library' },
    { to: '/search', icon: Search, label: 'Search' },
    { to: '/bambu', icon: Printer, label: 'Bambu A1' },
    { to: '/cleanup', icon: Trash2, label: 'Cleanup' },
  ];

  return (
    <aside style={{
      width: 220, minHeight: '100vh', background: 'var(--bg2)',
      borderRight: '1px solid var(--border)', display: 'flex',
      flexDirection: 'column', flexShrink: 0, position: 'sticky', top: 0
    }}>
      <div style={{ padding: '20px 16px 12px', borderBottom: '1px solid var(--border)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{
            width: 32, height: 32, background: 'var(--accent)', borderRadius: 6,
            display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
          }}>
            <Zap size={16} color="#fff" />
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
              transition: 'all 0.15s'
            })}>
            <Icon size={16} />
            {label}
          </NavLink>
        ))}
      </nav>

      <div style={{ padding: '12px 8px', borderTop: '1px solid var(--border)' }}>
        <button className="btn btn-ghost" style={{ width: '100%', justifyContent: 'center' }}
          onClick={onUpload}>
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
            <Route path="/" element={<Dashboard />} />
            <Route path="/library" element={<Library />} />
            <Route path="/library/:id" element={<ModelDetail />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/bambu" element={<BambuPanel />} />
            <Route path="/cleanup" element={<CleanupPanel />} />
          </Routes>
        </main>
        {showUpload && <UploadModal onClose={() => setShowUpload(false)} />}
      </div>
    </BrowserRouter>
  );
}

export default App;
