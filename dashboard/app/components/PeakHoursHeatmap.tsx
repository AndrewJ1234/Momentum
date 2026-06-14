'use client';

import { useState, useEffect, useRef, useCallback, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const API     = 'http://127.0.0.1:8000';
const TOKEN   = 'dev-token-123';
const HEADERS = { 'Authorization': `Bearer ${TOKEN}` };

type ViewPeriod = 'weekly' | 'monthly' | 'yearly';
const DAYS: Record<ViewPeriod, number> = { weekly: 7, monthly: 30, yearly: 365 };
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const WEEKDAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const RATING_LABELS = ['Exhausted','Low energy','Okay','Focused','Peak'];
const RATING_EMOJIS = ['😴','😔','🙂','💪','⚡'];

function focusColor(rating: number): string {
  if (rating === 0) return '#ef4444';                 // Exhausted
  if (rating === 1) return '#f87171';                 // Low energy
  if (rating === 2) return 'rgba(148,163,184,0.65)';  // Okay — neutral gray
  if (rating === 3) return '#818cf8';                 // Focused
  return '#6366f1';                                   // Peak
}

// pct = productive_seconds / (productive + unproductive seconds) × 100
// 50% = equal time on productive and unproductive (natural midpoint)
function scoreToColor(pct: number): string {
  if (pct <= 0)  return 'rgba(255,255,255,0.08)'; // no data (no classified events)
  if (pct < 25)  return '#ef4444';                 // <25%: mostly unproductive
  if (pct < 45)  return '#f87171';                 // 25-45%: below balanced
  if (pct < 55)  return 'rgba(148,163,184,0.45)'; // ~50%: roughly balanced
  if (pct < 75)  return '#34d399';                 // 55-75%: productive
  return '#10b981';                                // 75%+: very productive
}

function hLabel(h: number): string {
  if (h === 0)  return '12a';
  if (h === 12) return '12p';
  return h < 12 ? `${h}a` : `${h-12}p`;
}

interface RatingEntry    { date: string; hour: number; rating: number }
interface CorrelationHour {
  hour: number; avg_rating: number | null; rating_count: number;
  productivity_pct: number | null; total_events: number;
}
interface PeakHoursData {
  prompting_enabled: boolean;
  hours: Array<{ hour: number; avg_rating: number | null; days_recorded: number; is_peak: boolean }>;
  peak_hours: number[];
}
interface PeakInsight { peak: string | null; watch: string | null; action: string | null }
interface AIInsight {
  insight: PeakInsight | null; peak_hour: number | null;
  peak_rating: number | null; hours_analyzed: number; reason?: string;
}

const PEAK_SECTIONS = [
  { key: 'peak'   as const, label: 'Peak Window', dot: '#34d399' },
  { key: 'watch'  as const, label: 'Watch Out',   dot: '#f59e0b' },
  { key: 'action' as const, label: 'Do This',     dot: '#818cf8' },
];
interface ScoreEntry {
  period_start: string; productivity_pct: number; total_events: number;
  productive: number; unproductive: number; neutral: number;
}
interface DayData {
  date: string; productivity_pct: number; productive: number; unproductive: number;
  neutral: number; total_events: number;
}

// ── Tooltips ──────────────────────────────────────────────────────────────────
function CellTooltip({ date, hour, rating, x, y, corrHour }: {
  date: string; hour: number; rating: number; x: number; y: number;
  corrHour?: CorrelationHour;
}) {
  const width = 190;
  const vw    = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh    = typeof window !== 'undefined' ? window.innerHeight : 800;
  let left    = x + 14;
  if (left + width > vw - 8) left = x - width - 14;
  let top     = y - 12;
  if (top < 8) top = y + 20;
  if (top + 130 > vh - 8) top = y - 130;
  const d     = new Date(date + 'T12:00:00');
  return (
    <div style={{
      position: 'fixed', top, left,
      zIndex: 2000, background: 'rgba(14,14,18,0.98)', backdropFilter: 'blur(16px)',
      border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12, padding: '12px 14px',
      width, boxShadow: '0 12px 48px rgba(0,0,0,0.7)', pointerEvents: 'none', fontSize: 12,
    }}>
      <div style={{ fontWeight: 600, color: '#f0f0f2', marginBottom: 6 }}>
        {d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} · {hLabel(hour)}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: corrHour ? 8 : 0 }}>
        <span style={{ fontSize: 16 }}>{RATING_EMOJIS[rating]}</span>
        <span style={{ color: focusColor(rating), fontWeight: 600 }}>{RATING_LABELS[rating]}</span>
        <span style={{ color: 'rgba(255,255,255,0.3)', marginLeft: 'auto' }}>{rating}/4</span>
      </div>
      {corrHour?.productivity_pct != null && (
        <div style={{ borderTop: '1px solid rgba(255,255,255,0.07)', paddingTop: 8, color: 'rgba(255,255,255,0.45)', fontSize: 11 }}>
          {corrHour.productivity_pct}% productive · {corrHour.total_events} events
        </div>
      )}
    </div>
  );
}

