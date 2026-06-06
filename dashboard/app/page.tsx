'use client';

import { useEffect, useState, useRef } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell,
  AreaChart, Area,
} from 'recharts';
import PeakHoursHeatmap from './components/PeakHoursHeatmap';

const API    = 'http://127.0.0.1:8000';
const TOKEN  = 'dev-token-123';
const HEADERS = { 'Authorization': `Bearer ${TOKEN}` };
const FIVE_MIN = 5 * 60 * 1000;

type Period = 'daily' | 'weekly' | 'monthly' | 'yearly';

interface ScoreEntry {
  period_start: string;
  total_score: number;
  total_events: number;
  productive: number;
  unproductive: number;
  neutral: number;
}

interface Insight {
  stats: { total_events: number; productive: number; unproductive: number; total_score: number };
  insight: string;
}

interface Domain {
  domain: string;
  visit_count: number;
  label: string;
  total_score: number;
  productive: number;
  unproductive: number;
}

interface Goal {
  id: string;
  domain: string;
  label: string;
  limit_minutes: number;
  used_minutes: number;
  usage_pct: number;
  breached: boolean;
  active: boolean;
}

interface PeakHour {
  hour: number;
  label: string;
  avg_rating: number | null;
  today_rating: number | null;
  is_peak: boolean;
}

const PERIOD_LABELS: Record<Period, string> = {
  daily: 'Today', weekly: 'This Week', monthly: 'This Month', yearly: 'This Year',
};

const RATING_EMOJI = ['😴', '😐', '🙂', '💪', '⚡'];

