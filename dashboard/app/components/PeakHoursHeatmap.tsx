'use client';

import { useState, useEffect, useRef, useCallback } from 'react';

const API     = 'http://127.0.0.1:8000';
const TOKEN   = 'dev-token-123';
const HEADERS = { 'Authorization': `Bearer ${TOKEN}` };

type ViewPeriod = 'weekly' | 'monthly' | 'yearly';

interface ScoreEntry {
  period_start: string;
  total_score: number;
  total_events: number;
  productive: number;
  unproductive: number;
  neutral: number;
}

interface PeakHoursData {
  prompting_enabled: boolean;
  hours: Array<{
    hour: number;
    label: string;
    today_rating: number | null;
    avg_rating: number | null;
    days_recorded: number;
    is_peak: boolean;
  }>;
  peak_hours: number[];
}

interface DayData {
  date: string;
  score: number;
  productive: number;
  unproductive: number;
  neutral: number;
  total_events: number;
}

const RATINGS = [
  { value: 0, emoji: '😴', label: 'Exhausted',  color: '#c7c7cc' },
  { value: 1, emoji: '😐', label: 'Low energy', color: '#aeaeb2' },
  { value: 2, emoji: '🙂', label: 'Okay',       color: '#ffd60a' },
  { value: 3, emoji: '💪', label: 'Focused',    color: '#30d158' },
  { value: 4, emoji: '⚡', label: 'Peak',       color: '#0071e3' },
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS   = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS: Record<ViewPeriod, number> = {
  weekly: 7, monthly: 30, yearly: 365,
};

function scoreToColor(score: number, maxScore: number, minScore: number): string {
  if (score === 0) return '#e5e5ea';
  if (score > 0) {
    const norm   = Math.max(0, Math.min(1, score / maxScore));
    const greens = ['#d4f4d4', '#9be99b', '#4dc74d', '#28a428', '#1a6b1a'];
    return greens[Math.min(Math.floor(norm * greens.length), greens.length - 1)];
  }
  const norm = Math.max(0, Math.min(1, Math.abs(score) / Math.abs(minScore)));
  const reds  = ['#ffd5d5', '#ffaaaa', '#ff6b6b', '#e83333', '#b81c1c'];
  return reds[Math.min(Math.floor(norm * reds.length), reds.length - 1)];
}

interface TooltipProps {
  day: DayData;
  rect: DOMRect;
  onClose: () => void;
  todayRating: number | null;
  isToday: boolean;
  onRate: (rating: number) => void;
}

function Tooltip({ day, rect, onClose, onMouseEnter, onMouseLeave, todayRating, isToday, onRate }: TooltipProps & {
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}) {
  const tooltipWidth = isToday ? 240 : 220;
  const vw           = window.innerWidth;
  let   left         = rect.left + rect.width / 2;
  if (left - tooltipWidth / 2 < 8)      left = tooltipWidth / 2 + 8;
  if (left + tooltipWidth / 2 > vw - 8) left = vw - tooltipWidth / 2 - 8;

  // Position above the cell so it never overlaps adjacent cells
  const ARROW = 6;
  const top   = rect.top - ARROW;

  const d       = new Date(day.date + 'T12:00:00');
  const dateStr = d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

  return (
    <div
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{
        position: 'fixed',
        top,
        left,
        transform: 'translateX(-50%) translateY(-100%)',
        zIndex: 2000,
        background: 'rgba(255,255,255,0.97)',
        backdropFilter: 'blur(20px)',
        border: '0.5px solid rgba(0,0,0,0.1)',
        borderRadius: 14,
        padding: '12px 14px',
        boxShadow: '0 8px 40px rgba(0,0,0,0.14)',
        width: tooltipWidth,
        fontFamily: '-apple-system, "SF Pro Text", sans-serif',
        pointerEvents: isToday ? 'auto' : 'none',
        animation: 'tooltipIn 0.12s ease',
      }}
    >
      {/* Arrow pointing down toward the cell */}
      <div style={{
        position: 'absolute', bottom: -5, left: '50%',
        transform: 'translateX(-50%) rotate(45deg)',
        width: 10, height: 10,
        background: 'rgba(255,255,255,0.97)',
        border: '0.5px solid rgba(0,0,0,0.1)',
        borderTop: 'none', borderLeft: 'none',
        borderRadius: '0 0 2px 0',
      }} />

      <div style={{ fontSize: 12, fontWeight: 600, color: '#1d1d1f', marginBottom: 2 }}>{dateStr}</div>
      <div style={{ fontSize: 11, color: '#86868b', marginBottom: 10 }}>
        {day.total_events} events · score {day.score > 0 ? '+' : ''}{day.score}
      </div>

      <div style={{ display: 'flex', gap: 5, marginBottom: isToday ? 12 : 0 }}>
        {[
          { label: 'Productive',   val: day.productive,   color: '#30d158' },
          { label: 'Neutral',      val: day.neutral,      color: '#86868b' },
          { label: 'Unproductive', val: day.unproductive, color: '#ff453a' },
        ].map(s => (
          <div key={s.label} style={{
            flex: 1, background: '#f5f5f7', borderRadius: 9,
            padding: '6px 6px', textAlign: 'center',
          }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: s.color }}>{s.val}</div>
            <div style={{ fontSize: 8, color: '#86868b', marginTop: 1 }}>{s.label}</div>
          </div>
        ))}
      </div>

      {isToday && (
        <>
          <div style={{ fontSize: 10, color: '#86868b', marginBottom: 6 }}>Rate your focus today:</div>
          <div style={{ display: 'flex', gap: 4 }}>
            {RATINGS.map(r => (
              <button
                key={r.value}
                onClick={() => { onRate(r.value); onClose(); }}
                title={r.label}
                style={{
                  flex: 1, padding: '6px 0', borderRadius: 8,
                  border: todayRating === r.value ? `1.5px solid ${r.color}` : '0.5px solid rgba(0,0,0,0.08)',
                  background: todayRating === r.value ? `${r.color}18` : '#f5f5f7',
                  cursor: 'pointer', fontSize: 14,
                  display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1,
                  transition: 'all 0.12s',
                }}
              >
                <span>{r.emoji}</span>
                <span style={{ fontSize: 7, color: '#86868b' }}>{r.label}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export default function PeakHoursHeatmap() {
  const [view, setView]           = useState<ViewPeriod>('yearly');
  const [scores, setScores]       = useState<ScoreEntry[]>([]);
  const [peakData, setPeakData]   = useState<PeakHoursData | null>(null);
  const [loading, setLoading]     = useState(true);
  const [toggling, setToggling]   = useState(false);
  const [tooltip, setTooltip]     = useState<{ day: DayData; rect: DOMRect } | null>(null);
  const hideTimer                 = useRef<ReturnType<typeof setTimeout> | null>(null);

  const startHide = () => {
    hideTimer.current = setTimeout(() => setTooltip(null), 120);
  };
  const cancelHide = () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
  };

  // Use local date (not UTC) so "today" matches the local calendar day
  const _now     = new Date();
  const today    = `${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, '0')}-${String(_now.getDate()).padStart(2, '0')}`;
  const todayHour = new Date().getHours();

  const fetchAll = useCallback(async (v: ViewPeriod) => {
    setLoading(true);
    try {
      const [dailyRes, peakRes] = await Promise.all([
        fetch(`${API}/scores/daily?days=${DAYS[v]}`, { headers: HEADERS }),
        fetch(`${API}/peak-hours`, { headers: HEADERS }),
      ]);
      const [dailyJson, peakJson] = await Promise.all([
        dailyRes.json(),
        peakRes.json(),
      ]);
      // /scores/daily returns pre-aggregated daily rows — use these directly for the heatmap
      setScores(dailyJson.data || []);
      setPeakData(peakJson);
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => { fetchAll(view); }, [view, fetchAll]);

  // Build dayMap from /scores/daily which already returns one row per date.
  // Use the first 10 chars of period_start as the date key directly — avoids
  // UTC-parse shifting (new Date("2026-06-06") → UTC midnight → wrong local date).
  const dayMap: Record<string, DayData> = {};
  for (const entry of scores) {
    const date = entry.period_start.slice(0, 10); // "YYYY-MM-DD", no timezone shift
    dayMap[date] = {
      date,
      score:        entry.total_score,
      productive:   entry.productive,
      unproductive: entry.unproductive,
      neutral:      entry.neutral,
      total_events: entry.total_events,
    };
  }

  const allDays  = Object.values(dayMap).sort((a, b) => a.date.localeCompare(b.date));
  const allScores = allDays.map(d => d.score);
  const maxScore  = Math.max(1, ...allScores.filter(s => s > 0));
  const minScore  = Math.min(-1, ...allScores.filter(s => s < 0));

  // Build weeks grid: each week is a column, day-of-week is a row
  // Find the Sunday that starts the first week
  const firstDate = allDays.length > 0 ? new Date(allDays[0].date + 'T12:00:00') : new Date();
  const firstSunday = new Date(firstDate);
  firstSunday.setDate(firstDate.getDate() - firstDate.getDay());

  // Always extend to today so the current day cell is always visible
  const todayDate = new Date(today + 'T12:00:00');
  const lastDateFromData = allDays.length > 0 ? new Date(allDays[allDays.length - 1].date + 'T12:00:00') : todayDate;
  const lastDate = lastDateFromData > todayDate ? lastDateFromData : todayDate;

  // Build all weeks — use local date formatting to avoid UTC-shift on the cell keys
  const weeks: Array<Array<string | null>> = [];
  const current = new Date(firstSunday);
  while (current <= lastDate) {
    const week: Array<string | null> = [];
    for (let d = 0; d < 7; d++) {
      const y = current.getFullYear();
      const m = String(current.getMonth() + 1).padStart(2, '0');
      const day = String(current.getDate()).padStart(2, '0');
      week.push(`${y}-${m}-${day}`);
      current.setDate(current.getDate() + 1);
    }
    weeks.push(week);
  }

  // Month labels: place the label at the column that contains the 1st of each month.
  // Using the first day of the week column would mis-label (e.g. a column starting
  // May 31 would show "May" even though 6 of its 7 days are in June).
  const monthLabels: Array<{ month: string; col: number }> = [];
  const seenMonths = new Set<number>();
  weeks.forEach((week, col) => {
    week.forEach(date => {
      if (!date) return;
      const d = new Date(date + 'T12:00:00');
      // Trigger on the 1st of a month appearing anywhere in this week column
      if (d.getDate() === 1) {
        const m = d.getMonth();
        if (!seenMonths.has(m)) {
          seenMonths.add(m);
          monthLabels.push({ month: MONTHS[m], col });
        }
      }
    });
  });
  // Fallback: if the very first week never contains a 1st (period starts mid-month),
  // add that month's label at col 0 so the heatmap always has at least one label.
  if (monthLabels.length === 0 && weeks.length > 0) {
    const firstDate2 = weeks[0].find(d => d !== null);
    if (firstDate2) {
      const m = new Date(firstDate2 + 'T12:00:00').getMonth();
      monthLabels.push({ month: MONTHS[m], col: 0 });
    }
  } else if (monthLabels.length > 0 && monthLabels[0].col > 0) {
    // Also add the starting month at col 0 if the period begins mid-month
    const firstDate2 = weeks[0].find(d => d !== null);
    if (firstDate2) {
      const m = new Date(firstDate2 + 'T12:00:00').getMonth();
      if (m !== new Date(monthLabels[0].month + ' 1').getMonth()) {
        monthLabels.unshift({ month: MONTHS[m], col: 0 });
      }
    }
  }

  async function handleRate(rating: number) {
    try {
      await fetch(`${API}/peak-hours`, {
        method: 'POST',
        headers: { ...HEADERS, 'Content-Type': 'application/json' },
        body: JSON.stringify({ hour: todayHour, rating }),
      });
      await fetchAll(view);
    } catch {}
  }

  async function handleToggle() {
    if (!peakData) return;
    setToggling(true);
    try {
      await fetch(`${API}/peak-hours/settings`, {
        method: 'PATCH',
        headers: { ...HEADERS, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompting_enabled: !peakData.prompting_enabled }),
      });
      await fetchAll(view);
    } catch {}
    setToggling(false);
  }

  const CELL = view === 'yearly' ? 11 : view === 'monthly' ? 14 : 18;
  const GAP  = view === 'yearly' ? 2  : view === 'monthly' ? 3  : 4;

  const todayRating = peakData?.hours.find(h => h.hour === todayHour)?.today_rating ?? null;

  return (
    <div style={{ position: 'relative' }}>
      {tooltip && (
        <Tooltip
          day={tooltip.day}
          rect={tooltip.rect}
          onClose={() => setTooltip(null)}
          onMouseEnter={cancelHide}
          onMouseLeave={startHide}
          todayRating={todayRating}
          isToday={tooltip.day.date === today}
          onRate={handleRate}
        />
      )}

      <div style={{
        background: 'rgba(255,255,255,0.72)',
        backdropFilter: 'blur(24px) saturate(180%)',
        border: '0.5px solid rgba(0,0,0,0.06)',
        borderRadius: 20,
        boxShadow: '0 2px 16px rgba(0,0,0,0.04)',
        padding: '28px 28px 24px',
        fontFamily: '-apple-system, "SF Pro Text", sans-serif',
      }}>

        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
          <div>
            <h2 style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.4px', margin: 0 }}>Focus Heatmap</h2>
            <p style={{ fontSize: 13, color: '#86868b', margin: '4px 0 0' }}>
              Productivity by day · hover to see breakdown
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ display: 'flex', gap: 3, background: 'rgba(0,0,0,0.06)', borderRadius: 980, padding: 3 }}>
              {(['weekly', 'monthly', 'yearly'] as ViewPeriod[]).map(v => (
                <button key={v} onClick={() => setView(v)} style={{
                  padding: '5px 12px', borderRadius: 9, border: 'none', cursor: 'pointer',
                  fontSize: 12, fontWeight: 500, fontFamily: 'inherit', textTransform: 'capitalize',
                  background: view === v ? '#fff' : 'transparent',
                  color: view === v ? '#1d1d1f' : '#86868b',
                  boxShadow: view === v ? '0 1px 4px rgba(0,0,0,0.1)' : 'none',
                  transition: 'all 0.15s',
                }}>{v}</button>
              ))}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 12, color: '#86868b' }}>Prompts</span>
              <button onClick={handleToggle} disabled={toggling} style={{
                width: 44, height: 26, borderRadius: 999, border: 'none', cursor: 'pointer',
                background: peakData?.prompting_enabled ? '#30d158' : '#e5e5ea',
                position: 'relative', transition: 'background 0.2s',
              }}>
                <div style={{
                  position: 'absolute', top: 3,
                  left: peakData?.prompting_enabled ? 21 : 3,
                  width: 20, height: 20, borderRadius: '50%',
                  background: '#fff', boxShadow: '0 1px 4px rgba(0,0,0,0.2)',
                  transition: 'left 0.2s',
                }} />
              </button>
            </div>
          </div>
        </div>

        {loading ? (
          <div style={{ height: 120, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#c7c7cc', fontSize: 14 }}>
            Loading…
          </div>
        ) : weeks.length === 0 ? (
          <div style={{ height: 120, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#c7c7cc', fontSize: 14 }}>
            No data yet for this period
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <div style={{ display: 'inline-block', minWidth: 'max-content' }}>

              {/* Month labels */}
              <div style={{ display: 'flex', marginLeft: 28, marginBottom: 4 }}>
                {monthLabels.map(({ month, col }, i) => (
                  <div key={`${month}-${col}`} style={{
                    position: 'relative',
                    marginLeft: i === 0 ? col * (CELL + GAP) : (col - monthLabels[i - 1].col) * (CELL + GAP) - (CELL + GAP),
                    fontSize: 11, color: '#86868b', whiteSpace: 'nowrap',
                    fontWeight: 500,
                  }}>{month}</div>
                ))}
              </div>

              {/* Grid: weekday rows × week columns */}
              <div style={{ display: 'flex', gap: 4 }}>
                {/* Weekday labels */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: GAP, paddingTop: 0 }}>
                  {WEEKDAYS.map((wd, i) => (
                    <div key={wd} style={{
                      height: CELL, fontSize: 9, color: '#c7c7cc',
                      display: 'flex', alignItems: 'center',
                      visibility: 'visible',
                      width: 24, justifyContent: 'flex-end', paddingRight: 4,
                    }}>{wd}</div>
                  ))}
                </div>

                {/* Cells */}
                <div style={{ display: 'flex', gap: GAP }}>
                  {weeks.map((week, wi) => (
                    <div key={wi} style={{ display: 'flex', flexDirection: 'column', gap: GAP }}>
                      {week.map((date, di) => {
                        const day     = date ? dayMap[date] : null;
                        const isToday = date === today;
                        const isFuture = date ? date > today : false;

                        return (
                          <div
                            key={di}
                            onMouseEnter={day ? e => {
                              cancelHide();
                              const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                              setTooltip({ day, rect });
                            } : undefined}
                            onMouseLeave={day ? startHide : undefined}
                            style={{
                              width: CELL, height: CELL,
                              borderRadius: view === 'yearly' ? 2 : 3,
                              background: isFuture || !date
                                ? 'transparent'
                                : day
                                ? scoreToColor(day.score, maxScore, minScore)
                                : '#f0f0f0',
                              border: isToday
                                ? '1.5px solid #0071e3'
                                : '0.5px solid rgba(0,0,0,0.04)',
                              cursor: day ? 'pointer' : 'default',
                              transform: tooltip?.day.date === date ? 'scale(1.35)' : 'scale(1)',
                              transition: 'transform 0.1s ease',
                              outline: tooltip?.day.date === date ? '2px solid rgba(0,113,227,0.5)' : 'none',
                              outlineOffset: 1,
                              boxSizing: 'border-box',
                            }}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>

              {/* Legend */}
              <div style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                marginTop: 16, paddingTop: 14,
                borderTop: '0.5px solid rgba(0,0,0,0.06)',
                flexWrap: 'wrap', gap: 12,
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#86868b' }}>
                    Less
                    {['#f0f0f0', '#d4f4d4', '#9be99b', '#4dc74d', '#28a428', '#1a6b1a'].map(c => (
                      <div key={c} style={{ width: 11, height: 11, borderRadius: 2, background: c, border: '0.5px solid rgba(0,0,0,0.06)' }} />
                    ))}
                    More productive
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#86868b' }}>
                    Less
                    {['#f0f0f0', '#ffd5d5', '#ffaaaa', '#ff6b6b', '#e83333', '#b81c1c'].map(c => (
                      <div key={c} style={{ width: 11, height: 11, borderRadius: 2, background: c, border: '0.5px solid rgba(0,0,0,0.06)' }} />
                    ))}
                    More unproductive
                  </div>
                </div>
                <div style={{ fontSize: 11, color: '#86868b' }}>
                  {allDays.length} day{allDays.length !== 1 ? 's' : ''} tracked
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// 'use client';

// import { useState, useEffect, useRef, useCallback } from 'react';

// const API     = 'http://127.0.0.1:8000';
// const TOKEN   = 'dev-token-123';
// const HEADERS = { 'Authorization': `Bearer ${TOKEN}` };

// type ViewPeriod = 'weekly' | 'monthly' | 'yearly';

// interface ScoreEntry {
//   period_start: string;
//   total_score: number;
//   total_events: number;
//   productive: number;
//   unproductive: number;
//   neutral: number;
// }

// interface PeakHoursData {
//   prompting_enabled: boolean;
//   hours: Array<{
//     hour: number;
//     label: string;
//     today_rating: number | null;
//     avg_rating: number | null;
//     days_recorded: number;
//     is_peak: boolean;
//   }>;
//   peak_hours: number[];
// }

// interface DayData {
//   date: string;
//   score: number;
//   productive: number;
//   unproductive: number;
//   neutral: number;
//   total_events: number;
// }

// const RATINGS = [
//   { value: 0, emoji: '😴', label: 'Exhausted',  color: '#c7c7cc' },
//   { value: 1, emoji: '😐', label: 'Low energy', color: '#aeaeb2' },
//   { value: 2, emoji: '🙂', label: 'Okay',       color: '#ffd60a' },
//   { value: 3, emoji: '💪', label: 'Focused',    color: '#30d158' },
//   { value: 4, emoji: '⚡', label: 'Peak',       color: '#0071e3' },
// ];

// const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// const MONTHS   = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// const DAYS: Record<ViewPeriod, number> = {
//   weekly: 7, monthly: 30, yearly: 365,
// };

// function scoreToColor(score: number, maxScore: number, minScore: number): string {
//   if (score === 0) return '#e5e5ea';
//   if (score > 0) {
//     const norm   = Math.max(0, Math.min(1, score / maxScore));
//     const greens = ['#d4f4d4', '#9be99b', '#4dc74d', '#28a428', '#1a6b1a'];
//     return greens[Math.min(Math.floor(norm * greens.length), greens.length - 1)];
//   }
//   const norm = Math.max(0, Math.min(1, Math.abs(score) / Math.abs(minScore)));
//   const reds  = ['#ffd5d5', '#ffaaaa', '#ff6b6b', '#e83333', '#b81c1c'];
//   return reds[Math.min(Math.floor(norm * reds.length), reds.length - 1)];
// }

// interface TooltipProps {
//   day: DayData;
//   rect: DOMRect;
//   onClose: () => void;
//   todayRating: number | null;
//   isToday: boolean;
//   onRate: (rating: number) => void;
// }

// function Tooltip({ day, rect, onClose, todayRating, isToday, onRate }: TooltipProps) {
//   const ref = useRef<HTMLDivElement>(null);

//   useEffect(() => {
//     const handle = (e: MouseEvent) => {
//       if (ref.current && !ref.current.contains(e.target as Node)) onClose();
//     };
//     document.addEventListener('mousedown', handle);
//     return () => document.removeEventListener('mousedown', handle);
//   }, [onClose]);

//   const tooltipWidth  = 220;
//   const vw            = window.innerWidth;
//   let   left          = rect.left + rect.width / 2;
//   if (left - tooltipWidth / 2 < 8)       left = tooltipWidth / 2 + 8;
//   if (left + tooltipWidth / 2 > vw - 8)  left = vw - tooltipWidth / 2 - 8;

//   const d       = new Date(day.date + 'T12:00:00');
//   const dateStr = d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

//   return (
//     <div ref={ref} style={{
//       position: 'fixed',
//       top: rect.bottom + 8,
//       left,
//       transform: 'translateX(-50%)',
//       zIndex: 2000,
//       background: 'rgba(255,255,255,0.97)',
//       backdropFilter: 'blur(20px)',
//       border: '0.5px solid rgba(0,0,0,0.1)',
//       borderRadius: 14,
//       padding: '12px 14px',
//       boxShadow: '0 8px 40px rgba(0,0,0,0.13)',
//       width: tooltipWidth,
//       fontFamily: '-apple-system, "SF Pro Text", sans-serif',
//     }}>
//       <div style={{ fontSize: 12, fontWeight: 600, color: '#1d1d1f', marginBottom: 2 }}>{dateStr}</div>
//       <div style={{ fontSize: 11, color: '#86868b', marginBottom: 10 }}>
//         {day.total_events} events · score {day.score > 0 ? '+' : ''}{day.score}
//       </div>

//       <div style={{ display: 'flex', gap: 5, marginBottom: isToday ? 12 : 0 }}>
//         {[
//           { label: 'Productive',   val: day.productive,   color: '#30d158' },
//           { label: 'Neutral',      val: day.neutral,      color: '#86868b' },
//           { label: 'Unproductive', val: day.unproductive, color: '#ff453a' },
//         ].map(s => (
//           <div key={s.label} style={{
//             flex: 1, background: '#f5f5f7', borderRadius: 9,
//             padding: '6px 6px', textAlign: 'center',
//           }}>
//             <div style={{ fontSize: 15, fontWeight: 700, color: s.color }}>{s.val}</div>
//             <div style={{ fontSize: 8, color: '#86868b', marginTop: 1 }}>{s.label}</div>
//           </div>
//         ))}
//       </div>

//       {isToday && (
//         <>
//           <div style={{ fontSize: 10, color: '#86868b', marginBottom: 6 }}>Rate your focus today:</div>
//           <div style={{ display: 'flex', gap: 4 }}>
//             {RATINGS.map(r => (
//               <button key={r.value} onClick={() => { onRate(r.value); onClose(); }} title={r.label} style={{
//                 flex: 1, padding: '6px 0', borderRadius: 8,
//                 border: todayRating === r.value ? `1.5px solid ${r.color}` : '0.5px solid rgba(0,0,0,0.08)',
//                 background: todayRating === r.value ? `${r.color}18` : '#f5f5f7',
//                 cursor: 'pointer', fontSize: 14,
//                 display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1,
//                 transition: 'all 0.12s',
//               }}>
//                 <span>{r.emoji}</span>
//                 <span style={{ fontSize: 7, color: '#86868b' }}>{r.label}</span>
//               </button>
//             ))}
//           </div>
//         </>
//       )}
//     </div>
//   );
// }

// export default function PeakHoursHeatmap() {
//   const [view, setView]           = useState<ViewPeriod>('yearly');
//   const [scores, setScores]       = useState<ScoreEntry[]>([]);
//   const [peakData, setPeakData]   = useState<PeakHoursData | null>(null);
//   const [loading, setLoading]     = useState(true);
//   const [toggling, setToggling]   = useState(false);
//   const [tooltip, setTooltip]     = useState<{ day: DayData; rect: DOMRect } | null>(null);

//   // Use local date (not UTC) so "today" matches the local calendar day
//   const _now     = new Date();
//   const today    = `${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, '0')}-${String(_now.getDate()).padStart(2, '0')}`;
//   const todayHour = new Date().getHours();

//   const fetchAll = useCallback(async (v: ViewPeriod) => {
//     setLoading(true);
//     try {
//       const [dailyRes, peakRes] = await Promise.all([
//         fetch(`${API}/scores/daily?days=${DAYS[v]}`, { headers: HEADERS }),
//         fetch(`${API}/peak-hours`, { headers: HEADERS }),
//       ]);
//       const [dailyJson, peakJson] = await Promise.all([
//         dailyRes.json(),
//         peakRes.json(),
//       ]);
//       // /scores/daily returns pre-aggregated daily rows — use these directly for the heatmap
//       setScores(dailyJson.data || []);
//       setPeakData(peakJson);
//     } catch {}
//     setLoading(false);
//   }, []);

//   useEffect(() => { fetchAll(view); }, [view, fetchAll]);

//   // Build dayMap from /scores/daily which already returns one row per date.
//   // Use the first 10 chars of period_start as the date key directly — avoids
//   // UTC-parse shifting (new Date("2026-06-06") → UTC midnight → wrong local date).
//   const dayMap: Record<string, DayData> = {};
//   for (const entry of scores) {
//     const date = entry.period_start.slice(0, 10); // "YYYY-MM-DD", no timezone shift
//     dayMap[date] = {
//       date,
//       score:        entry.total_score,
//       productive:   entry.productive,
//       unproductive: entry.unproductive,
//       neutral:      entry.neutral,
//       total_events: entry.total_events,
//     };
//   }

//   const allDays  = Object.values(dayMap).sort((a, b) => a.date.localeCompare(b.date));
//   const allScores = allDays.map(d => d.score);
//   const maxScore  = Math.max(1, ...allScores.filter(s => s > 0));
//   const minScore  = Math.min(-1, ...allScores.filter(s => s < 0));

//   // Build weeks grid: each week is a column, day-of-week is a row
//   // Find the Sunday that starts the first week
//   const firstDate = allDays.length > 0 ? new Date(allDays[0].date + 'T12:00:00') : new Date();
//   const firstSunday = new Date(firstDate);
//   firstSunday.setDate(firstDate.getDate() - firstDate.getDay());

//   // Always extend to today so the current day cell is always visible
//   const todayDate = new Date(today + 'T12:00:00');
//   const lastDateFromData = allDays.length > 0 ? new Date(allDays[allDays.length - 1].date + 'T12:00:00') : todayDate;
//   const lastDate = lastDateFromData > todayDate ? lastDateFromData : todayDate;

//   // Build all weeks — use local date formatting to avoid UTC-shift on the cell keys
//   const weeks: Array<Array<string | null>> = [];
//   const current = new Date(firstSunday);
//   while (current <= lastDate) {
//     const week: Array<string | null> = [];
//     for (let d = 0; d < 7; d++) {
//       const y = current.getFullYear();
//       const m = String(current.getMonth() + 1).padStart(2, '0');
//       const day = String(current.getDate()).padStart(2, '0');
//       week.push(`${y}-${m}-${day}`);
//       current.setDate(current.getDate() + 1);
//     }
//     weeks.push(week);
//   }

//   // Month labels: place the label at the column that contains the 1st of each month.
//   // Using the first day of the week column would mis-label (e.g. a column starting
//   // May 31 would show "May" even though 6 of its 7 days are in June).
//   const monthLabels: Array<{ month: string; col: number }> = [];
//   const seenMonths = new Set<number>();
//   weeks.forEach((week, col) => {
//     week.forEach(date => {
//       if (!date) return;
//       const d = new Date(date + 'T12:00:00');
//       // Trigger on the 1st of a month appearing anywhere in this week column
//       if (d.getDate() === 1) {
//         const m = d.getMonth();
//         if (!seenMonths.has(m)) {
//           seenMonths.add(m);
//           monthLabels.push({ month: MONTHS[m], col });
//         }
//       }
//     });
//   });
//   // Fallback: if the very first week never contains a 1st (period starts mid-month),
//   // add that month's label at col 0 so the heatmap always has at least one label.
//   if (monthLabels.length === 0 && weeks.length > 0) {
//     const firstDate2 = weeks[0].find(d => d !== null);
//     if (firstDate2) {
//       const m = new Date(firstDate2 + 'T12:00:00').getMonth();
//       monthLabels.push({ month: MONTHS[m], col: 0 });
//     }
//   } else if (monthLabels.length > 0 && monthLabels[0].col > 0) {
//     // Also add the starting month at col 0 if the period begins mid-month
//     const firstDate2 = weeks[0].find(d => d !== null);
//     if (firstDate2) {
//       const m = new Date(firstDate2 + 'T12:00:00').getMonth();
//       if (m !== new Date(monthLabels[0].month + ' 1').getMonth()) {
//         monthLabels.unshift({ month: MONTHS[m], col: 0 });
//       }
//     }
//   }

//   async function handleRate(rating: number) {
//     try {
//       await fetch(`${API}/peak-hours`, {
//         method: 'POST',
//         headers: { ...HEADERS, 'Content-Type': 'application/json' },
//         body: JSON.stringify({ hour: todayHour, rating }),
//       });
//       await fetchAll(view);
//     } catch {}
//   }

//   async function handleToggle() {
//     if (!peakData) return;
//     setToggling(true);
//     try {
//       await fetch(`${API}/peak-hours/settings`, {
//         method: 'PATCH',
//         headers: { ...HEADERS, 'Content-Type': 'application/json' },
//         body: JSON.stringify({ prompting_enabled: !peakData.prompting_enabled }),
//       });
//       await fetchAll(view);
//     } catch {}
//     setToggling(false);
//   }

//   const CELL = view === 'yearly' ? 11 : view === 'monthly' ? 14 : 18;
//   const GAP  = view === 'yearly' ? 2  : view === 'monthly' ? 3  : 4;

//   const todayRating = peakData?.hours.find(h => h.hour === todayHour)?.today_rating ?? null;

//   return (
//     <div style={{ position: 'relative' }}>
//       {tooltip && (
//         <Tooltip
//           day={tooltip.day}
//           rect={tooltip.rect}
//           onClose={() => setTooltip(null)}
//           todayRating={todayRating}
//           isToday={tooltip.day.date === today}
//           onRate={handleRate}
//         />
//       )}

//       <div style={{
//         background: 'rgba(255,255,255,0.72)',
//         backdropFilter: 'blur(24px) saturate(180%)',
//         border: '0.5px solid rgba(0,0,0,0.06)',
//         borderRadius: 20,
//         boxShadow: '0 2px 16px rgba(0,0,0,0.04)',
//         padding: '28px 28px 24px',
//         fontFamily: '-apple-system, "SF Pro Text", sans-serif',
//       }}>

//         {/* Header */}
//         <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
//           <div>
//             <h2 style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.4px', margin: 0 }}>Focus Heatmap</h2>
//             <p style={{ fontSize: 13, color: '#86868b', margin: '4px 0 0' }}>
//               Productivity by day · hover to see breakdown
//             </p>
//           </div>

//           <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
//             <div style={{ display: 'flex', gap: 3, background: 'rgba(0,0,0,0.06)', borderRadius: 980, padding: 3 }}>
//               {(['weekly', 'monthly', 'yearly'] as ViewPeriod[]).map(v => (
//                 <button key={v} onClick={() => setView(v)} style={{
//                   padding: '5px 12px', borderRadius: 9, border: 'none', cursor: 'pointer',
//                   fontSize: 12, fontWeight: 500, fontFamily: 'inherit', textTransform: 'capitalize',
//                   background: view === v ? '#fff' : 'transparent',
//                   color: view === v ? '#1d1d1f' : '#86868b',
//                   boxShadow: view === v ? '0 1px 4px rgba(0,0,0,0.1)' : 'none',
//                   transition: 'all 0.15s',
//                 }}>{v}</button>
//               ))}
//             </div>

//             <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
//               <span style={{ fontSize: 12, color: '#86868b' }}>Prompts</span>
//               <button onClick={handleToggle} disabled={toggling} style={{
//                 width: 44, height: 26, borderRadius: 999, border: 'none', cursor: 'pointer',
//                 background: peakData?.prompting_enabled ? '#30d158' : '#e5e5ea',
//                 position: 'relative', transition: 'background 0.2s',
//               }}>
//                 <div style={{
//                   position: 'absolute', top: 3,
//                   left: peakData?.prompting_enabled ? 21 : 3,
//                   width: 20, height: 20, borderRadius: '50%',
//                   background: '#fff', boxShadow: '0 1px 4px rgba(0,0,0,0.2)',
//                   transition: 'left 0.2s',
//                 }} />
//               </button>
//             </div>
//           </div>
//         </div>

//         {loading ? (
//           <div style={{ height: 120, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#c7c7cc', fontSize: 14 }}>
//             Loading…
//           </div>
//         ) : weeks.length === 0 ? (
//           <div style={{ height: 120, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#c7c7cc', fontSize: 14 }}>
//             No data yet for this period
//           </div>
//         ) : (
//           <div style={{ overflowX: 'auto' }}>
//             <div style={{ display: 'inline-block', minWidth: 'max-content' }}>

//               {/* Month labels */}
//               <div style={{ display: 'flex', marginLeft: 28, marginBottom: 4 }}>
//                 {monthLabels.map(({ month, col }, i) => (
//                   <div key={`${month}-${col}`} style={{
//                     position: 'relative',
//                     marginLeft: i === 0 ? col * (CELL + GAP) : (col - monthLabels[i - 1].col) * (CELL + GAP) - (CELL + GAP),
//                     fontSize: 11, color: '#86868b', whiteSpace: 'nowrap',
//                     fontWeight: 500,
//                   }}>{month}</div>
//                 ))}
//               </div>

//               {/* Grid: weekday rows × week columns */}
//               <div style={{ display: 'flex', gap: 4 }}>
//                 {/* Weekday labels */}
//                 <div style={{ display: 'flex', flexDirection: 'column', gap: GAP, paddingTop: 0 }}>
//                   {WEEKDAYS.map((wd, i) => (
//                     <div key={wd} style={{
//                       height: CELL, fontSize: 9, color: '#c7c7cc',
//                       display: 'flex', alignItems: 'center',
//                       visibility: 'visible',
//                       width: 24, justifyContent: 'flex-end', paddingRight: 4,
//                     }}>{wd}</div>
//                   ))}
//                 </div>

//                 {/* Cells */}
//                 <div style={{ display: 'flex', gap: GAP }}>
//                   {weeks.map((week, wi) => (
//                     <div key={wi} style={{ display: 'flex', flexDirection: 'column', gap: GAP }}>
//                       {week.map((date, di) => {
//                         const day     = date ? dayMap[date] : null;
//                         const isToday = date === today;
//                         const isFuture = date ? date > today : false;

//                         return (
//                           <div
//                             key={di}
//                             onClick={day ? e => {
//                               const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
//                               if (tooltip?.day.date === date) {
//                                 setTooltip(null);
//                               } else {
//                                 setTooltip({ day, rect });
//                               }
//                             } : undefined}
//                             title={day
//                               ? `${date}: score ${day.score > 0 ? '+' : ''}${day.score}, ${day.total_events} events`
//                               : date && !isFuture ? `${date}: no data` : ''}
//                             style={{
//                               width: CELL, height: CELL,
//                               borderRadius: view === 'yearly' ? 2 : 3,
//                               background: isFuture || !date
//                                 ? 'transparent'
//                                 : day
//                                 ? scoreToColor(day.score, maxScore, minScore)
//                                 : '#f0f0f0',
//                               border: isToday
//                                 ? '1.5px solid #0071e3'
//                                 : '0.5px solid rgba(0,0,0,0.04)',
//                               cursor: day ? 'pointer' : 'default',
//                               transition: 'transform 0.1s',
//                               outline: tooltip?.day.date === date ? '2px solid #0071e3' : 'none',
//                               outlineOffset: 1,
//                               boxSizing: 'border-box',
//                             }}
//                           />
//                         );
//                       })}
//                     </div>
//                   ))}
//                 </div>
//               </div>

//               {/* Legend */}
//               <div style={{
//                 display: 'flex', alignItems: 'center', justifyContent: 'space-between',
//                 marginTop: 16, paddingTop: 14,
//                 borderTop: '0.5px solid rgba(0,0,0,0.06)',
//                 flexWrap: 'wrap', gap: 12,
//               }}>
//                 <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
//                   <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#86868b' }}>
//                     Less
//                     {['#f0f0f0', '#d4f4d4', '#9be99b', '#4dc74d', '#28a428', '#1a6b1a'].map(c => (
//                       <div key={c} style={{ width: 11, height: 11, borderRadius: 2, background: c, border: '0.5px solid rgba(0,0,0,0.06)' }} />
//                     ))}
//                     More productive
//                   </div>
//                   <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#86868b' }}>
//                     Less
//                     {['#f0f0f0', '#ffd5d5', '#ffaaaa', '#ff6b6b', '#e83333', '#b81c1c'].map(c => (
//                       <div key={c} style={{ width: 11, height: 11, borderRadius: 2, background: c, border: '0.5px solid rgba(0,0,0,0.06)' }} />
//                     ))}
//                     More unproductive
//                   </div>
//                 </div>
//                 <div style={{ fontSize: 11, color: '#86868b' }}>
//                   {allDays.length} day{allDays.length !== 1 ? 's' : ''} tracked
//                 </div>
//               </div>
//             </div>
//           </div>
//         )}
//       </div>
//     </div>
//   );
// }

// 'use client';

// import { useState, useEffect, useRef, useCallback } from 'react';

// const API     = 'http://127.0.0.1:8000';
// const TOKEN   = 'dev-token-123';
// const HEADERS = { 'Authorization': `Bearer ${TOKEN}` };

// type ViewPeriod = 'weekly' | 'monthly' | 'yearly';

// interface ScoreEntry {
//   period_start: string;
//   total_score: number;
//   total_events: number;
//   productive: number;
//   unproductive: number;
//   neutral: number;
// }

// interface PeakHoursData {
//   prompting_enabled: boolean;
//   hours: Array<{
//     hour: number;
//     label: string;
//     today_rating: number | null;
//     avg_rating: number | null;
//     days_recorded: number;
//     is_peak: boolean;
//   }>;
//   peak_hours: number[];
// }

// interface DayData {
//   date: string;
//   score: number;
//   productive: number;
//   unproductive: number;
//   neutral: number;
//   total_events: number;
// }

// const RATINGS = [
//   { value: 0, emoji: '😴', label: 'Exhausted',  color: '#c7c7cc' },
//   { value: 1, emoji: '😐', label: 'Low energy', color: '#aeaeb2' },
//   { value: 2, emoji: '🙂', label: 'Okay',       color: '#ffd60a' },
//   { value: 3, emoji: '💪', label: 'Focused',    color: '#30d158' },
//   { value: 4, emoji: '⚡', label: 'Peak',       color: '#0071e3' },
// ];

// const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// const MONTHS   = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// const DAYS: Record<ViewPeriod, number> = {
//   weekly: 7, monthly: 30, yearly: 365,
// };

// function scoreToColor(score: number, maxScore: number, minScore: number): string {
//   if (score === 0) return '#e5e5ea';
//   if (score > 0) {
//     const norm   = Math.max(0, Math.min(1, score / maxScore));
//     const greens = ['#d4f4d4', '#9be99b', '#4dc74d', '#28a428', '#1a6b1a'];
//     return greens[Math.min(Math.floor(norm * greens.length), greens.length - 1)];
//   }
//   const norm = Math.max(0, Math.min(1, Math.abs(score) / Math.abs(minScore)));
//   const reds  = ['#ffd5d5', '#ffaaaa', '#ff6b6b', '#e83333', '#b81c1c'];
//   return reds[Math.min(Math.floor(norm * reds.length), reds.length - 1)];
// }

// interface TooltipProps {
//   day: DayData;
//   rect: DOMRect;
//   onClose: () => void;
//   todayRating: number | null;
//   isToday: boolean;
//   onRate: (rating: number) => void;
// }

// function Tooltip({ day, rect, onClose, todayRating, isToday, onRate }: TooltipProps) {
//   const ref = useRef<HTMLDivElement>(null);

//   useEffect(() => {
//     const handle = (e: MouseEvent) => {
//       if (ref.current && !ref.current.contains(e.target as Node)) onClose();
//     };
//     document.addEventListener('mousedown', handle);
//     return () => document.removeEventListener('mousedown', handle);
//   }, [onClose]);

//   const tooltipWidth  = 220;
//   const vw            = window.innerWidth;
//   let   left          = rect.left + rect.width / 2;
//   if (left - tooltipWidth / 2 < 8)       left = tooltipWidth / 2 + 8;
//   if (left + tooltipWidth / 2 > vw - 8)  left = vw - tooltipWidth / 2 - 8;

//   const d       = new Date(day.date + 'T12:00:00');
//   const dateStr = d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

//   return (
//     <div ref={ref} style={{
//       position: 'fixed',
//       top: rect.bottom + 8,
//       left,
//       transform: 'translateX(-50%)',
//       zIndex: 2000,
//       background: 'rgba(255,255,255,0.97)',
//       backdropFilter: 'blur(20px)',
//       border: '0.5px solid rgba(0,0,0,0.1)',
//       borderRadius: 14,
//       padding: '12px 14px',
//       boxShadow: '0 8px 40px rgba(0,0,0,0.13)',
//       width: tooltipWidth,
//       fontFamily: '-apple-system, "SF Pro Text", sans-serif',
//     }}>
//       <div style={{ fontSize: 12, fontWeight: 600, color: '#1d1d1f', marginBottom: 2 }}>{dateStr}</div>
//       <div style={{ fontSize: 11, color: '#86868b', marginBottom: 10 }}>
//         {day.total_events} events · score {day.score > 0 ? '+' : ''}{day.score}
//       </div>

//       <div style={{ display: 'flex', gap: 5, marginBottom: isToday ? 12 : 0 }}>
//         {[
//           { label: 'Productive',   val: day.productive,   color: '#30d158' },
//           { label: 'Neutral',      val: day.neutral,      color: '#86868b' },
//           { label: 'Unproductive', val: day.unproductive, color: '#ff453a' },
//         ].map(s => (
//           <div key={s.label} style={{
//             flex: 1, background: '#f5f5f7', borderRadius: 9,
//             padding: '6px 6px', textAlign: 'center',
//           }}>
//             <div style={{ fontSize: 15, fontWeight: 700, color: s.color }}>{s.val}</div>
//             <div style={{ fontSize: 8, color: '#86868b', marginTop: 1 }}>{s.label}</div>
//           </div>
//         ))}
//       </div>

//       {isToday && (
//         <>
//           <div style={{ fontSize: 10, color: '#86868b', marginBottom: 6 }}>Rate your focus today:</div>
//           <div style={{ display: 'flex', gap: 4 }}>
//             {RATINGS.map(r => (
//               <button key={r.value} onClick={() => { onRate(r.value); onClose(); }} title={r.label} style={{
//                 flex: 1, padding: '6px 0', borderRadius: 8,
//                 border: todayRating === r.value ? `1.5px solid ${r.color}` : '0.5px solid rgba(0,0,0,0.08)',
//                 background: todayRating === r.value ? `${r.color}18` : '#f5f5f7',
//                 cursor: 'pointer', fontSize: 14,
//                 display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1,
//                 transition: 'all 0.12s',
//               }}>
//                 <span>{r.emoji}</span>
//                 <span style={{ fontSize: 7, color: '#86868b' }}>{r.label}</span>
//               </button>
//             ))}
//           </div>
//         </>
//       )}
//     </div>
//   );
// }

// export default function PeakHoursHeatmap() {
//   const [view, setView]           = useState<ViewPeriod>('yearly');
//   const [scores, setScores]       = useState<ScoreEntry[]>([]);
//   const [peakData, setPeakData]   = useState<PeakHoursData | null>(null);
//   const [loading, setLoading]     = useState(true);
//   const [toggling, setToggling]   = useState(false);
//   const [tooltip, setTooltip]     = useState<{ day: DayData; rect: DOMRect } | null>(null);

//   const today    = new Date().toISOString().slice(0, 10);
//   const todayHour = new Date().getHours();

//   const backendPeriod: Record<ViewPeriod, string> = {
//     weekly: 'weekly', monthly: 'monthly', yearly: 'yearly',
//   };

//   const fetchAll = useCallback(async (v: ViewPeriod) => {
//     setLoading(true);
//     try {
//       const [scoresRes, peakRes, dailyRes] = await Promise.all([
//         fetch(`${API}/scores?period=${backendPeriod[v]}`, { headers: HEADERS }),
//         fetch(`${API}/peak-hours`, { headers: HEADERS }),
//         fetch(`${API}/scores/daily?days=${DAYS[v]}`, { headers: HEADERS })
//       ]);
//       const [scoresJson, peakJson, dailyJson] = await Promise.all([
//         scoresRes.json(),
//         peakRes.json(),
//         dailyRes.json()
//         ]);
//       setScores(scoresJson.data || []);
//       setPeakData(peakJson);
//     } catch {}
//     setLoading(false);
//   }, []);

//   useEffect(() => { fetchAll(view); }, [view, fetchAll]);

//   // Aggregate scores by date (sum hourly entries into daily totals)
//   const dayMap: Record<string, DayData> = {};
//   for (const entry of scores) {
//     const date = new Date(entry.period_start).toISOString().slice(0, 10);
//     if (!dayMap[date]) {
//       dayMap[date] = { date, score: 0, productive: 0, unproductive: 0, neutral: 0, total_events: 0 };
//     }
//     dayMap[date].score        += entry.total_score;
//     dayMap[date].productive   += entry.productive;
//     dayMap[date].unproductive += entry.unproductive;
//     dayMap[date].neutral      += entry.neutral;
//     dayMap[date].total_events += entry.total_events;
//   }

//   const allDays  = Object.values(dayMap).sort((a, b) => a.date.localeCompare(b.date));
//   const allScores = allDays.map(d => d.score);
//   const maxScore  = Math.max(1, ...allScores.filter(s => s > 0));
//   const minScore  = Math.min(-1, ...allScores.filter(s => s < 0));

//   // Build weeks grid: each week is a column, day-of-week is a row
//   // Find the Sunday that starts the first week
//   const firstDate = allDays.length > 0 ? new Date(allDays[0].date + 'T12:00:00') : new Date();
//   const firstSunday = new Date(firstDate);
//   firstSunday.setDate(firstDate.getDate() - firstDate.getDay());

//   const lastDate = allDays.length > 0 ? new Date(allDays[allDays.length - 1].date + 'T12:00:00') : new Date();

//   // Build all weeks
//   const weeks: Array<Array<string | null>> = [];
//   const current = new Date(firstSunday);
//   while (current <= lastDate) {
//     const week: Array<string | null> = [];
//     for (let d = 0; d < 7; d++) {
//       week.push(current.toISOString().slice(0, 10));
//       current.setDate(current.getDate() + 1);
//     }
//     weeks.push(week);
//   }

//   // Month labels: find which column each month starts
//   const monthLabels: Array<{ month: string; col: number }> = [];
//   let lastMonth = -1;
//   weeks.forEach((week, col) => {
//     const firstDay = week.find(d => d !== null);
//     if (firstDay) {
//       const m = new Date(firstDay + 'T12:00:00').getMonth();
//       if (m !== lastMonth) {
//         monthLabels.push({ month: MONTHS[m], col });
//         lastMonth = m;
//       }
//     }
//   });

//   async function handleRate(rating: number) {
//     try {
//       await fetch(`${API}/peak-hours`, {
//         method: 'POST',
//         headers: { ...HEADERS, 'Content-Type': 'application/json' },
//         body: JSON.stringify({ hour: todayHour, rating }),
//       });
//       await fetchAll(view);
//     } catch {}
//   }

//   async function handleToggle() {
//     if (!peakData) return;
//     setToggling(true);
//     try {
//       await fetch(`${API}/peak-hours/settings`, {
//         method: 'PATCH',
//         headers: { ...HEADERS, 'Content-Type': 'application/json' },
//         body: JSON.stringify({ prompting_enabled: !peakData.prompting_enabled }),
//       });
//       await fetchAll(view);
//     } catch {}
//     setToggling(false);
//   }

//   const CELL = view === 'yearly' ? 11 : view === 'monthly' ? 14 : 18;
//   const GAP  = view === 'yearly' ? 2  : view === 'monthly' ? 3  : 4;

//   const todayRating = peakData?.hours.find(h => h.hour === todayHour)?.today_rating ?? null;

//   return (
//     <div style={{ position: 'relative' }}>
//       {tooltip && (
//         <Tooltip
//           day={tooltip.day}
//           rect={tooltip.rect}
//           onClose={() => setTooltip(null)}
//           todayRating={todayRating}
//           isToday={tooltip.day.date === today}
//           onRate={handleRate}
//         />
//       )}

//       <div style={{
//         background: 'rgba(255,255,255,0.72)',
//         backdropFilter: 'blur(24px) saturate(180%)',
//         border: '0.5px solid rgba(0,0,0,0.06)',
//         borderRadius: 20,
//         boxShadow: '0 2px 16px rgba(0,0,0,0.04)',
//         padding: '28px 28px 24px',
//         fontFamily: '-apple-system, "SF Pro Text", sans-serif',
//       }}>

//         {/* Header */}
//         <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
//           <div>
//             <h2 style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.4px', margin: 0 }}>Focus Heatmap</h2>
//             <p style={{ fontSize: 13, color: '#86868b', margin: '4px 0 0' }}>
//               Productivity by day · hover to see breakdown
//             </p>
//           </div>

//           <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
//             <div style={{ display: 'flex', gap: 3, background: 'rgba(0,0,0,0.06)', borderRadius: 980, padding: 3 }}>
//               {(['weekly', 'monthly', 'yearly'] as ViewPeriod[]).map(v => (
//                 <button key={v} onClick={() => setView(v)} style={{
//                   padding: '5px 12px', borderRadius: 9, border: 'none', cursor: 'pointer',
//                   fontSize: 12, fontWeight: 500, fontFamily: 'inherit', textTransform: 'capitalize',
//                   background: view === v ? '#fff' : 'transparent',
//                   color: view === v ? '#1d1d1f' : '#86868b',
//                   boxShadow: view === v ? '0 1px 4px rgba(0,0,0,0.1)' : 'none',
//                   transition: 'all 0.15s',
//                 }}>{v}</button>
//               ))}
//             </div>

//             <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
//               <span style={{ fontSize: 12, color: '#86868b' }}>Prompts</span>
//               <button onClick={handleToggle} disabled={toggling} style={{
//                 width: 44, height: 26, borderRadius: 999, border: 'none', cursor: 'pointer',
//                 background: peakData?.prompting_enabled ? '#30d158' : '#e5e5ea',
//                 position: 'relative', transition: 'background 0.2s',
//               }}>
//                 <div style={{
//                   position: 'absolute', top: 3,
//                   left: peakData?.prompting_enabled ? 21 : 3,
//                   width: 20, height: 20, borderRadius: '50%',
//                   background: '#fff', boxShadow: '0 1px 4px rgba(0,0,0,0.2)',
//                   transition: 'left 0.2s',
//                 }} />
//               </button>
//             </div>
//           </div>
//         </div>

//         {loading ? (
//           <div style={{ height: 120, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#c7c7cc', fontSize: 14 }}>
//             Loading…
//           </div>
//         ) : weeks.length === 0 ? (
//           <div style={{ height: 120, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#c7c7cc', fontSize: 14 }}>
//             No data yet for this period
//           </div>
//         ) : (
//           <div style={{ overflowX: 'auto' }}>
//             <div style={{ display: 'inline-block', minWidth: 'max-content' }}>

//               {/* Month labels */}
//               <div style={{ display: 'flex', marginLeft: 28, marginBottom: 4 }}>
//                 {monthLabels.map(({ month, col }, i) => (
//                   <div key={`${month}-${col}`} style={{
//                     position: 'relative',
//                     marginLeft: i === 0 ? col * (CELL + GAP) : (col - monthLabels[i - 1].col) * (CELL + GAP) - (CELL + GAP),
//                     fontSize: 11, color: '#86868b', whiteSpace: 'nowrap',
//                     fontWeight: 500,
//                   }}>{month}</div>
//                 ))}
//               </div>

//               {/* Grid: weekday rows × week columns */}
//               <div style={{ display: 'flex', gap: 4 }}>
//                 {/* Weekday labels */}
//                 <div style={{ display: 'flex', flexDirection: 'column', gap: GAP, paddingTop: 0 }}>
//                   {WEEKDAYS.map((wd, i) => (
//                     <div key={wd} style={{
//                       height: CELL, fontSize: 9, color: '#c7c7cc',
//                       display: 'flex', alignItems: 'center',
//                       visibility: 'visible',
//                       width: 24, justifyContent: 'flex-end', paddingRight: 4,
//                     }}>{wd}</div>
//                   ))}
//                 </div>

//                 {/* Cells */}
//                 <div style={{ display: 'flex', gap: GAP }}>
//                   {weeks.map((week, wi) => (
//                     <div key={wi} style={{ display: 'flex', flexDirection: 'column', gap: GAP }}>
//                       {week.map((date, di) => {
//                         const day     = date ? dayMap[date] : null;
//                         const isToday = date === today;
//                         const isFuture = date ? date > today : false;

//                         return (
//                           <div
//                             key={di}
//                             onClick={day ? e => {
//                               const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
//                               if (tooltip?.day.date === date) {
//                                 setTooltip(null);
//                               } else {
//                                 setTooltip({ day, rect });
//                               }
//                             } : undefined}
//                             title={day
//                               ? `${date}: score ${day.score > 0 ? '+' : ''}${day.score}, ${day.total_events} events`
//                               : date && !isFuture ? `${date}: no data` : ''}
//                             style={{
//                               width: CELL, height: CELL,
//                               borderRadius: view === 'yearly' ? 2 : 3,
//                               background: isFuture || !date
//                                 ? 'transparent'
//                                 : day
//                                 ? scoreToColor(day.score, maxScore, minScore)
//                                 : '#f0f0f0',
//                               border: isToday
//                                 ? '1.5px solid #0071e3'
//                                 : '0.5px solid rgba(0,0,0,0.04)',
//                               cursor: day ? 'pointer' : 'default',
//                               transition: 'transform 0.1s',
//                               outline: tooltip?.day.date === date ? '2px solid #0071e3' : 'none',
//                               outlineOffset: 1,
//                               boxSizing: 'border-box',
//                             }}
//                           />
//                         );
//                       })}
//                     </div>
//                   ))}
//                 </div>
//               </div>

//               {/* Legend */}
//               <div style={{
//                 display: 'flex', alignItems: 'center', justifyContent: 'space-between',
//                 marginTop: 16, paddingTop: 14,
//                 borderTop: '0.5px solid rgba(0,0,0,0.06)',
//                 flexWrap: 'wrap', gap: 12,
//               }}>
//                 <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
//                   <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#86868b' }}>
//                     Less
//                     {['#f0f0f0', '#d4f4d4', '#9be99b', '#4dc74d', '#28a428', '#1a6b1a'].map(c => (
//                       <div key={c} style={{ width: 11, height: 11, borderRadius: 2, background: c, border: '0.5px solid rgba(0,0,0,0.06)' }} />
//                     ))}
//                     More productive
//                   </div>
//                   <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#86868b' }}>
//                     Less
//                     {['#f0f0f0', '#ffd5d5', '#ffaaaa', '#ff6b6b', '#e83333', '#b81c1c'].map(c => (
//                       <div key={c} style={{ width: 11, height: 11, borderRadius: 2, background: c, border: '0.5px solid rgba(0,0,0,0.06)' }} />
//                     ))}
//                     More unproductive
//                   </div>
//                 </div>
//                 <div style={{ fontSize: 11, color: '#86868b' }}>
//                   {allDays.length} day{allDays.length !== 1 ? 's' : ''} tracked
//                 </div>
//               </div>
//             </div>
//           </div>
//         )}
//       </div>
//     </div>
//   );
// }