function DayTip({ day, x, y }: { day: DayData; x: number; y: number }) {
  const width = 200;
  const vw    = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh    = typeof window !== 'undefined' ? window.innerHeight : 800;
  let left    = x + 14;
  if (left + width > vw - 8) left = x - width - 14;
  let top     = y - 12;
  if (top < 8) top = y + 20;
  if (top + 110 > vh - 8) top = y - 110;
  const d = new Date(day.date + 'T12:00:00');
  return (
    <div style={{
      position: 'fixed', top, left,
      zIndex: 2000, background: 'rgba(14,14,18,0.98)', backdropFilter: 'blur(16px)',
      border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12, padding: '12px 14px',
      width, boxShadow: '0 12px 48px rgba(0,0,0,0.7)', pointerEvents: 'none', fontSize: 12,
    }}>
      <div style={{ fontWeight: 600, color: '#f0f0f2', marginBottom: 6 }}>
        {d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
      </div>
      <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
        {[{l:'Prod',v:day.productive,c:'#34d399'},{l:'Neut',v:day.neutral,c:'rgba(255,255,255,0.35)'},{l:'Unprod',v:day.unproductive,c:'#f87171'}].map(s => (
          <div key={s.l} style={{ flex: 1, background: 'rgba(255,255,255,0.05)', borderRadius: 8, padding: '6px 4px', textAlign: 'center' }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: s.c }}>{s.v}</div>
            <div style={{ fontSize: 8, color: 'rgba(255,255,255,0.3)', marginTop: 1 }}>{s.l}</div>
          </div>
        ))}
      </div>
      <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)', textAlign: 'right' }}>
        {day.productivity_pct}% productive
      </div>
    </div>
  );
}

