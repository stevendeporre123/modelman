import { Link } from 'react-router-dom';
import { Printer, Files, ExternalLink } from 'lucide-react';

const STATUS_LABELS = {
  new: 'New', to_test: 'To Test', accepted: 'Accepted', to_adapt: 'To Adapt', garbage: 'Garbage',
};

const GRADIENT = {
  stl: 'linear-gradient(135deg, #1a1a2e, #e94560)',
  '3mf': 'linear-gradient(135deg, #0f3460, #00d4aa)',
};

export default function ModelCard({ model, onTagClick, onOpenInSlicer }) {
  const primaryType = model.filetypes?.[0] || model.filetype || 'stl';
  const multiType = model.filetypes?.length > 1;

  return (
    <Link to={`/library/${model.id}`} style={{ textDecoration: 'none' }}>
      <div className="card" style={{ cursor: 'pointer', overflow: 'hidden' }}>
        {/* Thumbnail */}
        <div style={{
          aspectRatio: '4/3', overflow: 'hidden',
          background: GRADIENT[primaryType] || 'var(--bg3)',
          position: 'relative'
        }}>
          {model.thumbnail ? (
            <img src={model.thumbnail} alt={model.name}
              style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : (
            <div style={{
              width: '100%', height: '100%', display: 'flex', flexDirection: 'column',
              alignItems: 'center', justifyContent: 'center', gap: 6
            }}>
              <div style={{ padding: 8, borderRadius: 14, background: 'rgba(255,255,255,0.14)', border: '1px solid rgba(255,255,255,0.18)' }}>
                <img
                  src="/logo/modelman_logo_128.png"
                  alt="Model placeholder"
                  style={{ width: 78, height: 78, objectFit: 'contain', opacity: 0.92 }}
                />
              </div>
            </div>
          )}

          {/* File type badges */}
          <div style={{ position: 'absolute', top: 8, right: 8, display: 'flex', gap: 3, flexDirection: 'column', alignItems: 'flex-end' }}>
            {(model.filetypes || [primaryType]).map(t => (
              <span key={t} className={`badge badge-${t}`}>.{t}</span>
            ))}
          </div>

          {/* File count (multi-file) */}
          {(model.file_count > 1) && (
            <span style={{
              position: 'absolute', bottom: 8, left: 8,
              background: 'rgba(0,0,0,0.7)', borderRadius: 4, padding: '2px 6px',
              fontSize: 10, fontFamily: 'var(--font-mono)', color: 'rgba(255,255,255,0.8)',
              display: 'flex', alignItems: 'center', gap: 3
            }}>
              <Files size={10} /> {model.file_count}
            </span>
          )}

          {/* Print count */}
          {model.print_count > 0 && (
            <span style={{
              position: 'absolute', bottom: 8, right: 8,
              background: 'rgba(0,0,0,0.7)', borderRadius: 4, padding: '2px 6px',
              fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--cyan)',
              display: 'flex', alignItems: 'center', gap: 3
            }}>
              <Printer size={10} /> {model.print_count}
            </span>
          )}
        </div>

        {/* Info */}
        <div style={{ padding: '10px 12px 12px' }}>
          <div style={{
            fontWeight: 500, fontSize: 13, marginBottom: 4,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'
          }} title={model.name}>
            {model.name}
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6, flexWrap: 'wrap' }}>
            {!!model.is_multicolor && (
              <span className="status-badge" style={{ background: 'rgba(255,214,10,0.16)', border: '1px solid rgba(255,214,10,0.35)', color: '#ffd60a' }}>
                Multicolor
              </span>
            )}
            {model.preferred_filament && (
              <span className="tag" style={{ cursor: 'default' }}>{model.preferred_filament}</span>
            )}
          </div>

          {/* Status + rating row */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <span className={`status-badge status-${model.status || 'new'}`}>
              {STATUS_LABELS[model.status] || model.status || 'New'}
            </span>
            <div style={{ display: 'flex', gap: 2 }}>
              {[1,2,3,4,5].map(s => (
                <span key={s} style={{ fontSize: 11, color: s <= Math.round(model.rating) ? '#ffd60a' : 'var(--border)' }}>★</span>
              ))}
            </div>
          </div>

          {/* Tags */}
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {(model.tags || []).slice(0, 3).map(t => (
              <button key={t} className="tag" style={{ fontSize: 10 }}
                onClick={e => { e.preventDefault(); onTagClick && onTagClick(t); }}>
                #{t}
              </button>
            ))}
            {(model.tags || []).length > 3 && (
              <span className="tag" style={{ fontSize: 10 }}>+{model.tags.length - 3}</span>
            )}
          </div>

          {/* Open in slicer */}
          {onOpenInSlicer && (
            <button
              className="btn btn-ghost btn-sm"
              style={{ width: '100%', justifyContent: 'center', marginTop: 8, fontSize: 11 }}
              onClick={e => { e.preventDefault(); e.stopPropagation(); onOpenInSlicer(model.id); }}
              title="Open in Bambu Studio"
            >
              <ExternalLink size={11} /> Open in Bambu Studio
            </button>
          )}
        </div>
      </div>
    </Link>
  );
}
