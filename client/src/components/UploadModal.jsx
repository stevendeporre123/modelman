import { useState, useRef } from 'react';
import { Upload, X, CheckCircle, AlertCircle, FolderOpen, Archive } from 'lucide-react';
import { modelsApi } from '../lib/api';

const TABS = ['Files', 'Folder', 'ZIP'];

export default function UploadModal({ onClose }) {
  const [tab, setTab] = useState('Files');
  const [results, setResults] = useState(null);

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(4px)',
      zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20
    }}>
      <div className="card fade-in" style={{ width: '100%', maxWidth: 540, padding: 28, position: 'relative' }}>
        <button onClick={onClose} style={{ position: 'absolute', top: 16, right: 16, color: 'var(--muted)' }}>
          <X size={18} />
        </button>

        <h2 style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, marginBottom: 20 }}>Upload Models</h2>

        {/* Tabs */}
        <div style={{ display: 'flex', gap: 4, marginBottom: 20, borderBottom: '1px solid var(--border)', paddingBottom: 12 }}>
          {TABS.map(t => (
            <button key={t}
              className={`btn btn-sm ${tab === t ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => { setTab(t); setResults(null); }}>
              {t === 'Files' && <Upload size={12} />}
              {t === 'Folder' && <FolderOpen size={12} />}
              {t === 'ZIP' && <Archive size={12} />}
              {t}
            </button>
          ))}
        </div>

        {tab === 'Files'  && <FilesTab  onResults={setResults} />}
        {tab === 'Folder' && <FolderTab onResults={setResults} />}
        {tab === 'ZIP'    && <ZipTab    onResults={setResults} />}

        {results && <ResultBanner results={results} />}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
          <button className="btn btn-ghost" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

// â”€â”€ Files tab â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function FilesTab({ onResults }) {
  const [files, setFiles] = useState([]);
  const [folder, setFolder] = useState('');
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef();

  const addFiles = (newFiles) => {
    const valid = Array.from(newFiles).filter(f =>
      f.name.toLowerCase().endsWith('.stl')
      || f.name.toLowerCase().endsWith('.3mf')
      || f.name.toLowerCase().endsWith('.png')
      || f.name.toLowerCase().endsWith('.jpg')
      || f.name.toLowerCase().endsWith('.jpeg')
      || f.name.toLowerCase().endsWith('.webp')
      || f.name.toLowerCase().endsWith('.json')
    );
    setFiles(prev => [...prev, ...valid]);
  };

  const handleUpload = async () => {
    if (!files.length) return;
    setUploading(true);
    try {
      const res = await modelsApi.upload(files, folder);
      onResults(res);
      setFiles([]);
    } catch (e) {
      onResults({ error: e.message });
    } finally { setUploading(false); }
  };

  return (
    <>
      <DropZone
        accept=".stl,.3mf,.png,.jpg,.jpeg,.webp,.json"
        label="Drop model files (.stl/.3mf), images, or .json metadata"
        inputRef={inputRef}
        onFiles={addFiles}
      />
      <div style={{ marginBottom: 16 }}>
        <label style={{ fontSize: 12, color: 'var(--muted)', display: 'block', marginBottom: 6 }}>
          Group into folder (optional, auto-created for multi-file uploads)
        </label>
        <input value={folder} onChange={e => setFolder(e.target.value)}
          placeholder="e.g. miniatures/dnd" style={{ width: '100%' }} />
      </div>
      <FileList files={files} onRemove={i => setFiles(files.filter((_, j) => j !== i))} />
      <button className="btn btn-primary" onClick={handleUpload}
        disabled={!files.length || uploading} style={{ width: '100%', justifyContent: 'center' }}>
        <Upload size={14} />
        {uploading ? 'Uploading...' : `Upload ${files.length || ''} file${files.length !== 1 ? 's' : ''}`}
      </button>
    </>
  );
}

// â”€â”€ Folder tab â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function FolderTab({ onResults }) {
  const [files, setFiles] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [groupMode, setGroupMode] = useState('single');
  const inputRef = useRef();

  const handleFolderSelect = (e) => {
    setFiles(Array.from(e.target.files));
  };

  const handleUpload = async () => {
    if (!files.length) return;
    setUploading(true);
    try {
      const relativePaths = files.map(f => f.webkitRelativePath || f.name);
      const validFiles = files.filter(f => {
        const ext = f.name.toLowerCase();
        return ext.endsWith('.stl')
          || ext.endsWith('.3mf')
          || ext.endsWith('.png')
          || ext.endsWith('.jpg')
          || ext.endsWith('.jpeg')
          || ext.endsWith('.webp')
          || ext.endsWith('.json');
      });
      const validPaths = relativePaths.filter((_, i) => {
        const ext = files[i].name.toLowerCase();
        return ext.endsWith('.stl')
          || ext.endsWith('.3mf')
          || ext.endsWith('.png')
          || ext.endsWith('.jpg')
          || ext.endsWith('.jpeg')
          || ext.endsWith('.webp')
          || ext.endsWith('.json');
      });
      const groupName = relativePaths[0]?.split('/')[0] || '';
      const res = await modelsApi.uploadFolder(validFiles, validPaths, groupName, groupMode);
      onResults(res);
      setFiles([]);
    } catch (e) {
      onResults({ error: e.message });
    } finally { setUploading(false); }
  };

  const validCount = files.filter((f) => {
    const ext = f.name.toLowerCase();
    return ext.endsWith('.stl')
      || ext.endsWith('.3mf')
      || ext.endsWith('.png')
      || ext.endsWith('.jpg')
      || ext.endsWith('.jpeg')
      || ext.endsWith('.webp')
      || ext.endsWith('.json');
  }).length;

  return (
    <>
      <div
        onClick={() => inputRef.current?.click()}
        style={{
          border: '2px dashed var(--border)', borderRadius: 10,
          padding: '32px 20px', textAlign: 'center', cursor: 'pointer',
          marginBottom: 16, transition: 'all 0.15s'
        }}>
        <FolderOpen size={28} color="var(--muted)" style={{ marginBottom: 10 }} />
        <p style={{ fontSize: 14, fontWeight: 500 }}>
          {files.length ? `${files.length} files selected (${validCount} printable)` : 'Click to select a folder'}
        </p>
        <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
          {groupMode === 'single'
            ? 'All model/image/metadata files inside will be grouped as one model'
            : 'Top-level subfolders will become separate model groups'}
        </p>
        <input ref={inputRef} type="file" webkitdirectory="" multiple
          style={{ display: 'none' }} onChange={handleFolderSelect} />
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <button
          className={`btn btn-sm ${groupMode === 'single' ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => setGroupMode('single')}
        >
          Treat as 1 model
        </button>
        <button
          className={`btn btn-sm ${groupMode === 'split-top-level' ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => setGroupMode('split-top-level')}
        >
          Split by subfolder
        </button>
      </div>
      <button className="btn btn-primary" onClick={handleUpload}
        disabled={!validCount || uploading} style={{ width: '100%', justifyContent: 'center' }}>
        <FolderOpen size={14} />
        {uploading ? 'Uploading...' : `Upload folder (${validCount} files)`}
      </button>
    </>
  );
}

// â”€â”€ ZIP tab â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function ZipTab({ onResults }) {
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef();

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files[0];
    if (f?.name.toLowerCase().endsWith('.zip')) setFile(f);
  };

  const handleUpload = async () => {
    if (!file) return;
    setUploading(true);
    try {
      const res = await modelsApi.uploadZip(file);
      onResults(res);
      setFile(null);
    } catch (e) {
      onResults({ error: e.message });
    } finally { setUploading(false); }
  };

  return (
    <>
      <div
        onDragOver={e => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
        style={{
          border: `2px dashed ${dragging ? 'var(--accent)' : 'var(--border)'}`,
          borderRadius: 10, padding: '32px 20px', textAlign: 'center',
          cursor: 'pointer', marginBottom: 16, transition: 'all 0.15s',
          background: dragging ? 'rgba(230,57,70,0.05)' : 'transparent'
        }}>
        <Archive size={28} color="var(--muted)" style={{ marginBottom: 10 }} />
        <p style={{ fontSize: 14, fontWeight: 500 }}>
          {file ? file.name : 'Drop .zip file here or click to browse'}
        </p>
        {file && (
          <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
            {(file.size / 1024 / 1024).toFixed(1)} MB
          </p>
        )}
        <input ref={inputRef} type="file" accept=".zip"
          style={{ display: 'none' }} onChange={e => setFile(e.target.files[0] || null)} />
      </div>
      <button className="btn btn-primary" onClick={handleUpload}
        disabled={!file || uploading} style={{ width: '100%', justifyContent: 'center' }}>
        <Archive size={14} />
        {uploading ? 'Extracting & indexing...' : 'Upload ZIP'}
      </button>
    </>
  );
}

// â”€â”€ Shared components â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function DropZone({ accept, label, inputRef, onFiles }) {
  const [dragging, setDragging] = useState(false);
  return (
    <div
      onDragOver={e => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={e => { e.preventDefault(); setDragging(false); onFiles(e.dataTransfer.files); }}
      onClick={() => inputRef.current?.click()}
      style={{
        border: `2px dashed ${dragging ? 'var(--accent)' : 'var(--border)'}`,
        borderRadius: 10, padding: '28px 20px', textAlign: 'center',
        cursor: 'pointer', marginBottom: 16, transition: 'all 0.15s',
        background: dragging ? 'rgba(230,57,70,0.05)' : 'transparent'
      }}>
      <Upload size={28} color="var(--muted)" style={{ marginBottom: 10 }} />
      <p style={{ fontSize: 14, fontWeight: 500 }}>{label}</p>
      <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>or click to browse</p>
      <input ref={inputRef} type="file" multiple accept={accept}
        style={{ display: 'none' }} onChange={e => onFiles(e.target.files)} />
    </div>
  );
}

function FileList({ files, onRemove }) {
  if (!files.length) return null;
  return (
    <div style={{ marginBottom: 16, maxHeight: 160, overflowY: 'auto' }}>
      {files.map((f, i) => {
        const ext = f.name.split('.').pop().toLowerCase();
        return (
          <div key={i} style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '5px 10px', background: 'var(--bg3)', borderRadius: 5, marginBottom: 3
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className={`badge badge-${ext === '3mf' ? '3mf' : (ext === 'stl' ? 'stl' : 'meta')}`}>
                .{ext.toUpperCase()}
              </span>
              <span style={{ fontSize: 12 }}>{f.name}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>{(f.size / 1024 / 1024).toFixed(1)}MB</span>
              <button onClick={() => onRemove(i)} style={{ color: 'var(--muted)' }}><X size={12} /></button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ResultBanner({ results }) {
  const fileCount = Array.isArray(results.files) ? results.files.length : results.files;
  return (
    <div style={{
      padding: '10px 14px', borderRadius: 6, marginTop: 16,
      background: results.error ? 'rgba(230,57,70,0.1)' : 'rgba(0,212,170,0.1)',
      border: `1px solid ${results.error ? 'var(--accent)' : 'var(--cyan)'}`,
      display: 'flex', alignItems: 'center', gap: 8, fontSize: 13
    }}>
      {results.error
        ? <><AlertCircle size={14} color="var(--accent)" /> {results.error}</>
        : <><CheckCircle size={14} color="var(--cyan)" />
            {fileCount ? `${fileCount} file(s) uploaded and indexed!` : 'Done!'}
            {results.folder && <span style={{ color: 'var(--muted)', marginLeft: 4 }}>â†’ {results.folder}</span>}
          </>
      }
    </div>
  );
}

