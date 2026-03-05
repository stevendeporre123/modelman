import { useState, useRef } from 'react';
import { Upload, X, CheckCircle, AlertCircle, FolderOpen } from 'lucide-react';
import { modelsApi } from '../lib/api';

export default function UploadModal({ onClose }) {
  const [files, setFiles] = useState([]);
  const [folder, setFolder] = useState('');
  const [uploading, setUploading] = useState(false);
  const [results, setResults] = useState(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef();

  const addFiles = (newFiles) => {
    const valid = Array.from(newFiles).filter(f =>
      f.name.toLowerCase().endsWith('.stl') || f.name.toLowerCase().endsWith('.3mf')
    );
    setFiles(prev => [...prev, ...valid]);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    addFiles(e.dataTransfer.files);
  };

  const handleUpload = async () => {
    if (!files.length) return;
    setUploading(true);
    try {
      const res = await modelsApi.upload(files, folder);
      setResults(res);
      setFiles([]);
    } catch (e) {
      setResults({ error: e.message });
    } finally {
      setUploading(false);
    }
  };

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(4px)',
      zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20
    }}>
      <div className="card fade-in" style={{ width: '100%', maxWidth: 520, padding: 28, position: 'relative' }}>
        <button onClick={onClose} style={{ position: 'absolute', top: 16, right: 16, color: 'var(--muted)' }}>
          <X size={18} />
        </button>

        <h2 style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, marginBottom: 20 }}>Upload Models</h2>

        {/* Drop zone */}
        <div
          onDragOver={e => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          onClick={() => inputRef.current?.click()}
          style={{
            border: `2px dashed ${dragging ? 'var(--accent)' : 'var(--border)'}`,
            borderRadius: 10, padding: '32px 20px', textAlign: 'center',
            cursor: 'pointer', transition: 'all 0.15s', marginBottom: 16,
            background: dragging ? 'rgba(230,57,70,0.05)' : 'transparent'
          }}>
          <Upload size={28} color="var(--muted)" style={{ marginBottom: 10 }} />
          <p style={{ fontSize: 14, fontWeight: 500 }}>Drop .stl or .3mf files here</p>
          <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>or click to browse</p>
          <input ref={inputRef} type="file" multiple accept=".stl,.3mf"
            style={{ display: 'none' }} onChange={e => addFiles(e.target.files)} />
        </div>

        {/* Folder */}
        <div style={{ marginBottom: 16 }}>
          <label style={{ fontSize: 12, color: 'var(--muted)', display: 'block', marginBottom: 6 }}>
            Destination folder (optional)
          </label>
          <input value={folder} onChange={e => setFolder(e.target.value)}
            placeholder="e.g. miniatures/dnd" style={{ width: '100%' }} />
        </div>

        {/* File list */}
        {files.length > 0 && (
          <div style={{ marginBottom: 16, maxHeight: 180, overflowY: 'auto' }}>
            {files.map((f, i) => (
              <div key={i} style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                padding: '6px 10px', background: 'var(--bg3)', borderRadius: 5, marginBottom: 4
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className={`badge badge-${f.name.toLowerCase().endsWith('.3mf') ? '3mf' : 'stl'}`}>
                    .{f.name.split('.').pop().toUpperCase()}
                  </span>
                  <span style={{ fontSize: 13 }}>{f.name}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>{(f.size / 1024 / 1024).toFixed(1)}MB</span>
                  <button onClick={() => setFiles(files.filter((_, j) => j !== i))} style={{ color: 'var(--muted)' }}>
                    <X size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Results */}
        {results && (
          <div style={{
            padding: '10px 14px', borderRadius: 6, marginBottom: 16,
            background: results.error ? 'rgba(230,57,70,0.1)' : 'rgba(0,212,170,0.1)',
            border: `1px solid ${results.error ? 'var(--accent)' : 'var(--cyan)'}`,
            display: 'flex', alignItems: 'center', gap: 8, fontSize: 13
          }}>
            {results.error
              ? <><AlertCircle size={14} color="var(--accent)" /> {results.error}</>
              : <><CheckCircle size={14} color="var(--cyan)" /> {results.files?.length} file(s) uploaded and indexed!</>}
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button className="btn btn-ghost" onClick={onClose}>Close</button>
          <button className="btn btn-primary" onClick={handleUpload}
            disabled={files.length === 0 || uploading}>
            <Upload size={14} />
            {uploading ? 'Uploading...' : `Upload ${files.length > 0 ? files.length + ' file(s)' : ''}`}
          </button>
        </div>
      </div>
    </div>
  );
}