function formatLabel(str: unknown, period: Period) {
  // Recharts passes label as-is from dataKey — can be a number or undefined, so guard first
  if (str == null) return '';
  const s = String(str);
  // Normalise space-separated timestamps (some backends use "2026-06-06 18:00:00")
  const normalised = s.replace(' ', 'T');
  const d = new Date(normalised);
  if (isNaN(d.getTime())) return s;
  if (period === 'daily') return d.toLocaleTimeString([], { hour: 'numeric', hour12: true });
  if (period === 'yearly') return d.toLocaleString('default', { month: 'short' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

const ScoreTooltip = ({ active, payload, label, period }: any) => {
  if (!active || !payload?.length) return null;
  const val = payload[0].value;
  return (
    <div style={{
      background: 'rgba(255,255,255,0.92)',
      backdropFilter: 'blur(20px)',
      border: '0.5px solid rgba(0,0,0,0.08)',
      borderRadius: 12,
      padding: '8px 14px',
      fontSize: 13,
      color: '#1d1d1f',
      boxShadow: '0 4px 24px rgba(0,0,0,0.08)',
    }}>
      <div style={{ color: '#86868b', marginBottom: 2, fontSize: 11 }}>{formatLabel(label, period)}</div>
      <div style={{ fontWeight: 600, color: val > 0 ? '#30d158' : val < 0 ? '#ff453a' : '#86868b' }}>
        {val > 0 ? '+' : ''}{val}
      </div>
    </div>
  );
};

export default function Dashboard() {
  const [period, setPeriod] = useState<Period>('daily');
  const [scores, setScores] = useState<ScoreEntry[]>([]);
  const [insight, setInsight] = useState<Insight | null>(null);
  const [domains, setDomains] = useState<Domain[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [peakHours, setPeakHours] = useState<PeakHour[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeNav, setActiveNav] = useState<'overview' | 'goals' | 'focus'>('overview');

  const cache = useRef<Partial<Record<Period, {
    scores: ScoreEntry[]; insight: Insight | null; domains: Domain[]; fetchedAt: number;
  }>>>({});

  useEffect(() => {
    const cached = cache.current[period];
    if (cached && Date.now() - cached.fetchedAt < FIVE_MIN) {
      setScores(cached.scores);
      setInsight(cached.insight);
      setDomains(cached.domains);
      setLoading(false);
      return;
    }
    setLoading(true);
    Promise.all([
      fetch(`${API}/scores?period=${period}`, { headers: HEADERS }).then(r => r.json()),
      fetch(`${API}/insights?period=${period}`, { headers: HEADERS }).then(r => r.json()).catch(() => null),
      fetch(`${API}/top-domains?period=${period}&limit=5`, { headers: HEADERS }).then(r => r.json()).catch(() => ({ domains: [] })),
    ]).then(([scoresData, insightData, domainsData]) => {
      const s = scoresData.data || [];
      const ins = insightData;
      const d = domainsData.domains || [];
      cache.current[period] = { scores: s, insight: ins, domains: d, fetchedAt: Date.now() };
      setScores(s);
      setInsight(ins);
      setDomains(d);
      setLoading(false);
    }).catch(() => setLoading(false));
  }, [period]);

  useEffect(() => {
    Promise.all([
      fetch(`${API}/goals`, { headers: HEADERS }).then(r => r.json()).catch(() => []),
      fetch(`${API}/peak-hours`, { headers: HEADERS }).then(r => r.json()).catch(() => ({ hours: [] })),
    ]).then(([goalsData, peakData]) => {
      setGoals(Array.isArray(goalsData) ? goalsData : []);
      setPeakHours(peakData.hours || []);
    });
  }, []);

  const totalScore    = scores.reduce((s, e) => s + e.total_score, 0);
  const totalProd     = scores.reduce((s, e) => s + e.productive, 0);
  const totalUnprod   = scores.reduce((s, e) => s + e.unproductive, 0);
  const totalEvents   = scores.reduce((s, e) => s + e.total_events, 0);
  const prodPct       = totalEvents > 0 ? Math.round((totalProd / totalEvents) * 100) : 0;

  // For daily view, scaffold all 24 hours so the x-axis spans midnight→11pm
  // and gaps between recorded hours appear as zero-height bars rather than
  // compressing all bars to the left edge.
  const chartScores = (() => {
    if (period !== 'daily') return scores;
    const todayStr = (() => {
      const n = new Date();
      return `${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,'0')}-${String(n.getDate()).padStart(2,'0')}`;
    })();
    // Index existing entries by hour.
    // Extract the hour directly from the timestamp string (chars 11-12) to avoid
    // any timezone shifting — the backend stores local time so "2026-06-06 19:00:00"
    // means 7 PM local, and parseInt('19') = 19. No Date parsing needed.
    const byHour: Record<number, ScoreEntry> = {};
    for (const e of scores) {
      // Handles both "YYYY-MM-DD HH:mm:ss" and "YYYY-MM-DDTHH:mm:ss" formats
      const hourStr = e.period_start.replace(' ', 'T').slice(11, 13);
      const hour = parseInt(hourStr, 10);
      if (!isNaN(hour)) byHour[hour] = e;
    }
    console.log('[Momentum] byHour keys:', Object.keys(byHour).map(Number).sort((a,b)=>a-b));
    console.log('[Momentum] raw scores sample:', scores.slice(-3).map(s => s.period_start + ' → score ' + s.total_score));
    // Build 24-slot array; future hours beyond now stay as zero so the chart
    // ends at the current hour rather than extending into the future.
    const currentHour = new Date().getHours();
    return Array.from({ length: currentHour + 1 }, (_, h) => {
      const hStr = String(h).padStart(2, '0');
      return byHour[h] ?? {
        period_start: `${todayStr}T${hStr}:00:00`,
        total_score: 0, total_events: 0,
        productive: 0, unproductive: 0, neutral: 0,
      } as ScoreEntry;
    });
  })();

  let running = 0;
  const cumulData = chartScores.map(s => ({ ...s, cumul: (running += s.total_score) }));

  return (
    <div style={{
      minHeight: '100vh',
      background: '#f5f5f7',
      fontFamily: '-apple-system, "SF Pro Display", "SF Pro Text", BlinkMacSystemFont, sans-serif',
      color: '#1d1d1f',
      WebkitFontSmoothing: 'antialiased',
    }}>
      <style>{`
        @keyframes fadeUp {
          from { opacity: 0; transform: translateY(12px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes tooltipIn {
          from { opacity: 0; transform: translateX(-50%) translateY(calc(-100% + 6px)); }
          to   { opacity: 1; transform: translateX(-50%) translateY(-100%); }
        }
        .fade-up { animation: fadeUp 0.4s ease forwards; }
        .card {
          background: rgba(255,255,255,0.72);
          backdrop-filter: blur(24px) saturate(180%);
          -webkit-backdrop-filter: blur(24px) saturate(180%);
          border: 0.5px solid rgba(0,0,0,0.06);
          border-radius: 20px;
          box-shadow: 0 2px 16px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.04);
        }
        .nav-pill {
          padding: 7px 18px;
          border-radius: 980px;
          border: none;
          cursor: pointer;
          font-size: 13px;
          font-weight: 500;
          transition: all 0.2s ease;
          font-family: inherit;
          letter-spacing: -0.1px;
        }
        .period-btn {
          padding: 5px 14px;
          border-radius: 980px;
          border: none;
          cursor: pointer;
          font-size: 12px;
          font-weight: 500;
          transition: all 0.18s ease;
          font-family: inherit;
        }
        .goal-row:hover { background: rgba(0,0,0,0.02); border-radius: 12px; }
        .domain-row:hover { background: rgba(0,0,0,0.02); border-radius: 10px; }
      `}</style>

      {/* Top nav bar */}
      <nav style={{
        position: 'sticky', top: 0, zIndex: 100,
        background: 'rgba(245,245,247,0.85)',
        backdropFilter: 'blur(20px) saturate(180%)',
        WebkitBackdropFilter: 'blur(20px) saturate(180%)',
        borderBottom: '0.5px solid rgba(0,0,0,0.08)',
        padding: '0 40px',
        height: 52,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{
            width: 28, height: 28, borderRadius: 8,
            background: 'linear-gradient(145deg, #1d1d1f, #3a3a3c)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 14,
          }}>⚡</div>
          <span style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.3px' }}>Momentum</span>
        </div>

        <div style={{
          display: 'flex', gap: 4,
          background: 'rgba(0,0,0,0.06)',
          borderRadius: 980, padding: 3,
        }}>
          {(['overview', 'goals', 'focus'] as const).map(tab => (
            <button key={tab} className="nav-pill" onClick={() => setActiveNav(tab)} style={{
              background: activeNav === tab ? '#fff' : 'transparent',
              color: activeNav === tab ? '#1d1d1f' : '#86868b',
              boxShadow: activeNav === tab ? '0 1px 4px rgba(0,0,0,0.1)' : 'none',
            }}>
              {tab === 'overview' ? 'Overview' : tab === 'goals' ? 'Goals' : 'Focus'}
            </button>
          ))}
        </div>

        <div style={{
          display: 'flex', gap: 3,
          background: 'rgba(0,0,0,0.06)',
          borderRadius: 980, padding: 3,
        }}>
          {(['daily', 'weekly', 'monthly', 'yearly'] as Period[]).map(p => (
            <button key={p} className="period-btn" onClick={() => setPeriod(p)} style={{
              background: period === p ? '#fff' : 'transparent',
              color: period === p ? '#1d1d1f' : '#86868b',
              boxShadow: period === p ? '0 1px 4px rgba(0,0,0,0.1)' : 'none',
              textTransform: 'capitalize',
            }}>{p}</button>
          ))}
        </div>
      </nav>

      <main style={{ maxWidth: 1120, margin: '0 auto', padding: '32px 40px 60px' }}>

        {/* Page title */}
        <div className="fade-up" style={{ marginBottom: 28 }}>
          <h1 style={{ fontSize: 34, fontWeight: 700, letterSpacing: '-0.8px', margin: 0 }}>
            {PERIOD_LABELS[period]}
          </h1>
          <p style={{ color: '#86868b', fontSize: 15, margin: '4px 0 0', letterSpacing: '-0.1px' }}>
            {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
          </p>
        </div>

        {activeNav === 'overview' && (
          <>
            {/* Hero stats row */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginBottom: 16 }}
              className="fade-up">

              {[
                {
                  label: 'Productivity Score',
                  value: `${totalScore > 0 ? '+' : ''}${totalScore}`,
                  sub: `${prodPct}% productive`,
                  color: totalScore > 0 ? '#30d158' : totalScore < 0 ? '#ff453a' : '#1d1d1f',
                  accent: totalScore > 0 ? 'rgba(48,209,88,0.08)' : totalScore < 0 ? 'rgba(255,69,58,0.08)' : 'transparent',
                },
                { label: 'Productive', value: String(totalProd), sub: 'events', color: '#30d158', accent: 'rgba(48,209,88,0.06)' },
                { label: 'Unproductive', value: String(totalUnprod), sub: 'events', color: '#ff453a', accent: 'rgba(255,69,58,0.06)' },
                { label: 'Total Events', value: String(totalEvents), sub: PERIOD_LABELS[period].toLowerCase(), color: '#1d1d1f', accent: 'transparent' },
              ].map((stat, i) => (
                <div key={i} className="card" style={{
                  padding: '20px 22px',
                  background: stat.accent !== 'transparent'
                    ? `linear-gradient(145deg, rgba(255,255,255,0.9), ${stat.accent})`
                    : 'rgba(255,255,255,0.72)',
                }}>
                  <div style={{ fontSize: 12, color: '#86868b', fontWeight: 500, letterSpacing: '0.02em', marginBottom: 8, textTransform: 'uppercase' }}>
                    {stat.label}
                  </div>
                  <div style={{ fontSize: 36, fontWeight: 700, letterSpacing: '-1.5px', color: stat.color, lineHeight: 1 }}>
                    {loading ? '—' : stat.value}
                  </div>
                  <div style={{ fontSize: 12, color: '#86868b', marginTop: 6 }}>{stat.sub}</div>
                </div>
              ))}
            </div>

            {/* Charts row */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: 12, marginBottom: 12 }}>
              {/* Main bar chart */}
              <div className="card fade-up" style={{ padding: '24px 24px 12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
                  <div>
                    <div style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.3px' }}>Score over time</div>
                    <div style={{ fontSize: 13, color: '#86868b', marginTop: 2 }}>
                      {period === 'daily' ? 'Hourly breakdown' : `Per ${period === 'yearly' ? 'month' : 'day'}`}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 14, fontSize: 12, color: '#86868b', paddingTop: 2 }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#30d158', display: 'inline-block' }} />
                      Productive
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#ff453a', display: 'inline-block' }} />
                      Unproductive
                    </span>
                  </div>
                </div>

                {loading ? (
                  <div style={{ height: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#c7c7cc', fontSize: 14 }}>
                    Loading…
                  </div>
                ) : scores.length === 0 ? (
                  <div style={{ height: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#c7c7cc', fontSize: 14 }}>
                    No data yet
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height={200}>
                    <BarChart data={chartScores} barSize={period === 'daily' ? 10 : 24} barGap={2}>
                      <defs>
                        <linearGradient id="gPos" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#30d158" stopOpacity={0.9} />
                          <stop offset="100%" stopColor="#30d158" stopOpacity={0.4} />
                        </linearGradient>
                        <linearGradient id="gNeg" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#ff453a" stopOpacity={0.9} />
                          <stop offset="100%" stopColor="#ff453a" stopOpacity={0.4} />
                        </linearGradient>
                      </defs>
                      <XAxis
                        dataKey="period_start"
                        tickFormatter={s => formatLabel(s, period)}
                        tick={{ fill: '#c7c7cc', fontSize: 11, fontFamily: '-apple-system, sans-serif' }}
                        axisLine={false} tickLine={false}
                        interval={period === 'daily' ? 2 : 0}
                      />
                      <YAxis hide />
                      <Tooltip content={<ScoreTooltip period={period} />} cursor={{ fill: 'rgba(0,0,0,0.03)', radius: 4 }} />
                      <Bar dataKey="total_score" radius={[5, 5, 2, 2]}>
                        {chartScores.map((e, i) => (
                          <Cell key={i} fill={e.total_score > 0 ? 'url(#gPos)' : e.total_score < 0 ? 'url(#gNeg)' : '#e5e5ea'} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>

              {/* Trend */}
              <div className="card fade-up" style={{ padding: '24px 20px 12px' }}>
                <div style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.3px', marginBottom: 4 }}>Trend</div>
                <div style={{ fontSize: 13, color: '#86868b', marginBottom: 20 }}>Cumulative score</div>
                {!loading && cumulData.length > 0 ? (
                  <ResponsiveContainer width="100%" height={200}>
                    <AreaChart data={cumulData}>
                      <defs>
                        <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#0071e3" stopOpacity={0.15} />
                          <stop offset="100%" stopColor="#0071e3" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <XAxis hide />
                      <YAxis hide />
                      <Tooltip content={<ScoreTooltip period={period} />} cursor={{ stroke: 'rgba(0,113,227,0.2)', strokeWidth: 1 }} />
                      <Area type="monotone" dataKey="cumul" stroke="#0071e3" strokeWidth={2}
                        fill="url(#areaFill)" dot={false}
                        activeDot={{ r: 4, fill: '#0071e3', strokeWidth: 0 }} />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div style={{ height: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#c7c7cc', fontSize: 14 }}>
                    {loading ? 'Loading…' : 'No data'}
                  </div>
                )}
              </div>
            </div>

            {/* Bottom row */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>

              {/* Top domains */}
              <div className="card fade-up" style={{ padding: '24px' }}>
                <div style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.3px', marginBottom: 4 }}>Most Visited</div>
                <div style={{ fontSize: 13, color: '#86868b', marginBottom: 20 }}>Top 5 domains {PERIOD_LABELS[period].toLowerCase()}</div>
                {domains.length === 0 ? (
                  <div style={{ color: '#c7c7cc', fontSize: 14, textAlign: 'center', padding: '24px 0' }}>No data yet</div>
                ) : (
                  <div>
                    {domains.map((d, i) => {
                      const maxVisits = domains[0]?.visit_count || 1;
                      const pct = Math.round((d.visit_count / maxVisits) * 100);
                      return (
                        <div key={d.domain} className="domain-row" style={{
                          display: 'flex', alignItems: 'center', gap: 12,
                          padding: '8px 6px', cursor: 'default',
                        }}>
                          <div style={{
                            width: 28, height: 28, borderRadius: 8,
                            background: '#f5f5f7',
                            border: '0.5px solid rgba(0,0,0,0.06)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            fontSize: 13, fontWeight: 600, color: '#86868b', flexShrink: 0,
                          }}>{i + 1}</div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 14, fontWeight: 500, letterSpacing: '-0.2px', marginBottom: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {d.domain}
                            </div>
                            <div style={{ height: 4, background: '#f5f5f7', borderRadius: 999, overflow: 'hidden' }}>
                              <div style={{
                                height: '100%', borderRadius: 999,
                                width: `${pct}%`,
                                background: d.label === 'productive' ? '#30d158' : d.label === 'unproductive' ? '#ff453a' : '#aeaeb2',
                                transition: 'width 0.6s ease',
                              }} />
                            </div>
                          </div>
                          <div style={{ fontSize: 13, color: '#86868b', flexShrink: 0 }}>{d.visit_count}x</div>
                          <div style={{
                            fontSize: 11, fontWeight: 500, padding: '2px 8px', borderRadius: 980,
                            background: d.label === 'productive' ? 'rgba(48,209,88,0.1)' : d.label === 'unproductive' ? 'rgba(255,69,58,0.1)' : 'rgba(0,0,0,0.05)',
                            color: d.label === 'productive' ? '#25a244' : d.label === 'unproductive' ? '#d93025' : '#86868b',
                          }}>{d.label}</div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* AI Insight */}
              <div className="card fade-up" style={{ padding: '24px', position: 'relative', overflow: 'hidden' }}>
                <div style={{
                  position: 'absolute', top: -40, right: -40, width: 160, height: 160,
                  borderRadius: '50%',
                  background: 'radial-gradient(circle, rgba(0,113,227,0.06) 0%, transparent 70%)',
                  pointerEvents: 'none',
                }} />
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                  <div style={{
                    width: 28, height: 28, borderRadius: 8,
                    background: 'linear-gradient(145deg, #0071e3, #34aadc)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 13,
                  }}>✦</div>
                  <span style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.3px' }}>Insight</span>
                </div>
                <div style={{ fontSize: 13, color: '#86868b', marginBottom: 16 }}>AI-generated summary</div>

                {insight ? (
                  <>
                    <p style={{ fontSize: 14, color: '#3a3a3c', lineHeight: 1.65, marginBottom: 20, letterSpacing: '-0.1px' }}>
                      {insight.insight}
                    </p>
                    <div style={{ display: 'flex', gap: 10, paddingTop: 16, borderTop: '0.5px solid rgba(0,0,0,0.06)' }}>
                      {[
                        { label: 'Events', val: insight.stats.total_events },
                        { label: 'Score', val: insight.stats.total_score > 0 ? `+${insight.stats.total_score}` : insight.stats.total_score },
                        { label: 'Productive', val: insight.stats.productive },
                      ].map(s => (
                        <div key={s.label} style={{
                          flex: 1, background: '#f5f5f7', borderRadius: 12,
                          padding: '10px 12px',
                          border: '0.5px solid rgba(0,0,0,0.04)',
                        }}>
                          <div style={{ fontSize: 11, color: '#86868b', marginBottom: 3, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{s.label}</div>
                          <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.5px' }}>{s.val}</div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div style={{ color: '#c7c7cc', fontSize: 14, textAlign: 'center', padding: '24px 0' }}>
                    {loading ? 'Loading…' : 'No insight available'}
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {activeNav === 'goals' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }} className="fade-up">
            {goals.length === 0 ? (
              <div className="card" style={{ padding: '48px', textAlign: 'center', gridColumn: 'span 2' }}>
                <div style={{ fontSize: 40, marginBottom: 12 }}>🎯</div>
                <div style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.3px', marginBottom: 6 }}>No goals yet</div>
                <div style={{ fontSize: 14, color: '#86868b' }}>
                  Add a goal via the API to start tracking your limits.
                </div>
                <code style={{
                  display: 'block', marginTop: 16, background: '#f5f5f7',
                  borderRadius: 10, padding: '12px 16px',
                  fontSize: 12, color: '#3a3a3c', textAlign: 'left',
                  border: '0.5px solid rgba(0,0,0,0.06)',
                }}>
                  {`POST /goals\n{ "domain": "instagram.com", "limit_minutes": 120, "label": "Instagram" }`}
                </code>
              </div>
            ) : goals.map(goal => (
              <div key={goal.id} className="card" style={{ padding: '24px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
                  <div>
                    <div style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.3px' }}>{goal.label}</div>
                    <div style={{ fontSize: 13, color: '#86868b', marginTop: 2 }}>{goal.domain}</div>
                  </div>
                  <div style={{
                    fontSize: 11, fontWeight: 600, padding: '4px 10px', borderRadius: 980,
                    background: goal.breached ? 'rgba(255,69,58,0.1)' : goal.active ? 'rgba(48,209,88,0.1)' : 'rgba(0,0,0,0.05)',
                    color: goal.breached ? '#ff453a' : goal.active ? '#30d158' : '#86868b',
                    letterSpacing: '0.02em',
                  }}>
                    {goal.breached ? 'LIMIT REACHED' : goal.active ? 'ACTIVE' : 'PAUSED'}
                  </div>
                </div>

                <div style={{ marginBottom: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#86868b', marginBottom: 6 }}>
                    <span>{Math.round(goal.used_minutes)} min used</span>
                    <span>{goal.limit_minutes} min limit</span>
                  </div>
                  <div style={{ height: 6, background: '#f5f5f7', borderRadius: 999, overflow: 'hidden', border: '0.5px solid rgba(0,0,0,0.04)' }}>
                    <div style={{
                      height: '100%', borderRadius: 999,
                      width: `${Math.min(100, goal.usage_pct)}%`,
                      background: goal.usage_pct >= 100 ? '#ff453a' : goal.usage_pct >= 80 ? '#ff9f0a' : '#30d158',
                      transition: 'width 0.8s ease',
                    }} />
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ fontSize: 28, fontWeight: 700, letterSpacing: '-1px',
                    color: goal.usage_pct >= 100 ? '#ff453a' : goal.usage_pct >= 80 ? '#ff9f0a' : '#1d1d1f' }}>
                    {goal.usage_pct}%
                  </div>
                  <div style={{ fontSize: 13, color: '#86868b' }}>
                    {goal.limit_minutes - Math.round(goal.used_minutes) > 0
                      ? `${goal.limit_minutes - Math.round(goal.used_minutes)} min remaining`
                      : 'Limit exceeded'}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {activeNav === 'focus' && (
          <div className="fade-up">
          <PeakHoursHeatmap />
        </div>
        )}
      </main>
    </div>
  );
}

// 'use client';

// import { useEffect, useState, useRef } from 'react';
// import {
//   BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell,
//   AreaChart, Area,
// } from 'recharts';
// import PeakHoursHeatmap from './components/PeakHoursHeatmap';

// const API    = 'http://127.0.0.1:8000';
// const TOKEN  = 'dev-token-123';
// const HEADERS = { 'Authorization': `Bearer ${TOKEN}` };
// const FIVE_MIN = 5 * 60 * 1000;

// type Period = 'daily' | 'weekly' | 'monthly' | 'yearly';

// interface ScoreEntry {
//   period_start: string;
//   total_score: number;
//   total_events: number;
//   productive: number;
//   unproductive: number;
//   neutral: number;
// }

// interface Insight {
//   stats: { total_events: number; productive: number; unproductive: number; total_score: number };
//   insight: string;
// }

// interface Domain {
//   domain: string;
//   visit_count: number;
//   label: string;
//   total_score: number;
//   productive: number;
//   unproductive: number;
// }

// interface Goal {
//   id: string;
//   domain: string;
//   label: string;
//   limit_minutes: number;
//   used_minutes: number;
//   usage_pct: number;
//   breached: boolean;
//   active: boolean;
// }

// interface PeakHour {
//   hour: number;
//   label: string;
//   avg_rating: number | null;
//   today_rating: number | null;
//   is_peak: boolean;
// }

// const PERIOD_LABELS: Record<Period, string> = {
//   daily: 'Today', weekly: 'This Week', monthly: 'This Month', yearly: 'This Year',
// };

// const RATING_EMOJI = ['😴', '😐', '🙂', '💪', '⚡'];

// function formatLabel(str: string, period: Period) {
//   // Normalise space-separated timestamps (some backends use "2026-06-06 18:00:00")
//   // to ISO format so all browsers parse them correctly as local time.
//   const normalised = str.replace(' ', 'T');
//   const d = new Date(normalised);
//   if (period === 'daily') return d.toLocaleTimeString([], { hour: 'numeric', hour12: true });
//   if (period === 'yearly') return d.toLocaleString('default', { month: 'short' });
//   return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
// }

// const ScoreTooltip = ({ active, payload, label, period }: any) => {
//   if (!active || !payload?.length) return null;
//   const val = payload[0].value;
//   return (
//     <div style={{
//       background: 'rgba(255,255,255,0.92)',
//       backdropFilter: 'blur(20px)',
//       border: '0.5px solid rgba(0,0,0,0.08)',
//       borderRadius: 12,
//       padding: '8px 14px',
//       fontSize: 13,
//       color: '#1d1d1f',
//       boxShadow: '0 4px 24px rgba(0,0,0,0.08)',
//     }}>
//       <div style={{ color: '#86868b', marginBottom: 2, fontSize: 11 }}>{formatLabel(label, period)}</div>
//       <div style={{ fontWeight: 600, color: val > 0 ? '#30d158' : val < 0 ? '#ff453a' : '#86868b' }}>
//         {val > 0 ? '+' : ''}{val}
//       </div>
//     </div>
//   );
// };

// export default function Dashboard() {
//   const [period, setPeriod] = useState<Period>('daily');
//   const [scores, setScores] = useState<ScoreEntry[]>([]);
//   const [insight, setInsight] = useState<Insight | null>(null);
//   const [domains, setDomains] = useState<Domain[]>([]);
//   const [goals, setGoals] = useState<Goal[]>([]);
//   const [peakHours, setPeakHours] = useState<PeakHour[]>([]);
//   const [loading, setLoading] = useState(true);
//   const [activeNav, setActiveNav] = useState<'overview' | 'goals' | 'focus'>('overview');

//   const cache = useRef<Partial<Record<Period, {
//     scores: ScoreEntry[]; insight: Insight | null; domains: Domain[]; fetchedAt: number;
//   }>>>({});

//   useEffect(() => {
//     const cached = cache.current[period];
//     if (cached && Date.now() - cached.fetchedAt < FIVE_MIN) {
//       setScores(cached.scores);
//       setInsight(cached.insight);
//       setDomains(cached.domains);
//       setLoading(false);
//       return;
//     }
//     setLoading(true);
//     Promise.all([
//       fetch(`${API}/scores?period=${period}`, { headers: HEADERS }).then(r => r.json()),
//       fetch(`${API}/insights?period=${period}`, { headers: HEADERS }).then(r => r.json()).catch(() => null),
//       fetch(`${API}/top-domains?period=${period}&limit=5`, { headers: HEADERS }).then(r => r.json()).catch(() => ({ domains: [] })),
//     ]).then(([scoresData, insightData, domainsData]) => {
//       const s = scoresData.data || [];
//       const ins = insightData;
//       const d = domainsData.domains || [];
//       cache.current[period] = { scores: s, insight: ins, domains: d, fetchedAt: Date.now() };
//       setScores(s);
//       setInsight(ins);
//       setDomains(d);
//       setLoading(false);
//     }).catch(() => setLoading(false));
//   }, [period]);

//   useEffect(() => {
//     Promise.all([
//       fetch(`${API}/goals`, { headers: HEADERS }).then(r => r.json()).catch(() => []),
//       fetch(`${API}/peak-hours`, { headers: HEADERS }).then(r => r.json()).catch(() => ({ hours: [] })),
//     ]).then(([goalsData, peakData]) => {
//       setGoals(Array.isArray(goalsData) ? goalsData : []);
//       setPeakHours(peakData.hours || []);
//     });
//   }, []);

//   const totalScore    = scores.reduce((s, e) => s + e.total_score, 0);
//   const totalProd     = scores.reduce((s, e) => s + e.productive, 0);
//   const totalUnprod   = scores.reduce((s, e) => s + e.unproductive, 0);
//   const totalEvents   = scores.reduce((s, e) => s + e.total_events, 0);
//   const prodPct       = totalEvents > 0 ? Math.round((totalProd / totalEvents) * 100) : 0;

//   // For daily view, scaffold all 24 hours so the x-axis spans midnight→11pm
//   // and gaps between recorded hours appear as zero-height bars rather than
//   // compressing all bars to the left edge.
//   const chartScores = (() => {
//     if (period !== 'daily') return scores;
//     const todayStr = (() => {
//       const n = new Date();
//       return `${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,'0')}-${String(n.getDate()).padStart(2,'0')}`;
//     })();
//     // Index existing entries by hour
//     const byHour: Record<number, ScoreEntry> = {};
//     for (const e of scores) {
//       const d = new Date(e.period_start.replace(' ', 'T'));
//       byHour[d.getHours()] = e;
//     }
//     // Build 24-slot array; future hours beyond now stay as zero so the chart
//     // ends at the current hour rather than extending into the future.
//     const currentHour = new Date().getHours();
//     return Array.from({ length: currentHour + 1 }, (_, h) => {
//       const hStr = String(h).padStart(2, '0');
//       return byHour[h] ?? {
//         period_start: `${todayStr}T${hStr}:00:00`,
//         total_score: 0, total_events: 0,
//         productive: 0, unproductive: 0, neutral: 0,
//       } as ScoreEntry;
//     });
//   })();

//   let running = 0;
//   const cumulData = chartScores.map(s => ({ ...s, cumul: (running += s.total_score) }));

//   return (
//     <div style={{
//       minHeight: '100vh',
//       background: '#f5f5f7',
//       fontFamily: '-apple-system, "SF Pro Display", "SF Pro Text", BlinkMacSystemFont, sans-serif',
//       color: '#1d1d1f',
//       WebkitFontSmoothing: 'antialiased',
//     }}>
//       <style>{`
//         @keyframes fadeUp {
//           from { opacity: 0; transform: translateY(12px); }
//           to   { opacity: 1; transform: translateY(0); }
//         }
//         .fade-up { animation: fadeUp 0.4s ease forwards; }
//         .card {
//           background: rgba(255,255,255,0.72);
//           backdrop-filter: blur(24px) saturate(180%);
//           -webkit-backdrop-filter: blur(24px) saturate(180%);
//           border: 0.5px solid rgba(0,0,0,0.06);
//           border-radius: 20px;
//           box-shadow: 0 2px 16px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.04);
//         }
//         .nav-pill {
//           padding: 7px 18px;
//           border-radius: 980px;
//           border: none;
//           cursor: pointer;
//           font-size: 13px;
//           font-weight: 500;
//           transition: all 0.2s ease;
//           font-family: inherit;
//           letter-spacing: -0.1px;
//         }
//         .period-btn {
//           padding: 5px 14px;
//           border-radius: 980px;
//           border: none;
//           cursor: pointer;
//           font-size: 12px;
//           font-weight: 500;
//           transition: all 0.18s ease;
//           font-family: inherit;
//         }
//         .goal-row:hover { background: rgba(0,0,0,0.02); border-radius: 12px; }
//         .domain-row:hover { background: rgba(0,0,0,0.02); border-radius: 10px; }
//       `}</style>

//       {/* Top nav bar */}
//       <nav style={{
//         position: 'sticky', top: 0, zIndex: 100,
//         background: 'rgba(245,245,247,0.85)',
//         backdropFilter: 'blur(20px) saturate(180%)',
//         WebkitBackdropFilter: 'blur(20px) saturate(180%)',
//         borderBottom: '0.5px solid rgba(0,0,0,0.08)',
//         padding: '0 40px',
//         height: 52,
//         display: 'flex',
//         alignItems: 'center',
//         justifyContent: 'space-between',
//       }}>
//         <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
//           <div style={{
//             width: 28, height: 28, borderRadius: 8,
//             background: 'linear-gradient(145deg, #1d1d1f, #3a3a3c)',
//             display: 'flex', alignItems: 'center', justifyContent: 'center',
//             fontSize: 14,
//           }}>⚡</div>
//           <span style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.3px' }}>Momentum</span>
//         </div>

//         <div style={{
//           display: 'flex', gap: 4,
//           background: 'rgba(0,0,0,0.06)',
//           borderRadius: 980, padding: 3,
//         }}>
//           {(['overview', 'goals', 'focus'] as const).map(tab => (
//             <button key={tab} className="nav-pill" onClick={() => setActiveNav(tab)} style={{
//               background: activeNav === tab ? '#fff' : 'transparent',
//               color: activeNav === tab ? '#1d1d1f' : '#86868b',
//               boxShadow: activeNav === tab ? '0 1px 4px rgba(0,0,0,0.1)' : 'none',
//             }}>
//               {tab === 'overview' ? 'Overview' : tab === 'goals' ? 'Goals' : 'Focus'}
//             </button>
//           ))}
//         </div>

//         <div style={{
//           display: 'flex', gap: 3,
//           background: 'rgba(0,0,0,0.06)',
//           borderRadius: 980, padding: 3,
//         }}>
//           {(['daily', 'weekly', 'monthly', 'yearly'] as Period[]).map(p => (
//             <button key={p} className="period-btn" onClick={() => setPeriod(p)} style={{
//               background: period === p ? '#fff' : 'transparent',
//               color: period === p ? '#1d1d1f' : '#86868b',
//               boxShadow: period === p ? '0 1px 4px rgba(0,0,0,0.1)' : 'none',
//               textTransform: 'capitalize',
//             }}>{p}</button>
//           ))}
//         </div>
//       </nav>

//       <main style={{ maxWidth: 1120, margin: '0 auto', padding: '32px 40px 60px' }}>

//         {/* Page title */}
//         <div className="fade-up" style={{ marginBottom: 28 }}>
//           <h1 style={{ fontSize: 34, fontWeight: 700, letterSpacing: '-0.8px', margin: 0 }}>
//             {PERIOD_LABELS[period]}
//           </h1>
//           <p style={{ color: '#86868b', fontSize: 15, margin: '4px 0 0', letterSpacing: '-0.1px' }}>
//             {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
//           </p>
//         </div>

//         {activeNav === 'overview' && (
//           <>
//             {/* Hero stats row */}
//             <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginBottom: 16 }}
//               className="fade-up">

//               {[
//                 {
//                   label: 'Productivity Score',
//                   value: `${totalScore > 0 ? '+' : ''}${totalScore}`,
//                   sub: `${prodPct}% productive`,
//                   color: totalScore > 0 ? '#30d158' : totalScore < 0 ? '#ff453a' : '#1d1d1f',
//                   accent: totalScore > 0 ? 'rgba(48,209,88,0.08)' : totalScore < 0 ? 'rgba(255,69,58,0.08)' : 'transparent',
//                 },
//                 { label: 'Productive', value: String(totalProd), sub: 'events', color: '#30d158', accent: 'rgba(48,209,88,0.06)' },
//                 { label: 'Unproductive', value: String(totalUnprod), sub: 'events', color: '#ff453a', accent: 'rgba(255,69,58,0.06)' },
//                 { label: 'Total Events', value: String(totalEvents), sub: PERIOD_LABELS[period].toLowerCase(), color: '#1d1d1f', accent: 'transparent' },
//               ].map((stat, i) => (
//                 <div key={i} className="card" style={{
//                   padding: '20px 22px',
//                   background: stat.accent !== 'transparent'
//                     ? `linear-gradient(145deg, rgba(255,255,255,0.9), ${stat.accent})`
//                     : 'rgba(255,255,255,0.72)',
//                 }}>
//                   <div style={{ fontSize: 12, color: '#86868b', fontWeight: 500, letterSpacing: '0.02em', marginBottom: 8, textTransform: 'uppercase' }}>
//                     {stat.label}
//                   </div>
//                   <div style={{ fontSize: 36, fontWeight: 700, letterSpacing: '-1.5px', color: stat.color, lineHeight: 1 }}>
//                     {loading ? '—' : stat.value}
//                   </div>
//                   <div style={{ fontSize: 12, color: '#86868b', marginTop: 6 }}>{stat.sub}</div>
//                 </div>
//               ))}
//             </div>

//             {/* Charts row */}
//             <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: 12, marginBottom: 12 }}>
//               {/* Main bar chart */}
//               <div className="card fade-up" style={{ padding: '24px 24px 12px' }}>
//                 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
//                   <div>
//                     <div style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.3px' }}>Score over time</div>
//                     <div style={{ fontSize: 13, color: '#86868b', marginTop: 2 }}>
//                       {period === 'daily' ? 'Hourly breakdown' : `Per ${period === 'yearly' ? 'month' : 'day'}`}
//                     </div>
//                   </div>
//                   <div style={{ display: 'flex', gap: 14, fontSize: 12, color: '#86868b', paddingTop: 2 }}>
//                     <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
//                       <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#30d158', display: 'inline-block' }} />
//                       Productive
//                     </span>
//                     <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
//                       <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#ff453a', display: 'inline-block' }} />
//                       Unproductive
//                     </span>
//                   </div>
//                 </div>

//                 {loading ? (
//                   <div style={{ height: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#c7c7cc', fontSize: 14 }}>
//                     Loading…
//                   </div>
//                 ) : scores.length === 0 ? (
//                   <div style={{ height: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#c7c7cc', fontSize: 14 }}>
//                     No data yet
//                   </div>
//                 ) : (
//                   <ResponsiveContainer width="100%" height={200}>
//                     <BarChart data={chartScores} barSize={period === 'daily' ? 10 : 24} barGap={2}>
//                       <defs>
//                         <linearGradient id="gPos" x1="0" y1="0" x2="0" y2="1">
//                           <stop offset="0%" stopColor="#30d158" stopOpacity={0.9} />
//                           <stop offset="100%" stopColor="#30d158" stopOpacity={0.4} />
//                         </linearGradient>
//                         <linearGradient id="gNeg" x1="0" y1="0" x2="0" y2="1">
//                           <stop offset="0%" stopColor="#ff453a" stopOpacity={0.9} />
//                           <stop offset="100%" stopColor="#ff453a" stopOpacity={0.4} />
//                         </linearGradient>
//                       </defs>
//                       <XAxis
//                         dataKey="period_start"
//                         tickFormatter={s => formatLabel(s, period)}
//                         tick={{ fill: '#c7c7cc', fontSize: 11, fontFamily: '-apple-system, sans-serif' }}
//                         axisLine={false} tickLine={false}
//                         interval={period === 'daily' ? 2 : 0}
//                       />
//                       <YAxis hide />
//                       <Tooltip content={<ScoreTooltip period={period} />} cursor={{ fill: 'rgba(0,0,0,0.03)', radius: 4 }} />
//                       <Bar dataKey="total_score" radius={[5, 5, 2, 2]}>
//                         {chartScores.map((e, i) => (
//                           <Cell key={i} fill={e.total_score > 0 ? 'url(#gPos)' : e.total_score < 0 ? 'url(#gNeg)' : '#e5e5ea'} />
//                         ))}
//                       </Bar>
//                     </BarChart>
//                   </ResponsiveContainer>
//                 )}
//               </div>

//               {/* Trend */}
//               <div className="card fade-up" style={{ padding: '24px 20px 12px' }}>
//                 <div style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.3px', marginBottom: 4 }}>Trend</div>
//                 <div style={{ fontSize: 13, color: '#86868b', marginBottom: 20 }}>Cumulative score</div>
//                 {!loading && cumulData.length > 0 ? (
//                   <ResponsiveContainer width="100%" height={200}>
//                     <AreaChart data={cumulData}>
//                       <defs>
//                         <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
//                           <stop offset="0%" stopColor="#0071e3" stopOpacity={0.15} />
//                           <stop offset="100%" stopColor="#0071e3" stopOpacity={0} />
//                         </linearGradient>
//                       </defs>
//                       <XAxis hide />
//                       <YAxis hide />
//                       <Tooltip content={<ScoreTooltip period={period} />} cursor={{ stroke: 'rgba(0,113,227,0.2)', strokeWidth: 1 }} />
//                       <Area type="monotone" dataKey="cumul" stroke="#0071e3" strokeWidth={2}
//                         fill="url(#areaFill)" dot={false}
//                         activeDot={{ r: 4, fill: '#0071e3', strokeWidth: 0 }} />
//                     </AreaChart>
//                   </ResponsiveContainer>
//                 ) : (
//                   <div style={{ height: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#c7c7cc', fontSize: 14 }}>
//                     {loading ? 'Loading…' : 'No data'}
//                   </div>
//                 )}
//               </div>
//             </div>

//             {/* Bottom row */}
//             <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>

//               {/* Top domains */}
//               <div className="card fade-up" style={{ padding: '24px' }}>
//                 <div style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.3px', marginBottom: 4 }}>Most Visited</div>
//                 <div style={{ fontSize: 13, color: '#86868b', marginBottom: 20 }}>Top 5 domains {PERIOD_LABELS[period].toLowerCase()}</div>
//                 {domains.length === 0 ? (
//                   <div style={{ color: '#c7c7cc', fontSize: 14, textAlign: 'center', padding: '24px 0' }}>No data yet</div>
//                 ) : (
//                   <div>
//                     {domains.map((d, i) => {
//                       const maxVisits = domains[0]?.visit_count || 1;
//                       const pct = Math.round((d.visit_count / maxVisits) * 100);
//                       return (
//                         <div key={d.domain} className="domain-row" style={{
//                           display: 'flex', alignItems: 'center', gap: 12,
//                           padding: '8px 6px', cursor: 'default',
//                         }}>
//                           <div style={{
//                             width: 28, height: 28, borderRadius: 8,
//                             background: '#f5f5f7',
//                             border: '0.5px solid rgba(0,0,0,0.06)',
//                             display: 'flex', alignItems: 'center', justifyContent: 'center',
//                             fontSize: 13, fontWeight: 600, color: '#86868b', flexShrink: 0,
//                           }}>{i + 1}</div>
//                           <div style={{ flex: 1, minWidth: 0 }}>
//                             <div style={{ fontSize: 14, fontWeight: 500, letterSpacing: '-0.2px', marginBottom: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
//                               {d.domain}
//                             </div>
//                             <div style={{ height: 4, background: '#f5f5f7', borderRadius: 999, overflow: 'hidden' }}>
//                               <div style={{
//                                 height: '100%', borderRadius: 999,
//                                 width: `${pct}%`,
//                                 background: d.label === 'productive' ? '#30d158' : d.label === 'unproductive' ? '#ff453a' : '#aeaeb2',
//                                 transition: 'width 0.6s ease',
//                               }} />
//                             </div>
//                           </div>
//                           <div style={{ fontSize: 13, color: '#86868b', flexShrink: 0 }}>{d.visit_count}x</div>
//                           <div style={{
//                             fontSize: 11, fontWeight: 500, padding: '2px 8px', borderRadius: 980,
//                             background: d.label === 'productive' ? 'rgba(48,209,88,0.1)' : d.label === 'unproductive' ? 'rgba(255,69,58,0.1)' : 'rgba(0,0,0,0.05)',
//                             color: d.label === 'productive' ? '#25a244' : d.label === 'unproductive' ? '#d93025' : '#86868b',
//                           }}>{d.label}</div>
//                         </div>
//                       );
//                     })}
//                   </div>
//                 )}
//               </div>

//               {/* AI Insight */}
//               <div className="card fade-up" style={{ padding: '24px', position: 'relative', overflow: 'hidden' }}>
//                 <div style={{
//                   position: 'absolute', top: -40, right: -40, width: 160, height: 160,
//                   borderRadius: '50%',
//                   background: 'radial-gradient(circle, rgba(0,113,227,0.06) 0%, transparent 70%)',
//                   pointerEvents: 'none',
//                 }} />
//                 <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
//                   <div style={{
//                     width: 28, height: 28, borderRadius: 8,
//                     background: 'linear-gradient(145deg, #0071e3, #34aadc)',
//                     display: 'flex', alignItems: 'center', justifyContent: 'center',
//                     fontSize: 13,
//                   }}>✦</div>
//                   <span style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.3px' }}>Insight</span>
//                 </div>
//                 <div style={{ fontSize: 13, color: '#86868b', marginBottom: 16 }}>AI-generated summary</div>

//                 {insight ? (
//                   <>
//                     <p style={{ fontSize: 14, color: '#3a3a3c', lineHeight: 1.65, marginBottom: 20, letterSpacing: '-0.1px' }}>
//                       {insight.insight}
//                     </p>
//                     <div style={{ display: 'flex', gap: 10, paddingTop: 16, borderTop: '0.5px solid rgba(0,0,0,0.06)' }}>
//                       {[
//                         { label: 'Events', val: insight.stats.total_events },
//                         { label: 'Score', val: insight.stats.total_score > 0 ? `+${insight.stats.total_score}` : insight.stats.total_score },
//                         { label: 'Productive', val: insight.stats.productive },
//                       ].map(s => (
//                         <div key={s.label} style={{
//                           flex: 1, background: '#f5f5f7', borderRadius: 12,
//                           padding: '10px 12px',
//                           border: '0.5px solid rgba(0,0,0,0.04)',
//                         }}>
//                           <div style={{ fontSize: 11, color: '#86868b', marginBottom: 3, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{s.label}</div>
//                           <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.5px' }}>{s.val}</div>
//                         </div>
//                       ))}
//                     </div>
//                   </>
//                 ) : (
//                   <div style={{ color: '#c7c7cc', fontSize: 14, textAlign: 'center', padding: '24px 0' }}>
//                     {loading ? 'Loading…' : 'No insight available'}
//                   </div>
//                 )}
//               </div>
//             </div>
//           </>
//         )}

//         {activeNav === 'goals' && (
//           <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }} className="fade-up">
//             {goals.length === 0 ? (
//               <div className="card" style={{ padding: '48px', textAlign: 'center', gridColumn: 'span 2' }}>
//                 <div style={{ fontSize: 40, marginBottom: 12 }}>🎯</div>
//                 <div style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.3px', marginBottom: 6 }}>No goals yet</div>
//                 <div style={{ fontSize: 14, color: '#86868b' }}>
//                   Add a goal via the API to start tracking your limits.
//                 </div>
//                 <code style={{
//                   display: 'block', marginTop: 16, background: '#f5f5f7',
//                   borderRadius: 10, padding: '12px 16px',
//                   fontSize: 12, color: '#3a3a3c', textAlign: 'left',
//                   border: '0.5px solid rgba(0,0,0,0.06)',
//                 }}>
//                   {`POST /goals\n{ "domain": "instagram.com", "limit_minutes": 120, "label": "Instagram" }`}
//                 </code>
//               </div>
//             ) : goals.map(goal => (
//               <div key={goal.id} className="card" style={{ padding: '24px' }}>
//                 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
//                   <div>
//                     <div style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.3px' }}>{goal.label}</div>
//                     <div style={{ fontSize: 13, color: '#86868b', marginTop: 2 }}>{goal.domain}</div>
//                   </div>
//                   <div style={{
//                     fontSize: 11, fontWeight: 600, padding: '4px 10px', borderRadius: 980,
//                     background: goal.breached ? 'rgba(255,69,58,0.1)' : goal.active ? 'rgba(48,209,88,0.1)' : 'rgba(0,0,0,0.05)',
//                     color: goal.breached ? '#ff453a' : goal.active ? '#30d158' : '#86868b',
//                     letterSpacing: '0.02em',
//                   }}>
//                     {goal.breached ? 'LIMIT REACHED' : goal.active ? 'ACTIVE' : 'PAUSED'}
//                   </div>
//                 </div>

//                 <div style={{ marginBottom: 12 }}>
//                   <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#86868b', marginBottom: 6 }}>
//                     <span>{Math.round(goal.used_minutes)} min used</span>
//                     <span>{goal.limit_minutes} min limit</span>
//                   </div>
//                   <div style={{ height: 6, background: '#f5f5f7', borderRadius: 999, overflow: 'hidden', border: '0.5px solid rgba(0,0,0,0.04)' }}>
//                     <div style={{
//                       height: '100%', borderRadius: 999,
//                       width: `${Math.min(100, goal.usage_pct)}%`,
//                       background: goal.usage_pct >= 100 ? '#ff453a' : goal.usage_pct >= 80 ? '#ff9f0a' : '#30d158',
//                       transition: 'width 0.8s ease',
//                     }} />
//                   </div>
//                 </div>

//                 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
//                   <div style={{ fontSize: 28, fontWeight: 700, letterSpacing: '-1px',
//                     color: goal.usage_pct >= 100 ? '#ff453a' : goal.usage_pct >= 80 ? '#ff9f0a' : '#1d1d1f' }}>
//                     {goal.usage_pct}%
//                   </div>
//                   <div style={{ fontSize: 13, color: '#86868b' }}>
//                     {goal.limit_minutes - Math.round(goal.used_minutes) > 0
//                       ? `${goal.limit_minutes - Math.round(goal.used_minutes)} min remaining`
//                       : 'Limit exceeded'}
//                   </div>
//                 </div>
//               </div>
//             ))}
//           </div>
//         )}

//         {activeNav === 'focus' && (
//           <div className="fade-up">
//           <PeakHoursHeatmap />
//         </div>
//         )}
//       </main>
//     </div>
//   );
// }

// 'use client';

// import { useEffect, useState, useRef } from 'react';
// import {
//   BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell,
//   AreaChart, Area,
// } from 'recharts';
// import PeakHoursHeatmap from './components/PeakHoursHeatmap';

// const API    = 'http://127.0.0.1:8000';
// const TOKEN  = 'dev-token-123';
// const HEADERS = { 'Authorization': `Bearer ${TOKEN}` };
// const FIVE_MIN = 5 * 60 * 1000;

// type Period = 'daily' | 'weekly' | 'monthly' | 'yearly';

// interface ScoreEntry {
//   period_start: string;
//   total_score: number;
//   total_events: number;
//   productive: number;
//   unproductive: number;
//   neutral: number;
// }

// interface Insight {
//   stats: { total_events: number; productive: number; unproductive: number; total_score: number };
//   insight: string;
// }

// interface Domain {
//   domain: string;
//   visit_count: number;
//   label: string;
//   total_score: number;
//   productive: number;
//   unproductive: number;
// }

// interface Goal {
//   id: string;
//   domain: string;
//   label: string;
//   limit_minutes: number;
//   used_minutes: number;
//   usage_pct: number;
//   breached: boolean;
//   active: boolean;
// }

// interface PeakHour {
//   hour: number;
//   label: string;
//   avg_rating: number | null;
//   today_rating: number | null;
//   is_peak: boolean;
// }

// const PERIOD_LABELS: Record<Period, string> = {
//   daily: 'Today', weekly: 'This Week', monthly: 'This Month', yearly: 'This Year',
// };

// const RATING_EMOJI = ['😴', '😐', '🙂', '💪', '⚡'];

// function formatLabel(str: string, period: Period) {
//   const d = new Date(str);
//   if (period === 'daily') return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
//   if (period === 'yearly') return d.toLocaleString('default', { month: 'short' });
//   return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
// }

// const ScoreTooltip = ({ active, payload, label, period }: any) => {
//   if (!active || !payload?.length) return null;
//   const val = payload[0].value;
//   return (
//     <div style={{
//       background: 'rgba(255,255,255,0.92)',
//       backdropFilter: 'blur(20px)',
//       border: '0.5px solid rgba(0,0,0,0.08)',
//       borderRadius: 12,
//       padding: '8px 14px',
//       fontSize: 13,
//       color: '#1d1d1f',
//       boxShadow: '0 4px 24px rgba(0,0,0,0.08)',
//     }}>
//       <div style={{ color: '#86868b', marginBottom: 2, fontSize: 11 }}>{formatLabel(label, period)}</div>
//       <div style={{ fontWeight: 600, color: val > 0 ? '#30d158' : val < 0 ? '#ff453a' : '#86868b' }}>
//         {val > 0 ? '+' : ''}{val}
//       </div>
//     </div>
//   );
// };

// export default function Dashboard() {
//   const [period, setPeriod] = useState<Period>('daily');
//   const [scores, setScores] = useState<ScoreEntry[]>([]);
//   const [insight, setInsight] = useState<Insight | null>(null);
//   const [domains, setDomains] = useState<Domain[]>([]);
//   const [goals, setGoals] = useState<Goal[]>([]);
//   const [peakHours, setPeakHours] = useState<PeakHour[]>([]);
//   const [loading, setLoading] = useState(true);
//   const [activeNav, setActiveNav] = useState<'overview' | 'goals' | 'focus'>('overview');

//   const cache = useRef<Partial<Record<Period, {
//     scores: ScoreEntry[]; insight: Insight | null; domains: Domain[]; fetchedAt: number;
//   }>>>({});

//   useEffect(() => {
//     const cached = cache.current[period];
//     if (cached && Date.now() - cached.fetchedAt < FIVE_MIN) {
//       setScores(cached.scores);
//       setInsight(cached.insight);
//       setDomains(cached.domains);
//       setLoading(false);
//       return;
//     }
//     setLoading(true);
//     Promise.all([
//       fetch(`${API}/scores?period=${period}`, { headers: HEADERS }).then(r => r.json()),
//       fetch(`${API}/insights?period=${period}`, { headers: HEADERS }).then(r => r.json()).catch(() => null),
//       fetch(`${API}/top-domains?period=${period}&limit=5`, { headers: HEADERS }).then(r => r.json()).catch(() => ({ domains: [] })),
//     ]).then(([scoresData, insightData, domainsData]) => {
//       const s = scoresData.data || [];
//       const ins = insightData;
//       const d = domainsData.domains || [];
//       cache.current[period] = { scores: s, insight: ins, domains: d, fetchedAt: Date.now() };
//       setScores(s);
//       setInsight(ins);
//       setDomains(d);
//       setLoading(false);
//     }).catch(() => setLoading(false));
//   }, [period]);

//   useEffect(() => {
//     Promise.all([
//       fetch(`${API}/goals`, { headers: HEADERS }).then(r => r.json()).catch(() => []),
//       fetch(`${API}/peak-hours`, { headers: HEADERS }).then(r => r.json()).catch(() => ({ hours: [] })),
//     ]).then(([goalsData, peakData]) => {
//       setGoals(Array.isArray(goalsData) ? goalsData : []);
//       setPeakHours(peakData.hours || []);
//     });
//   }, []);

//   const totalScore    = scores.reduce((s, e) => s + e.total_score, 0);
//   const totalProd     = scores.reduce((s, e) => s + e.productive, 0);
//   const totalUnprod   = scores.reduce((s, e) => s + e.unproductive, 0);
//   const totalEvents   = scores.reduce((s, e) => s + e.total_events, 0);
//   const prodPct       = totalEvents > 0 ? Math.round((totalProd / totalEvents) * 100) : 0;

//   let running = 0;
//   const cumulData = scores.map(s => ({ ...s, cumul: (running += s.total_score) }));

//   return (
//     <div style={{
//       minHeight: '100vh',
//       background: '#f5f5f7',
//       fontFamily: '-apple-system, "SF Pro Display", "SF Pro Text", BlinkMacSystemFont, sans-serif',
//       color: '#1d1d1f',
//       WebkitFontSmoothing: 'antialiased',
//     }}>
//       <style>{`
//         @keyframes fadeUp {
//           from { opacity: 0; transform: translateY(12px); }
//           to   { opacity: 1; transform: translateY(0); }
//         }
//         .fade-up { animation: fadeUp 0.4s ease forwards; }
//         .card {
//           background: rgba(255,255,255,0.72);
//           backdrop-filter: blur(24px) saturate(180%);
//           -webkit-backdrop-filter: blur(24px) saturate(180%);
//           border: 0.5px solid rgba(0,0,0,0.06);
//           border-radius: 20px;
//           box-shadow: 0 2px 16px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.04);
//         }
//         .nav-pill {
//           padding: 7px 18px;
//           border-radius: 980px;
//           border: none;
//           cursor: pointer;
//           font-size: 13px;
//           font-weight: 500;
//           transition: all 0.2s ease;
//           font-family: inherit;
//           letter-spacing: -0.1px;
//         }
//         .period-btn {
//           padding: 5px 14px;
//           border-radius: 980px;
//           border: none;
//           cursor: pointer;
//           font-size: 12px;
//           font-weight: 500;
//           transition: all 0.18s ease;
//           font-family: inherit;
//         }
//         .goal-row:hover { background: rgba(0,0,0,0.02); border-radius: 12px; }
//         .domain-row:hover { background: rgba(0,0,0,0.02); border-radius: 10px; }
//       `}</style>

//       {/* Top nav bar */}
//       <nav style={{
//         position: 'sticky', top: 0, zIndex: 100,
//         background: 'rgba(245,245,247,0.85)',
//         backdropFilter: 'blur(20px) saturate(180%)',
//         WebkitBackdropFilter: 'blur(20px) saturate(180%)',
//         borderBottom: '0.5px solid rgba(0,0,0,0.08)',
//         padding: '0 40px',
//         height: 52,
//         display: 'flex',
//         alignItems: 'center',
//         justifyContent: 'space-between',
//       }}>
//         <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
//           <div style={{
//             width: 28, height: 28, borderRadius: 8,
//             background: 'linear-gradient(145deg, #1d1d1f, #3a3a3c)',
//             display: 'flex', alignItems: 'center', justifyContent: 'center',
//             fontSize: 14,
//           }}>⚡</div>
//           <span style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.3px' }}>Momentum</span>
//         </div>

//         <div style={{
//           display: 'flex', gap: 4,
//           background: 'rgba(0,0,0,0.06)',
//           borderRadius: 980, padding: 3,
//         }}>
//           {(['overview', 'goals', 'focus'] as const).map(tab => (
//             <button key={tab} className="nav-pill" onClick={() => setActiveNav(tab)} style={{
//               background: activeNav === tab ? '#fff' : 'transparent',
//               color: activeNav === tab ? '#1d1d1f' : '#86868b',
//               boxShadow: activeNav === tab ? '0 1px 4px rgba(0,0,0,0.1)' : 'none',
//             }}>
//               {tab === 'overview' ? 'Overview' : tab === 'goals' ? 'Goals' : 'Focus'}
//             </button>
//           ))}
//         </div>

//         <div style={{
//           display: 'flex', gap: 3,
//           background: 'rgba(0,0,0,0.06)',
//           borderRadius: 980, padding: 3,
//         }}>
//           {(['daily', 'weekly', 'monthly', 'yearly'] as Period[]).map(p => (
//             <button key={p} className="period-btn" onClick={() => setPeriod(p)} style={{
//               background: period === p ? '#fff' : 'transparent',
//               color: period === p ? '#1d1d1f' : '#86868b',
//               boxShadow: period === p ? '0 1px 4px rgba(0,0,0,0.1)' : 'none',
//               textTransform: 'capitalize',
//             }}>{p}</button>
//           ))}
//         </div>
//       </nav>

//       <main style={{ maxWidth: 1120, margin: '0 auto', padding: '32px 40px 60px' }}>

//         {/* Page title */}
//         <div className="fade-up" style={{ marginBottom: 28 }}>
//           <h1 style={{ fontSize: 34, fontWeight: 700, letterSpacing: '-0.8px', margin: 0 }}>
//             {PERIOD_LABELS[period]}
//           </h1>
//           <p style={{ color: '#86868b', fontSize: 15, margin: '4px 0 0', letterSpacing: '-0.1px' }}>
//             {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
//           </p>
//         </div>

//         {activeNav === 'overview' && (
//           <>
//             {/* Hero stats row */}
//             <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginBottom: 16 }}
//               className="fade-up">

//               {[
//                 {
//                   label: 'Productivity Score',
//                   value: `${totalScore > 0 ? '+' : ''}${totalScore}`,
//                   sub: `${prodPct}% productive`,
//                   color: totalScore > 0 ? '#30d158' : totalScore < 0 ? '#ff453a' : '#1d1d1f',
//                   accent: totalScore > 0 ? 'rgba(48,209,88,0.08)' : totalScore < 0 ? 'rgba(255,69,58,0.08)' : 'transparent',
//                 },
//                 { label: 'Productive', value: String(totalProd), sub: 'events', color: '#30d158', accent: 'rgba(48,209,88,0.06)' },
//                 { label: 'Unproductive', value: String(totalUnprod), sub: 'events', color: '#ff453a', accent: 'rgba(255,69,58,0.06)' },
//                 { label: 'Total Events', value: String(totalEvents), sub: PERIOD_LABELS[period].toLowerCase(), color: '#1d1d1f', accent: 'transparent' },
//               ].map((stat, i) => (
//                 <div key={i} className="card" style={{
//                   padding: '20px 22px',
//                   background: stat.accent !== 'transparent'
//                     ? `linear-gradient(145deg, rgba(255,255,255,0.9), ${stat.accent})`
//                     : 'rgba(255,255,255,0.72)',
//                 }}>
//                   <div style={{ fontSize: 12, color: '#86868b', fontWeight: 500, letterSpacing: '0.02em', marginBottom: 8, textTransform: 'uppercase' }}>
//                     {stat.label}
//                   </div>
//                   <div style={{ fontSize: 36, fontWeight: 700, letterSpacing: '-1.5px', color: stat.color, lineHeight: 1 }}>
//                     {loading ? '—' : stat.value}
//                   </div>
//                   <div style={{ fontSize: 12, color: '#86868b', marginTop: 6 }}>{stat.sub}</div>
//                 </div>
//               ))}
//             </div>

//             {/* Charts row */}
//             <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: 12, marginBottom: 12 }}>
//               {/* Main bar chart */}
//               <div className="card fade-up" style={{ padding: '24px 24px 12px' }}>
//                 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
//                   <div>
//                     <div style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.3px' }}>Score over time</div>
//                     <div style={{ fontSize: 13, color: '#86868b', marginTop: 2 }}>
//                       {period === 'daily' ? 'Hourly breakdown' : `Per ${period === 'yearly' ? 'month' : 'day'}`}
//                     </div>
//                   </div>
//                   <div style={{ display: 'flex', gap: 14, fontSize: 12, color: '#86868b', paddingTop: 2 }}>
//                     <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
//                       <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#30d158', display: 'inline-block' }} />
//                       Productive
//                     </span>
//                     <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
//                       <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#ff453a', display: 'inline-block' }} />
//                       Unproductive
//                     </span>
//                   </div>
//                 </div>

//                 {loading ? (
//                   <div style={{ height: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#c7c7cc', fontSize: 14 }}>
//                     Loading…
//                   </div>
//                 ) : scores.length === 0 ? (
//                   <div style={{ height: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#c7c7cc', fontSize: 14 }}>
//                     No data yet
//                   </div>
//                 ) : (
//                   <ResponsiveContainer width="100%" height={200}>
//                     <BarChart data={scores} barSize={period === 'daily' ? 12 : 24} barGap={3}>
//                       <defs>
//                         <linearGradient id="gPos" x1="0" y1="0" x2="0" y2="1">
//                           <stop offset="0%" stopColor="#30d158" stopOpacity={0.9} />
//                           <stop offset="100%" stopColor="#30d158" stopOpacity={0.4} />
//                         </linearGradient>
//                         <linearGradient id="gNeg" x1="0" y1="0" x2="0" y2="1">
//                           <stop offset="0%" stopColor="#ff453a" stopOpacity={0.9} />
//                           <stop offset="100%" stopColor="#ff453a" stopOpacity={0.4} />
//                         </linearGradient>
//                       </defs>
//                       <XAxis
//                         dataKey="period_start"
//                         tickFormatter={s => formatLabel(s, period)}
//                         tick={{ fill: '#c7c7cc', fontSize: 11, fontFamily: '-apple-system, sans-serif' }}
//                         axisLine={false} tickLine={false}
//                         interval={period === 'daily' ? 3 : 0}
//                       />
//                       <YAxis hide />
//                       <Tooltip content={<ScoreTooltip period={period} />} cursor={{ fill: 'rgba(0,0,0,0.03)', radius: 4 }} />
//                       <Bar dataKey="total_score" radius={[5, 5, 2, 2]}>
//                         {scores.map((e, i) => (
//                           <Cell key={i} fill={e.total_score > 0 ? 'url(#gPos)' : e.total_score < 0 ? 'url(#gNeg)' : '#e5e5ea'} />
//                         ))}
//                       </Bar>
//                     </BarChart>
//                   </ResponsiveContainer>
//                 )}
//               </div>

//               {/* Trend */}
//               <div className="card fade-up" style={{ padding: '24px 20px 12px' }}>
//                 <div style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.3px', marginBottom: 4 }}>Trend</div>
//                 <div style={{ fontSize: 13, color: '#86868b', marginBottom: 20 }}>Cumulative score</div>
//                 {!loading && cumulData.length > 0 ? (
//                   <ResponsiveContainer width="100%" height={200}>
//                     <AreaChart data={cumulData}>
//                       <defs>
//                         <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
//                           <stop offset="0%" stopColor="#0071e3" stopOpacity={0.15} />
//                           <stop offset="100%" stopColor="#0071e3" stopOpacity={0} />
//                         </linearGradient>
//                       </defs>
//                       <XAxis hide />
//                       <YAxis hide />
//                       <Tooltip content={<ScoreTooltip period={period} />} cursor={{ stroke: 'rgba(0,113,227,0.2)', strokeWidth: 1 }} />
//                       <Area type="monotone" dataKey="cumul" stroke="#0071e3" strokeWidth={2}
//                         fill="url(#areaFill)" dot={false}
//                         activeDot={{ r: 4, fill: '#0071e3', strokeWidth: 0 }} />
//                     </AreaChart>
//                   </ResponsiveContainer>
//                 ) : (
//                   <div style={{ height: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#c7c7cc', fontSize: 14 }}>
//                     {loading ? 'Loading…' : 'No data'}
//                   </div>
//                 )}
//               </div>
//             </div>

//             {/* Bottom row */}
//             <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>

//               {/* Top domains */}
//               <div className="card fade-up" style={{ padding: '24px' }}>
//                 <div style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.3px', marginBottom: 4 }}>Most Visited</div>
//                 <div style={{ fontSize: 13, color: '#86868b', marginBottom: 20 }}>Top 5 domains {PERIOD_LABELS[period].toLowerCase()}</div>
//                 {domains.length === 0 ? (
//                   <div style={{ color: '#c7c7cc', fontSize: 14, textAlign: 'center', padding: '24px 0' }}>No data yet</div>
//                 ) : (
//                   <div>
//                     {domains.map((d, i) => {
//                       const maxVisits = domains[0]?.visit_count || 1;
//                       const pct = Math.round((d.visit_count / maxVisits) * 100);
//                       return (
//                         <div key={d.domain} className="domain-row" style={{
//                           display: 'flex', alignItems: 'center', gap: 12,
//                           padding: '8px 6px', cursor: 'default',
//                         }}>
//                           <div style={{
//                             width: 28, height: 28, borderRadius: 8,
//                             background: '#f5f5f7',
//                             border: '0.5px solid rgba(0,0,0,0.06)',
//                             display: 'flex', alignItems: 'center', justifyContent: 'center',
//                             fontSize: 13, fontWeight: 600, color: '#86868b', flexShrink: 0,
//                           }}>{i + 1}</div>
//                           <div style={{ flex: 1, minWidth: 0 }}>
//                             <div style={{ fontSize: 14, fontWeight: 500, letterSpacing: '-0.2px', marginBottom: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
//                               {d.domain}
//                             </div>
//                             <div style={{ height: 4, background: '#f5f5f7', borderRadius: 999, overflow: 'hidden' }}>
//                               <div style={{
//                                 height: '100%', borderRadius: 999,
//                                 width: `${pct}%`,
//                                 background: d.label === 'productive' ? '#30d158' : d.label === 'unproductive' ? '#ff453a' : '#aeaeb2',
//                                 transition: 'width 0.6s ease',
//                               }} />
//                             </div>
//                           </div>
//                           <div style={{ fontSize: 13, color: '#86868b', flexShrink: 0 }}>{d.visit_count}x</div>
//                           <div style={{
//                             fontSize: 11, fontWeight: 500, padding: '2px 8px', borderRadius: 980,
//                             background: d.label === 'productive' ? 'rgba(48,209,88,0.1)' : d.label === 'unproductive' ? 'rgba(255,69,58,0.1)' : 'rgba(0,0,0,0.05)',
//                             color: d.label === 'productive' ? '#25a244' : d.label === 'unproductive' ? '#d93025' : '#86868b',
//                           }}>{d.label}</div>
//                         </div>
//                       );
//                     })}
//                   </div>
//                 )}
//               </div>

//               {/* AI Insight */}
//               <div className="card fade-up" style={{ padding: '24px', position: 'relative', overflow: 'hidden' }}>
//                 <div style={{
//                   position: 'absolute', top: -40, right: -40, width: 160, height: 160,
//                   borderRadius: '50%',
//                   background: 'radial-gradient(circle, rgba(0,113,227,0.06) 0%, transparent 70%)',
//                   pointerEvents: 'none',
//                 }} />
//                 <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
//                   <div style={{
//                     width: 28, height: 28, borderRadius: 8,
//                     background: 'linear-gradient(145deg, #0071e3, #34aadc)',
//                     display: 'flex', alignItems: 'center', justifyContent: 'center',
//                     fontSize: 13,
//                   }}>✦</div>
//                   <span style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.3px' }}>Insight</span>
//                 </div>
//                 <div style={{ fontSize: 13, color: '#86868b', marginBottom: 16 }}>AI-generated summary</div>

//                 {insight ? (
//                   <>
//                     <p style={{ fontSize: 14, color: '#3a3a3c', lineHeight: 1.65, marginBottom: 20, letterSpacing: '-0.1px' }}>
//                       {insight.insight}
//                     </p>
//                     <div style={{ display: 'flex', gap: 10, paddingTop: 16, borderTop: '0.5px solid rgba(0,0,0,0.06)' }}>
//                       {[
//                         { label: 'Events', val: insight.stats.total_events },
//                         { label: 'Score', val: insight.stats.total_score > 0 ? `+${insight.stats.total_score}` : insight.stats.total_score },
//                         { label: 'Productive', val: insight.stats.productive },
//                       ].map(s => (
//                         <div key={s.label} style={{
//                           flex: 1, background: '#f5f5f7', borderRadius: 12,
//                           padding: '10px 12px',
//                           border: '0.5px solid rgba(0,0,0,0.04)',
//                         }}>
//                           <div style={{ fontSize: 11, color: '#86868b', marginBottom: 3, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{s.label}</div>
//                           <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.5px' }}>{s.val}</div>
//                         </div>
//                       ))}
//                     </div>
//                   </>
//                 ) : (
//                   <div style={{ color: '#c7c7cc', fontSize: 14, textAlign: 'center', padding: '24px 0' }}>
//                     {loading ? 'Loading…' : 'No insight available'}
//                   </div>
//                 )}
//               </div>
//             </div>
//           </>
//         )}

//         {activeNav === 'goals' && (
//           <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }} className="fade-up">
//             {goals.length === 0 ? (
//               <div className="card" style={{ padding: '48px', textAlign: 'center', gridColumn: 'span 2' }}>
//                 <div style={{ fontSize: 40, marginBottom: 12 }}>🎯</div>
//                 <div style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.3px', marginBottom: 6 }}>No goals yet</div>
//                 <div style={{ fontSize: 14, color: '#86868b' }}>
//                   Add a goal via the API to start tracking your limits.
//                 </div>
//                 <code style={{
//                   display: 'block', marginTop: 16, background: '#f5f5f7',
//                   borderRadius: 10, padding: '12px 16px',
//                   fontSize: 12, color: '#3a3a3c', textAlign: 'left',
//                   border: '0.5px solid rgba(0,0,0,0.06)',
//                 }}>
//                   {`POST /goals\n{ "domain": "instagram.com", "limit_minutes": 120, "label": "Instagram" }`}
//                 </code>
//               </div>
//             ) : goals.map(goal => (
//               <div key={goal.id} className="card" style={{ padding: '24px' }}>
//                 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
//                   <div>
//                     <div style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.3px' }}>{goal.label}</div>
//                     <div style={{ fontSize: 13, color: '#86868b', marginTop: 2 }}>{goal.domain}</div>
//                   </div>
//                   <div style={{
//                     fontSize: 11, fontWeight: 600, padding: '4px 10px', borderRadius: 980,
//                     background: goal.breached ? 'rgba(255,69,58,0.1)' : goal.active ? 'rgba(48,209,88,0.1)' : 'rgba(0,0,0,0.05)',
//                     color: goal.breached ? '#ff453a' : goal.active ? '#30d158' : '#86868b',
//                     letterSpacing: '0.02em',
//                   }}>
//                     {goal.breached ? 'LIMIT REACHED' : goal.active ? 'ACTIVE' : 'PAUSED'}
//                   </div>
//                 </div>

//                 <div style={{ marginBottom: 12 }}>
//                   <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#86868b', marginBottom: 6 }}>
//                     <span>{Math.round(goal.used_minutes)} min used</span>
//                     <span>{goal.limit_minutes} min limit</span>
//                   </div>
//                   <div style={{ height: 6, background: '#f5f5f7', borderRadius: 999, overflow: 'hidden', border: '0.5px solid rgba(0,0,0,0.04)' }}>
//                     <div style={{
//                       height: '100%', borderRadius: 999,
//                       width: `${Math.min(100, goal.usage_pct)}%`,
//                       background: goal.usage_pct >= 100 ? '#ff453a' : goal.usage_pct >= 80 ? '#ff9f0a' : '#30d158',
//                       transition: 'width 0.8s ease',
//                     }} />
//                   </div>
//                 </div>

//                 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
//                   <div style={{ fontSize: 28, fontWeight: 700, letterSpacing: '-1px',
//                     color: goal.usage_pct >= 100 ? '#ff453a' : goal.usage_pct >= 80 ? '#ff9f0a' : '#1d1d1f' }}>
//                     {goal.usage_pct}%
//                   </div>
//                   <div style={{ fontSize: 13, color: '#86868b' }}>
//                     {goal.limit_minutes - Math.round(goal.used_minutes) > 0
//                       ? `${goal.limit_minutes - Math.round(goal.used_minutes)} min remaining`
//                       : 'Limit exceeded'}
//                   </div>
//                 </div>
//               </div>
//             ))}
//           </div>
//         )}

//         {activeNav === 'focus' && (
//           <div className="fade-up">
//           <PeakHoursHeatmap />
//         </div>
//         )}
//       </main>
//     </div>
//   );
// }