import { Link } from 'react-router-dom';
import { Star, Printer, Download } from 'lucide-react';

const PLACEHOLDER_COLORS = {
  stl: 'linear-gradient(135deg, #1a1a2e, #e94560)',
  '3mf': 'linear-gradient(135deg, #0f3460, #00d4aa)'
};

export default function ModelCard({ model, onTagClick }) {
  return (
    <Link to={`/library/${model.id}`} style={{ textDecoration: 'none' }}>
      <div className="card" style={{ cursor: 'pointer', overflow: 'hidden' }}>
        {/* Thumbnail */}
        <div style={{
          aspectRatio: '4/3', overflow: 'hidden',
          background: PLACEHOLDER_COLORS[model.filetype] || 'var(--bg3)',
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
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 28, fontWeight: 700, color: 'rgba(255,255,255,0.7)' }}>
                {model.name.slice(0, 2).toUpperCase()}
              </span>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'rgba(255,255,255,0.4)' }}>
                .{model.filetype.toUpperCase()}
              </span>
            </div>
          )}
          {/* Badge */}
          <span className={`badge badge-${model.filetype}`}
            style={{ position: 'absolute', top: 8, right: 8 }}>
            .{model.filetype}
          </span>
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

          {/* Rating */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <div style={{ display: 'flex', gap: 2 }}>
              {[1,2,3,4,5].map(s => (
                <span key={s} style={{ fontSize: 11, color: s <= Math.round(model.rating) ? '#ffd60a' : 'var(--border)' }}>★</span>
              ))}
              {model.rating_count > 0 && (
                <span style={{ fontSize: 11, color: 'var(--muted)', marginLeft: 3 }}>({model.rating_count})</span>
              )}
            </div>
            <span style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}>
              {(model.filesize / 1024 / 1024).toFixed(1)}MB
            </span>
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
        </div>
      </div>
    </Link>
  );
}
