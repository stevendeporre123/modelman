import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Box, Tag, Star, Printer, TrendingUp, Clock, Hash } from 'lucide-react';
import { statsApi } from '../lib/api';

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
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    statsApi.get().then(setStats).catch(console.error).finally(() => setLoading(false));
  }, []);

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