function BarTip({ hour, x, y }: { hour: CorrelationHour; x: number; y: number }) {
  const width = 170;
  const vw    = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh    = typeof window !== 'undefined' ? window.innerHeight : 800;
  let left    = x + 14;
  if (left + width > vw - 8) left = x - width - 14;
  let top     = y - 12;
  if (top < 8) top = y + 20;
  if (top + 100 > vh - 8) top = y - 100;
  return (
    <div style={{
      position: 'fixed', top, left,
      zIndex: 2000, background: 'rgba(14,14,18,0.98)', backdropFilter: 'blur(16px)',
      border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12, padding: '12px 14px',
      width, boxShadow: '0 12px 48px rgba(0,0,0,0.7)', pointerEvents: 'none', fontSize: 12,
    }}>
      <div style={{ fontWeight: 600, color: '#f0f0f2', marginBottom: 8 }}>{hLabel(hour.hour)}</div>
      {hour.avg_rating != null && (
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
          <span style={{ color: 'rgba(255,255,255,0.4)' }}>Focus</span>
          <span style={{ color: '#6366f1', fontWeight: 600 }}>{RATING_EMOJIS[Math.min(4, Math.round(hour.avg_rating))]} {hour.avg_rating.toFixed(1)}/4</span>
        </div>
      )}
      {hour.productivity_pct != null && (
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
          <span style={{ color: 'rgba(255,255,255,0.4)' }}>Productivity</span>
          <span style={{ color: '#34d399', fontWeight: 600 }}>{hour.productivity_pct}%</span>
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span style={{ color: 'rgba(255,255,255,0.4)' }}>Events</span>
        <span style={{ color: 'rgba(255,255,255,0.6)' }}>{hour.total_events}</span>
      </div>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────
export default function PeakHoursHeatmap() {
  const [view, setView]           = useState<ViewPeriod>('weekly');
  const [history, setHistory]     = useState<RatingEntry[]>([]);
  const [peakData, setPeakData]   = useState<PeakHoursData | null>(null);
  const [corr, setCorr]           = useState<CorrelationHour[]>([]);
  const [aiData, setAiData]       = useState<AIInsight | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [scores, setScores]       = useState<ScoreEntry[]>([]);
  const [loading, setLoading]     = useState(true);
  const [toggling, setToggling]   = useState(false);
  const [cellTip, setCellTip]     = useState<{ date: string; hour: number; rating: number; x: number; y: number } | null>(null);
  const [dayTip, setDayTip]       = useState<{ day: DayData; x: number; y: number } | null>(null);
  const [barTip, setBarTip]       = useState<{ hour: CorrelationHour; x: number; y: number } | null>(null);
  const hideTimer                 = useRef<ReturnType<typeof setTimeout> | null>(null);

  const startHide  = () => { hideTimer.current = setTimeout(() => setDayTip(null), 80); };
  const cancelHide = () => { if (hideTimer.current) clearTimeout(hideTimer.current); };

  // Tooltips render into document.body so position:fixed is viewport-relative,
  // unaffected by transformed ancestors (e.g. the .fade-up wrapper).
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- client-only flag for SSR-safe portals
  useEffect(() => { setMounted(true); }, []);
  const portal = (node: ReactNode) => (mounted ? createPortal(node, document.body) : null);

  // Logical day starts at 4am — before 4am still counts as the previous day.
  const _now  = new Date();
  const _logical = new Date(_now);
  if (_now.getHours() < 4) _logical.setDate(_logical.getDate() - 1);
  const today = `${_logical.getFullYear()}-${String(_logical.getMonth()+1).padStart(2,'0')}-${String(_logical.getDate()).padStart(2,'0')}`;

  const fetchAll = useCallback(async (v: ViewPeriod) => {
    setLoading(true);
    try {
      const [histRes, peakRes, corrRes, dailyRes] = await Promise.all([
        fetch(`${API}/peak-hours/history?days=${DAYS[v]}`, { headers: HEADERS }),
        fetch(`${API}/peak-hours`, { headers: HEADERS }),
        fetch(`${API}/peak-hours/correlation?days=${DAYS[v]}`, { headers: HEADERS }),
        fetch(`${API}/scores/daily?days=${DAYS[v]}`, { headers: HEADERS }),
      ]);
      const [h, p, c, d] = await Promise.all([histRes.json(), peakRes.json(), corrRes.json(), dailyRes.json()]);
      setHistory(h.ratings || []);
      setPeakData(p);
      setCorr(c.hours || []);
      setScores(d.data || []);
    } catch {}
    setLoading(false);
  }, []);

  const fetchAI = useCallback(async (v: ViewPeriod) => {
    setAiLoading(true);
    try {
      const res  = await fetch(`${API}/peak-hours/ai-insights?days=${DAYS[v]}`, { headers: HEADERS });
      setAiData(await res.json());
    } catch { setAiData(null); }
    setAiLoading(false);
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on view change
  useEffect(() => { fetchAll(view); fetchAI(view); }, [view, fetchAll, fetchAI]);

  async function handleToggle() {
    if (!peakData) return;
    setToggling(true);
    try {
      await fetch(`${API}/peak-hours/settings`, {
        method: 'PATCH', headers: { ...HEADERS, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompting_enabled: !peakData.prompting_enabled }),
      });
      await fetchAll(view);
    } catch {}
    setToggling(false);
  }

  // ── Focus heatmap data ────────────────────────────────────────────────────
  // Active hours: only hours that appear in the data
  const activeHours = [...new Set(history.map(r => r.hour))].sort((a, b) => a - b);
  // Dates sorted
  const dates = [...new Set(history.map(r => r.date))].sort();
  const ratingMap: Record<string, number> = {};
  history.forEach(r => { ratingMap[`${r.date}-${r.hour}`] = r.rating; });
  const corrMap: Record<number, CorrelationHour> = {};
  corr.forEach(h => { corrMap[h.hour] = h; });
  const peakSet = new Set(peakData?.peak_hours ?? []);

  // ── Activity heatmap data ─────────────────────────────────────────────────
  const dayMap: Record<string, DayData> = {};
  for (const e of scores) {
    const date = e.period_start.slice(0, 10);
    dayMap[date] = { date, productivity_pct: e.productivity_pct ?? 0, productive: e.productive, unproductive: e.unproductive, neutral: e.neutral, total_events: e.total_events };
  }
  const allDays = Object.values(dayMap).sort((a, b) => a.date.localeCompare(b.date));

  // Weeks grid for activity heatmap
  const firstDate   = allDays.length > 0 ? new Date(allDays[0].date + 'T12:00:00') : new Date();
  const firstSunday = new Date(firstDate);
  firstSunday.setDate(firstDate.getDate() - firstDate.getDay());
  const todayDate        = new Date(today + 'T12:00:00');
  const lastDateFromData = allDays.length > 0 ? new Date(allDays[allDays.length-1].date + 'T12:00:00') : todayDate;
  const lastDate         = lastDateFromData > todayDate ? lastDateFromData : todayDate;
  const weeks: Array<Array<string | null>> = [];
  const cur = new Date(firstSunday);
  while (cur <= lastDate) {
    const week: Array<string | null> = [];
    for (let d = 0; d < 7; d++) {
      const y = cur.getFullYear(), m = String(cur.getMonth()+1).padStart(2,'0'), dd = String(cur.getDate()).padStart(2,'0');
      week.push(`${y}-${m}-${dd}`);
      cur.setDate(cur.getDate() + 1);
    }
    weeks.push(week);
  }
  // Month labels
  const monthLabels: Array<{ month: string; col: number }> = [];
  const seenM = new Set<number>();
  weeks.forEach((week, col) => {
    week.forEach(date => {
      if (!date) return;
      const d = new Date(date + 'T12:00:00');
      if (d.getDate() === 1) { const m = d.getMonth(); if (!seenM.has(m)) { seenM.add(m); monthLabels.push({ month: MONTHS[m], col }); } }
    });
  });
  if (monthLabels.length === 0 && weeks.length > 0) {
    const fd = weeks[0].find(d => d !== null);
    if (fd) monthLabels.push({ month: MONTHS[new Date(fd + 'T12:00:00').getMonth()], col: 0 });
  }
  const ACT_CELL = view === 'yearly' ? 13 : view === 'monthly' ? 17 : 22;
  const ACT_GAP  = view === 'yearly' ? 2  : view === 'monthly' ? 3  : 4;

  // ── Period selector (shared) ──────────────────────────────────────────────
  const periodPicker = (
    <div style={{ display: 'flex', gap: 2, background: 'rgba(255,255,255,0.05)', borderRadius: 8, padding: 3 }}>
      {(['weekly','monthly','yearly'] as ViewPeriod[]).map(v => (
        <button key={v} onClick={() => setView(v)} style={{
          padding: '4px 12px', borderRadius: 6, border: 'none', cursor: 'pointer',
          fontSize: 12, fontWeight: 500, fontFamily: 'inherit',
          background: view === v ? 'rgba(255,255,255,0.12)' : 'transparent',
          color: view === v ? '#f0f0f2' : 'rgba(255,255,255,0.35)',
          textTransform: 'capitalize', transition: 'all 0.15s',
        }}>{v}</button>
      ))}
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {cellTip && portal(<CellTooltip {...cellTip} corrHour={corrMap[cellTip.hour]} />)}
      {dayTip  && portal(<DayTip day={dayTip.day} x={dayTip.x} y={dayTip.y} />)}
      {barTip  && portal(<BarTip hour={barTip.hour} x={barTip.x} y={barTip.y} />)}

      {/* ── 1. Focus Heatmap (horizontal: days = rows, hours = columns) ───── */}
      <div className="card" style={{ padding: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.3px', color: '#f0f0f2' }}>Focus Heatmap</div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.3)', marginTop: 3 }}>
              Self-reported focus · each row is a day · hover a cell
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {periodPicker}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.3)' }}>Prompts</span>
              <button onClick={handleToggle} disabled={toggling} style={{
                width: 40, height: 22, borderRadius: 999, border: 'none', cursor: 'pointer',
                background: peakData?.prompting_enabled ? '#6366f1' : 'rgba(255,255,255,0.12)',
                position: 'relative', transition: 'background 0.2s',
              }}>
                <div style={{
                  position: 'absolute', top: 2,
                  left: peakData?.prompting_enabled ? 20 : 2,
                  width: 18, height: 18, borderRadius: '50%',
                  background: '#fff', boxShadow: '0 1px 4px rgba(0,0,0,0.3)',
                  transition: 'left 0.2s',
                }} />
              </button>
            </div>
          </div>
        </div>

        {loading ? (
          <div style={{ height: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'rgba(255,255,255,0.15)', fontSize: 13 }}>Loading…</div>
        ) : history.length === 0 ? (
          <div style={{ height: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 28 }}>📊</div>
            <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.2)' }}>No focus ratings yet</div>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.12)' }}>Click the ⚡ extension icon → &ldquo;Show focus rating overlay&rdquo;</div>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <div style={{ display: 'inline-block', minWidth: 'max-content' }}>

              {/* Hour labels (top) */}
              <div style={{ display: 'flex', marginLeft: 52, marginBottom: 4, gap: 3 }}>
                {activeHours.map(h => (
                  <div key={h} style={{
                    width: 22, textAlign: 'center', fontSize: 9,
                    color: peakSet.has(h) ? '#6366f1' : 'rgba(255,255,255,0.2)',
                    fontWeight: peakSet.has(h) ? 700 : 400,
                    fontVariantNumeric: 'tabular-nums',
                  }}>
                    {hLabel(h)}
                  </div>
                ))}
              </div>

              {/* Rows: one per day */}
              {dates.map(date => {
                const d       = new Date(date + 'T12:00:00');
                const dayLabel = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
                return (
                  <div key={date} style={{ display: 'flex', alignItems: 'center', gap: 3, marginBottom: 3 }}>
                    {/* Day label */}
                    <div style={{ width: 48, fontSize: 10, color: 'rgba(255,255,255,0.25)', textAlign: 'right', paddingRight: 6, whiteSpace: 'nowrap', flexShrink: 0 }}>
                      {dayLabel.split(',')[0]}
                    </div>
                    {/* Cells */}
                    {activeHours.map(h => {
                      const key    = `${date}-${h}`;
                      const rating = ratingMap[key];
                      const isPeak = peakSet.has(h);
                      return (
                        <div
                          key={h}
                          onMouseEnter={rating !== undefined ? e => setCellTip({ date, hour: h, rating, x: e.clientX, y: e.clientY }) : undefined}
                          onMouseMove={rating !== undefined ? e => setCellTip(p => p ? { ...p, x: e.clientX, y: e.clientY } : null) : undefined}
                          onMouseLeave={() => setCellTip(null)}
                          style={{
                            width: 22, height: 18, borderRadius: 4,
                            background: rating !== undefined ? focusColor(rating) : 'rgba(255,255,255,0.04)',
                            border: isPeak && rating !== undefined && rating >= 3
                              ? '1px solid rgba(99,102,241,0.5)'
                              : '1px solid rgba(255,255,255,0.04)',
                            cursor: rating !== undefined ? 'pointer' : 'default',
                            transition: 'transform 0.1s',
                            transform: cellTip?.date === date && cellTip?.hour === h ? 'scale(1.3)' : 'scale(1)',
                            flexShrink: 0,
                          }}
                        />
                      );
                    })}
                  </div>
                );
              })}

              {/* Legend */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: 10, marginLeft: 52, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'rgba(255,255,255,0.25)' }}>
                  <div style={{ width: 12, height: 12, borderRadius: 3, background: 'rgba(248,113,113,0.7)' }} /> Low focus
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'rgba(255,255,255,0.25)' }}>
                  <div style={{ width: 12, height: 12, borderRadius: 3, background: 'rgba(255,255,255,0.06)' }} /> Okay
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'rgba(255,255,255,0.25)' }}>
                  <div style={{ width: 12, height: 12, borderRadius: 3, background: '#6366f1' }} /> Peak focus
                </div>
                {peakSet.size > 0 && (
                  <div style={{ fontSize: 11, color: '#6366f1', marginLeft: 'auto' }}>
                    ⚡ {[...peakSet].sort((a,b)=>a-b).map(hLabel).join('  ')}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── 2. Correlation + AI ───────────────────────────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, alignItems: 'stretch' }}>

        {/* Correlation */}
        <div className="card" style={{ padding: '24px', display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.3px', color: '#f0f0f2', marginBottom: 3 }}>Correlation</div>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.3)', marginBottom: 20 }}>Focus rating vs productivity by hour</div>

          {loading || corr.filter(h => h.avg_rating != null || h.productivity_pct != null).length === 0 ? (
            <div style={{ flex: 1, minHeight: 120, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'rgba(255,255,255,0.15)', fontSize: 13 }}>
              {loading ? 'Loading…' : 'No data yet'}
            </div>
          ) : (
            <>
              {/* Chart grows to fill the card so it stays balanced with the AI panel beside it */}
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, flex: 1, minHeight: 150 }}>
                {corr.map(h => {
                  const has = h.avg_rating != null || h.productivity_pct != null;
                  if (!has) return <div key={h.hour} style={{ flex: 1 }} />;
                  const isPeak = peakSet.has(h.hour);
                  // Percentage of the (now taller) container; each metric caps at ~46% so the
                  // stacked focus + productivity bars never overflow.
                  const fH = h.avg_rating     != null ? Math.max(5, Math.round((h.avg_rating / 4) * 46)) : 0;
                  const pH = h.productivity_pct != null ? Math.max(5, Math.round((h.productivity_pct / 100) * 46)) : 0;
                  return (
                    <div key={h.hour} style={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', gap: 2, cursor: 'pointer' }}
                      onMouseEnter={e => setBarTip({ hour: h, x: e.clientX, y: e.clientY })}
                      onMouseMove={e => setBarTip(p => p ? { ...p, x: e.clientX, y: e.clientY } : null)}
                      onMouseLeave={() => setBarTip(null)}>
                      {h.avg_rating != null && <div style={{ height: `${fH}%`, background: isPeak ? '#6366f1' : 'rgba(99,102,241,0.35)', borderRadius: '3px 3px 0 0', transition: 'height 0.3s' }} />}
                      {h.productivity_pct != null && <div style={{ height: `${pH}%`, background: isPeak ? '#34d399' : 'rgba(52,211,153,0.3)', borderRadius: '3px 3px 0 0', transition: 'height 0.3s' }} />}
                    </div>
                  );
                })}
              </div>
              <div style={{ display: 'flex', gap: 2, marginTop: 4 }}>
                {corr.map(h => (
                  <div key={h.hour} style={{ flex: 1, textAlign: 'center', fontSize: 8, color: peakSet.has(h.hour) ? '#6366f1' : 'rgba(255,255,255,0.15)', fontVariantNumeric: 'tabular-nums' }}>
                    {h.hour % 4 === 0 ? hLabel(h.hour) : ''}
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 14, marginTop: 12 }}>
                {[{c:'#6366f1',l:'Focus rating'},{c:'#34d399',l:'Productivity %'}].map(x => (
                  <div key={x.l} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'rgba(255,255,255,0.35)' }}>
                    <div style={{ width: 10, height: 10, borderRadius: 2, background: x.c }} />{x.l}
                  </div>
                ))}
                <div style={{ marginLeft: 'auto', fontSize: 11, color: 'rgba(255,255,255,0.2)' }}>brighter = peak</div>
              </div>
            </>
          )}
        </div>

        {/* AI Insights */}
        <div className="card" style={{ padding: '24px', position: 'relative', overflow: 'hidden' }}>
          <div style={{ position: 'absolute', top: -40, right: -40, width: 160, height: 160, borderRadius: '50%', background: 'radial-gradient(circle, rgba(99,102,241,0.08) 0%, transparent 70%)', pointerEvents: 'none' }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3 }}>
            <div style={{ width: 26, height: 26, borderRadius: 7, background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12 }}>✦</div>
            <span style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.3px', color: '#f0f0f2' }}>Peak Hours Analysis</span>
          </div>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.3)', marginBottom: 16 }}>AI-powered · backed by your data</div>

          {aiLoading ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '20px 0' }}>
              <div style={{ position: 'relative', width: 24, height: 24 }}>
                <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: '2px solid rgba(255,255,255,0.06)' }} />
                <div className="spin-arc" style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: '2px solid transparent', borderTopColor: '#6366f1', borderRightColor: 'rgba(99,102,241,0.3)' }} />
              </div>
              <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.25)' }}>Analyzing your patterns…</div>
            </div>
          ) : aiData?.insight && (aiData.insight.peak || aiData.insight.watch || aiData.insight.action) ? (
            <>
              {aiData.peak_hour != null && (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'rgba(99,102,241,0.12)', border: '1px solid rgba(99,102,241,0.25)', borderRadius: 8, padding: '5px 10px', marginBottom: 14 }}>
                  <span style={{ fontSize: 14 }}>⚡</span>
                  <span style={{ fontSize: 12, fontWeight: 600, color: '#6366f1' }}>
                    Peak: {hLabel(aiData.peak_hour)} · {aiData.peak_rating?.toFixed(1)}/4
                  </span>
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {PEAK_SECTIONS.filter(s => aiData.insight![s.key]).map(s => (
                  <div key={s.key} style={{
                    background: '#0e0e0f', border: '0.5px solid rgba(255,255,255,0.08)',
                    borderRadius: 10, padding: '11px 13px',
                    display: 'flex', flexDirection: 'column', gap: 6,
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      <span style={{ width: 6, height: 6, borderRadius: '50%', background: s.dot, flexShrink: 0 }} />
                      <span style={{ fontSize: 10, fontWeight: 600, color: s.dot, letterSpacing: '0.1em', textTransform: 'uppercase' }}>{s.label}</span>
                    </div>
                    <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.7)', lineHeight: 1.6, margin: 0 }}>{aiData.insight![s.key]}</p>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid rgba(255,255,255,0.06)', fontSize: 11, color: 'rgba(255,255,255,0.2)' }}>
                {aiData.hours_analyzed} hours · {DAYS[view]}-day window
              </div>
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '20px 0' }}>
              <div style={{ fontSize: 32, opacity: 0.2 }}>✦</div>
              <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.2)' }}>
                {aiData?.reason === 'no_data' ? 'Not enough data yet' : 'Start Ollama to enable AI insights'}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── 3. Activity Heatmap (GitHub-style daily productivity) ─────────── */}
      <div className="card" style={{ padding: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.3px', color: '#f0f0f2' }}>Activity Heatmap</div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.3)', marginTop: 3 }}>Productivity score by day · hover to see breakdown</div>
          </div>
          {periodPicker}
        </div>

        {loading ? (
          <div style={{ height: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'rgba(255,255,255,0.15)', fontSize: 13 }}>Loading…</div>
        ) : weeks.length === 0 ? (
          <div style={{ height: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'rgba(255,255,255,0.15)', fontSize: 13 }}>No data yet</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <div style={{ display: 'inline-block', minWidth: 'max-content' }}>

              {view !== 'weekly' && (
                <div style={{ display: 'flex', marginLeft: 28, marginBottom: 4 }}>
                  {monthLabels.map(({ month, col }, i) => (
                    <div key={`${month}-${col}`} style={{
                      position: 'relative',
                      marginLeft: i === 0 ? col * (ACT_CELL + ACT_GAP) : (col - monthLabels[i-1].col) * (ACT_CELL + ACT_GAP) - (ACT_CELL + ACT_GAP),
                      fontSize: 10, color: 'rgba(255,255,255,0.25)', whiteSpace: 'nowrap', fontWeight: 500,
                    }}>{month}</div>
                  ))}
                </div>
              )}

              <div style={{ display: 'flex', gap: 4 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: ACT_GAP }}>
                  {WEEKDAYS.map(wd => (
                    <div key={wd} style={{ height: ACT_CELL, fontSize: 9, color: 'rgba(255,255,255,0.2)', display: 'flex', alignItems: 'center', width: 24, justifyContent: 'flex-end', paddingRight: 4 }}>{wd}</div>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: ACT_GAP }}>
                  {weeks.map((week, wi) => (
                    <div key={wi} style={{ display: 'flex', flexDirection: 'column', gap: ACT_GAP }}>
                      {week.map((date, di) => {
                        const day      = date ? dayMap[date] : null;
                        const isToday  = date === today;
                        const isFuture = date ? date > today : false;
                        return (
                          <div key={di}
                            onMouseEnter={day ? e => { cancelHide(); setDayTip({ day, x: e.clientX, y: e.clientY }); } : undefined}
                            onMouseMove={day ? e => { cancelHide(); setDayTip(p => p ? { ...p, x: e.clientX, y: e.clientY } : { day, x: e.clientX, y: e.clientY }); } : undefined}
                            onMouseLeave={day ? startHide : undefined}
                            style={{
                              width: ACT_CELL, height: ACT_CELL, borderRadius: view === 'yearly' ? 2 : 3,
                              background: isFuture || !date ? 'transparent' : day ? scoreToColor(day.productivity_pct) : 'rgba(255,255,255,0.04)',
                              border: isToday ? '1.5px solid #6366f1' : '1px solid rgba(255,255,255,0.04)',
                              cursor: day ? 'pointer' : 'default',
                              transform: dayTip?.day.date === date ? 'scale(1.35)' : 'scale(1)',
                              transition: 'transform 0.1s', boxSizing: 'border-box',
                            }}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: 14, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'rgba(255,255,255,0.3)' }}>
                  <div style={{ width: 11, height: 11, borderRadius: 2, background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.1)' }} /> No data
                </div>
                {[
                  { color: '#ef4444', label: '<25% prod' },
                  { color: '#f87171', label: '25–45%' },
                  { color: 'rgba(148,163,184,0.45)', label: '~50%' },
                  { color: '#34d399', label: '55–75%' },
                  { color: '#10b981', label: '>75% prod' },
                ].map(({ color, label }) => (
                  <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'rgba(255,255,255,0.25)' }}>
                    <div style={{ width: 11, height: 11, borderRadius: 2, background: color }} />
                    {label}
                  </div>
                ))}
                <div style={{ marginLeft: 'auto', fontSize: 11, color: 'rgba(255,255,255,0.25)' }}>{allDays.length} day{allDays.length !== 1 ? 's' : ''} tracked</div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
