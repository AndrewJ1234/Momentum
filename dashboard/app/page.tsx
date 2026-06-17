'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  ComposedChart, AreaChart, Area, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  ReferenceLine,
} from 'recharts';
import PeakHoursHeatmap from './components/PeakHoursHeatmap';
import { useAuth } from './contexts/AuthContext';
import Loader from './components/Loader';

const API      = 'http://127.0.0.1:8000';
const TOKEN    = 'dev-token-123';
const HEADERS  = { 'Authorization': `Bearer ${TOKEN}` };
const FIVE_MIN  = 5 * 60 * 1000;
const ONE_MIN   = 1 * 60 * 1000;

type Period = 'daily' | 'weekly' | 'monthly' | 'yearly';

interface ScoreEntry {
  period_start: string;
  total_events: number;
  productive: number;
  unproductive: number;
  neutral: number;
  total_active_seconds: number;
  productive_seconds: number;
  unproductive_seconds: number;
  productivity_pct: number;
}

interface StructuredInsight {
  working: string | null;
  habit:   string | null;
  tip:     string | null;
  error?:  string;
}

interface Insight {
  stats: { total_events: number; productive: number; unproductive: number; productivity_pct: number; total_active_seconds: number };
  insight: StructuredInsight | string;
}

interface Domain {
  domain: string;
  visit_count: number;
  total_seconds: number;
  label: string;
  total_score: number;
  productive: number;
  unproductive: number;
}

interface AppUsage {
  app_name: string;
  session_count: number;
  total_seconds: number;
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

interface Reminder {
  id: string;
  name: string;
  type: 'leetcode' | 'general';
  config: Record<string, string | boolean>;
  cron_expr: string;
  enabled: boolean;
  created_at: string;
}

const LEETCODE_TOPICS = [
  { value: 'arrays',             label: 'Arrays & Hashing' },
  { value: 'two_pointers',       label: 'Two Pointers' },
  { value: 'sliding_window',     label: 'Sliding Window' },
  { value: 'stack',              label: 'Stack' },
  { value: 'binary_search',      label: 'Binary Search' },
  { value: 'linked_lists',       label: 'Linked Lists' },
  { value: 'trees',              label: 'Trees' },
  { value: 'tries',              label: 'Tries' },
  { value: 'heaps',              label: 'Heap / Priority Queue' },
  { value: 'backtracking',       label: 'Backtracking' },
  { value: 'graphs',             label: 'Graphs' },
  { value: 'advanced_graphs',    label: 'Advanced Graphs' },
  { value: 'dynamic_programming','label': 'Dynamic Programming' },
  { value: 'greedy',             label: 'Greedy' },
  { value: 'intervals',          label: 'Intervals' },
  { value: 'math',               label: 'Math & Geometry' },
  { value: 'bit_manipulation',   label: 'Bit Manipulation' },
  { value: 'strings',            label: 'Strings' },
];

const REMINDER_TYPES = [
  { value: 'leetcode',       label: 'LeetCode Problem',   icon: '🧠' },
  { value: 'behavioral',     label: 'Behavioral Interview', icon: '🗣️' },
  { value: 'system_design',  label: 'System Design',       icon: '🏗️' },
  { value: 'reading',        label: 'Reading / Study',     icon: '📚' },
  { value: 'general',        label: 'General',             icon: '⏰' },
  { value: '__custom__',     label: 'Custom…',             icon: '✏️' },
];

// Cron helpers — time is "HH:MM" string, days is array of cron weekday ints (0=Sun…6=Sat)
function cronFromForm(time: string, days: number[]): string {
  const [hStr, mStr] = time.split(':');
  const h = parseInt(hStr) || 21;
  const m = parseInt(mStr) || 0;
  const dStr = days.length === 0 || days.length === 7 ? '*' : [...days].sort().join(',');
  return `${m} ${h} * * ${dStr}`;
}
function parseFromCron(cron: string): { time: string; days: number[] } {
  const parts = cron.trim().split(/\s+/);
  const min = parseInt(parts[0] || '0');
  const hr  = parseInt(parts[1] || '21');
  const time = `${String(hr).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  const dp   = parts[4] || '*';
  const days = dp === '*' ? [0,1,2,3,4,5,6] : dp.split(',').map(Number);
  return { time, days };
}
function fmtDisplayTime(time: string): string {
  const [hStr, mStr] = time.split(':');
  const h = parseInt(hStr) || 0;
  const m = parseInt(mStr) || 0;
  const ampm = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${ampm}`;
}
function fmtDays(days: number[]): string {
  if (days.length === 0 || days.length === 7) return 'Every day';
  const sorted = [...days].sort();
  if (sorted.join() === '1,2,3,4,5') return 'Weekdays';
  if (sorted.join() === '0,6')        return 'Weekends';
  const names = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  return sorted.map(d => names[d]).join(', ');
}
const TOPIC_EMOJI: Record<string, string> = {
  arrays: '🔢', strings: '🔤', trees: '🌲', graphs: '🕸️',
  dynamic_programming: '📐', binary_search: '🔍', linked_lists: '🔗',
  two_pointers: '👆', sliding_window: '🪟', heaps: '🏔️', backtracking: '🔄',
};

const PERIOD_LABELS: Record<Period, string> = {
  daily: 'Today', weekly: 'This Week', monthly: 'This Month', yearly: 'This Year',
};

function formatLabel(str: unknown, period: Period) {
  if (str == null) return '';
  const s = String(str);
  const normalised = s.replace(' ', 'T');
  const d = new Date(normalised);
  if (isNaN(d.getTime())) return s;
  if (period === 'daily') return d.toLocaleTimeString([], { hour: 'numeric', hour12: true });
  if (period === 'yearly') return d.toLocaleString('default', { month: 'short' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatTimeAgo(d: Date): string {
  const s = Math.floor((Date.now() - d.getTime()) / 1000);
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  return `${Math.floor(s / 60)}m ago`;
}

function formatSeconds(s: number): string {
  if (s <= 0) return '—';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${Math.round(s)}s`;
}

const QUOTES = [
  { text: "The secret of getting ahead is getting started.", author: "Mark Twain" },
  { text: "Focus is a matter of deciding what things you're not going to do.", author: "John Carmack" },
  { text: "Either you run the day, or the day runs you.", author: "Jim Rohn" },
  { text: "What gets measured gets managed.", author: "Peter Drucker" },
  { text: "Do the hard jobs first. The easy jobs will take care of themselves.", author: "Dale Carnegie" },
  { text: "You don't rise to the level of your goals, you fall to the level of your systems.", author: "James Clear" },
];

function PageLoader({ visible }: { visible: boolean }) {
  const [quote, setQuote] = useState(QUOTES[0]);
  useEffect(() => {
    // Random quote picked client-side on mount to avoid an SSR hydration mismatch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setQuote(QUOTES[Math.floor(Math.random() * QUOTES.length)]);
  }, []);
  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      zIndex: 999,
      background: 'var(--page-bg)',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 0,
      transition: 'opacity 0.5s ease, visibility 0.5s ease',
      opacity: visible ? 1 : 0,
      visibility: visible ? 'visible' : 'hidden',
      pointerEvents: visible ? 'all' : 'none',
    }}>
      <style>{`
        @keyframes boltPulse {
          0%, 100% { opacity: 0.2; transform: scale(0.88); }
          50%       { opacity: 1;   transform: scale(1.12); }
        }
        @keyframes boltGlow {
          0%, 100% { box-shadow: 0 0 0px rgba(99,102,241,0),   0 0 0px rgba(139,92,246,0); }
          50%       { box-shadow: 0 0 32px rgba(99,102,241,0.5), 0 0 64px rgba(139,92,246,0.2); }
        }
        @keyframes quoteIn {
          from { opacity: 0; transform: translateY(10px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        .bolt-pulse {
          animation: boltPulse 1.6s ease-in-out infinite, boltGlow 1.6s ease-in-out infinite;
        }
        .quote-in {
          animation: quoteIn 0.7s cubic-bezier(0.16,1,0.3,1) forwards;
          animation-delay: 0.15s;
          opacity: 0;
        }
      `}</style>

      {/* Bolt icon */}
      <div className="bolt-pulse" style={{
        width: 56, height: 56, borderRadius: 16,
        background: 'linear-gradient(135deg, rgba(99,102,241,0.25), rgba(139,92,246,0.25))',
        border: '1px solid rgba(99,102,241,0.35)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 26, marginBottom: 32,
      }}>⚡</div>

      {/* Quote */}
      <div className="quote-in" style={{ textAlign: 'center', maxWidth: 480, padding: '0 32px', marginBottom: 40 }}>
        <p style={{
          fontSize: 18, fontWeight: 600, letterSpacing: '-0.4px', lineHeight: 1.5,
          color: 'var(--text-primary)', margin: '0 0 12px',
        }}>
          &ldquo;{quote.text}&rdquo;
        </p>
        <p style={{ fontSize: 13, color: 'var(--text-subtle)', margin: 0 }}>
          — {quote.author}
        </p>
      </div>

      <Loader />
    </div>
  );
}

// AI offline / unavailable state
function InsightUnavailable({ reason }: { reason: 'offline' | 'no-data' | 'loading' }) {
  if (reason === 'loading') {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '28px 0' }}>
        <Loader size="sm" />
      </div>
    );
  }
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      justifyContent: 'center', padding: '28px 0', gap: 10,
    }}>
      <div style={{
        width: 40, height: 40, borderRadius: 10,
        background: 'var(--surface)',
        border: '1px solid var(--card-border)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 18, opacity: 0.4,
      }}>
        {reason === 'offline' ? '🔌' : '✦'}
      </div>
      <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-subtle)' }}>
        {reason === 'offline' ? 'AI unavailable' : 'No insight yet'}
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-subtle)', textAlign: 'center', lineHeight: 1.6, maxWidth: 200 }}>
        {reason === 'offline'
          ? 'Ollama is not running. Start it to enable AI insights.'
          : 'Not enough data to generate an insight.'}
      </div>
    </div>
  );
}

const INSIGHT_SECTIONS = [
  { key: 'working', label: "What's Working", dot: '#4ecfa0', btnLabel: 'Explore ↗',
    prompt: "What specifically is working well here? Give 3 concise tips to double down on it. Max 60 words, no fluff." },
  { key: 'habit',   label: 'Habit to Break',  dot: '#e8a84a', btnLabel: 'Fix it ↗',
    prompt: "Give a practical 3-step plan to break this habit and replace it with something productive. Max 60 words." },
  { key: 'tip',     label: "Today's Tip",     dot: '#7eb8f7', btnLabel: 'Try it ↗',
    prompt: "Give one specific action I can take in the next 10 minutes to implement this tip. Max 40 words." },
] as const;

function InsightCards({ data }: { data: StructuredInsight }) {
  const [responses, setResponses] = useState<Record<string, string>>({});
  const [loadingKey, setLoadingKey] = useState<Record<string, boolean>>({});
  const [hidden, setHidden] = useState<Record<string, boolean>>({});

  const filled = INSIGHT_SECTIONS.filter(s => !!data[s.key as keyof StructuredInsight]);
  if (filled.length === 0) return <InsightUnavailable reason="no-data" />;

  async function askOllama(key: string, baseText: string, prompt: string) {
    setLoadingKey(l => ({ ...l, [key]: true }));
    setResponses(r => ({ ...r, [key]: '' }));
    setHidden(h => ({ ...h, [key]: false }));
    try {
      const res = await fetch('http://localhost:11434/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'qwen2.5:1.5b', prompt: `Context: "${baseText}"\n\n${prompt}`, stream: true }),
      });
      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        for (const line of decoder.decode(value).split('\n')) {
          if (!line.trim()) continue;
          try {
            const chunk = JSON.parse(line);
            // Append to existing state instead of a local accumulator (no reassignment).
            if (chunk.response) setResponses(r => ({ ...r, [key]: (r[key] ?? '') + chunk.response }));
          } catch { /* partial chunk */ }
        }
      }
    } catch {
      setResponses(r => ({ ...r, [key]: 'Could not reach Ollama — run: OLLAMA_ORIGINS=* ollama serve' }));
    } finally {
      setLoadingKey(l => ({ ...l, [key]: false }));
    }
  }

  return (
    <div style={{ display: 'flex', gap: 10 }}>
      {filled.map(s => {
        const text      = data[s.key as keyof StructuredInsight] as string;
        const resp      = responses[s.key];
        const isLoading = loadingKey[s.key];
        const isDone    = !!resp && !isLoading;
        const isHidden  = hidden[s.key];
        return (
          <div key={s.key} style={{
            flex: 1, background: 'var(--card-bg)',
            border: '1px solid var(--card-border)',
            borderRadius: 12, padding: 14,
            display: 'flex', flexDirection: 'column', gap: 8,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: s.dot, flexShrink: 0, display: 'inline-block' }} />
              <span style={{ fontSize: 10, fontWeight: 600, color: s.dot, letterSpacing: '0.1em', textTransform: 'uppercase' }}>{s.label}</span>
            </div>
            <p style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.6, margin: 0 }}>{text}</p>
            {resp && !isHidden && (
              <p style={{
                fontSize: 13, color: 'var(--text-primary)', lineHeight: 1.65, margin: 0,
                borderTop: '1px solid var(--divider)', paddingTop: 8, whiteSpace: 'pre-wrap',
              }}>{resp}</p>
            )}
            <button
              disabled={isLoading}
              onClick={() => isDone ? setHidden(h => ({ ...h, [s.key]: !h[s.key] })) : askOllama(s.key, text, s.prompt)}
              style={{
                alignSelf: 'flex-start', marginTop: 4,
                fontSize: 11, cursor: isLoading ? 'default' : 'pointer',
                fontFamily: 'inherit', background: 'transparent',
                border: '1px solid var(--card-border)',
                borderRadius: 20, padding: '5px 11px',
                color: 'var(--text-label)',
                opacity: isLoading ? 0.4 : 1, transition: 'opacity 0.15s',
              }}
            >
              {isLoading ? 'Thinking…' : isDone ? (isHidden ? 'Show' : 'Hide') : s.btnLabel}
            </button>
          </div>
        );
      })}
    </div>
  );
}

interface TooltipItem { dataKey?: string | number; value?: number }
interface ScoreTooltipProps {
  active?: boolean;
  payload?: TooltipItem[];
  label?: string | number;
  period: Period;
}

const ScoreTooltip = ({ active, payload, label, period }: ScoreTooltipProps) => {
  if (!active || !payload?.length) return null;
  const prod   = payload.find(p => p.dataKey === 'productive');
  const unprod = payload.find(p => p.dataKey === 'unproductive');
  const neut   = payload.find(p => p.dataKey === 'neutral');
  const cumul  = payload.find(p => p.dataKey === 'cumul');
  const rows = prod ? [
    { color: '#34d399', label: 'Productive',   value: prod?.value   ?? 0 },
    { color: '#888780', label: 'Neutral',       value: neut?.value   ?? 0 },
    { color: '#f87171', label: 'Unproductive',  value: unprod?.value ?? 0 },
  ] : cumul ? [
    { color: 'var(--accent)', label: 'Cumulative score', value: cumul.value },
  ] : [];
  if (!rows.length) return null;
  return (
    <div style={{
      background: 'var(--card-bg)',
      backdropFilter: 'blur(16px)',
      border: '1px solid var(--card-border)',
      borderRadius: 10,
      padding: '10px 14px',
      fontSize: 12,
      color: 'var(--text-primary)',
      boxShadow: '0 8px 32px rgba(0,0,0,0.2)',
      minWidth: 160,
    }}>
      <div style={{ color: 'var(--text-label)', marginBottom: 10, fontSize: 11, fontWeight: 500 }}>
        {formatLabel(label, period)}
      </div>
      {rows.map((row, i) => (
        <div key={row.label} style={{
          display: 'flex', alignItems: 'center', gap: 8,
          marginBottom: i < rows.length - 1 ? 6 : 0,
        }}>
          <span style={{
            width: 10, height: 10, borderRadius: 2,
            background: row.color, flexShrink: 0, opacity: 0.9,
          }} />
          <span style={{ color: 'var(--text-muted)', flex: 1 }}>{row.label}</span>
          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{row.value}</span>
        </div>
      ))}
      {prod && (
        <div style={{
          marginTop: 8, paddingTop: 8,
          borderTop: '1px solid var(--divider)',
          display: 'flex', justifyContent: 'space-between',
          fontSize: 11, color: 'var(--text-muted)',
        }}>
          <span>Total</span>
          <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
            {(prod?.value ?? 0) + (neut?.value ?? 0) + (unprod?.value ?? 0)}
          </span>
        </div>
      )}
    </div>
  );
};

function MostVisitedCard({ period }: { period: Period }) {
  const [tab, setTab]         = useState<'current' | 'alltime'>('current');
  const [current, setCurrent] = useState<Domain[] | null>(null);
  const [alltime, setAlltime] = useState<Domain[] | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchDomains = useCallback(async (p: string): Promise<Domain[]> => {
    const res  = await fetch(`${API}/top-domains?period=${p}&order_by=time&limit=5`, { headers: HEADERS });
    const json = await res.json();
    return json.domains ?? [];
  }, []);

  // Reload the current-period list whenever the overview period changes.
  useEffect(() => {
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset to loading before re-fetch
    setCurrent(null); setLoading(true);
    fetchDomains(period)
      .then(d => { if (alive) { setCurrent(d); setLoading(false); } })
      .catch(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [period, fetchDomains]);

  function toggle(next: 'current' | 'alltime') {
    setTab(next);
    if (next === 'alltime' && alltime === null) {
      setLoading(true);
      fetchDomains('alltime').then(d => { setAlltime(d); setLoading(false); }).catch(() => setLoading(false));
    }
  }

  const domains = tab === 'alltime' ? (alltime ?? []) : (current ?? []);
  const maxSecs = domains[0]?.total_seconds || 1;  // list is time-ordered → [0] is the max

  const btnBase: React.CSSProperties = {
    fontSize: 11, padding: '3px 10px', borderRadius: 20, border: 'none',
    cursor: 'pointer', fontFamily: 'inherit', transition: 'background 0.15s, color 0.15s',
  };

  return (
    <div className="card fade-up" style={{ padding: '24px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 }}>
        <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.3px', color: 'var(--text-primary)' }}>Most Visited</div>
        <div style={{ display: 'flex', gap: 4, background: 'var(--surface)', borderRadius: 20, padding: 3 }}>
          <button style={{ ...btnBase, background: tab === 'current' ? 'var(--surface-2)' : 'transparent', color: tab === 'current' ? 'var(--text-primary)' : 'var(--text-muted)' }} onClick={() => toggle('current')}>
            {period === 'daily' ? 'Today' : period === 'weekly' ? 'Week' : period === 'monthly' ? 'Month' : 'Year'}
          </button>
          <button style={{ ...btnBase, background: tab === 'alltime' ? 'var(--surface-2)' : 'transparent', color: tab === 'alltime' ? 'var(--text-primary)' : 'var(--text-muted)' }} onClick={() => toggle('alltime')}>
            All time
          </button>
        </div>
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginBottom: 20 }}>Top 5 domains by time spent</div>
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '24px 0' }}><Loader size="sm" /></div>
      ) : domains.length === 0 ? (
        <div style={{ color: 'var(--text-subtle)', fontSize: 13, textAlign: 'center', padding: '24px 0' }}>No data yet</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {domains.map((d, i) => {
            const pct = Math.round((d.total_seconds / maxSecs) * 100);
            const color = d.label === 'productive' ? '#34d399' : d.label === 'unproductive' ? '#f87171' : '#888888';
            return (
              <div key={d.domain} className="domain-row" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 6px' }}>
                <div style={{
                  width: 22, height: 22, borderRadius: 6,
                  background: 'var(--surface)', border: '1px solid var(--card-border)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 11, fontWeight: 600, color: 'var(--text-subtle)', flexShrink: 0,
                }}>{i + 1}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)', marginBottom: 5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {d.domain}
                  </div>
                  <div style={{ height: 3, background: 'var(--surface-2)', borderRadius: 999, overflow: 'hidden' }}>
                    <div style={{ height: '100%', borderRadius: 999, width: `${pct}%`, background: color, transition: 'width 0.6s ease' }} />
                  </div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-subtle)', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{formatSeconds(d.total_seconds)}</div>
                <div style={{
                  fontSize: 10, fontWeight: 600, padding: '2px 8px', borderRadius: 5,
                  background: d.label === 'productive' ? 'rgba(52,211,153,0.1)' : d.label === 'unproductive' ? 'rgba(248,113,113,0.1)' : 'var(--surface)',
                  color: d.label === 'productive' ? '#34d399' : d.label === 'unproductive' ? '#f87171' : 'var(--text-subtle)',
                  letterSpacing: '0.02em',
                }}>{d.label}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function TabCategoriesCard({ period, currentDomains }: { period: Period; currentDomains: Domain[] }) {
  const [donutPeriod, setDonutPeriod] = useState<'current' | 'alltime'>('current');
  const [alltimeDomains, setAlltimeDomains] = useState<Domain[]>([]);
  const [alltimeLoading, setAlltimeLoading] = useState(false);

  async function loadAllTime() {
    setAlltimeLoading(true);
    try {
      const res = await fetch(`${API}/top-domains?period=alltime&limit=5`, { headers: HEADERS });
      const json = await res.json();
      setAlltimeDomains(json.domains ?? []);
    } finally {
      setAlltimeLoading(false);
    }
  }

  function toggle(next: 'current' | 'alltime') {
    setDonutPeriod(next);
    if (next === 'alltime' && alltimeDomains.length === 0) loadAllTime();
  }

  const btnBase: React.CSSProperties = {
    fontSize: 11, padding: '3px 10px', borderRadius: 20, border: 'none',
    cursor: 'pointer', fontFamily: 'inherit', transition: 'background 0.15s, color 0.15s',
  };

  return (
    <div className="card fade-up" style={{ padding: '24px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 }}>
        <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.3px', color: 'var(--text-primary)' }}>Tab Categories</div>
        <div style={{ display: 'flex', gap: 4, background: 'var(--surface)', borderRadius: 20, padding: 3 }}>
          <button style={{ ...btnBase, background: donutPeriod === 'current' ? 'var(--surface-2)' : 'transparent', color: donutPeriod === 'current' ? 'var(--text-primary)' : 'var(--text-muted)' }} onClick={() => toggle('current')}>
            {period === 'daily' ? 'Today' : period === 'weekly' ? 'Week' : period === 'monthly' ? 'Month' : 'Year'}
          </button>
          <button style={{ ...btnBase, background: donutPeriod === 'alltime' ? 'var(--surface-2)' : 'transparent', color: donutPeriod === 'alltime' ? 'var(--text-primary)' : 'var(--text-muted)' }} onClick={() => toggle('alltime')}>
            All time
          </button>
        </div>
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginBottom: 20 }}>Top domains by visit share</div>
      {alltimeLoading ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 120 }}><Loader size="sm" /></div>
      ) : (
        <TabCategoryDonut domains={donutPeriod === 'alltime' ? alltimeDomains : currentDomains} />
      )}
    </div>
  );
}

function TabCategoryDonut({ domains }: { domains: Domain[] }) {
  const COLORS = ['var(--accent)', '#f59e0b', '#34d399', '#f87171', 'var(--accent-light)'];
  const [hovered, setHovered] = useState<number | null>(null);
  const top5 = domains.slice(0, 5);
  const total = top5.reduce((s, d) => s + d.visit_count, 0);

  if (total === 0) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 120, color: 'var(--text-subtle)', fontSize: 13 }}>
        No data yet
      </div>
    );
  }

  const r = 52, cx = 64, cy = 64, sw = 20;
  const circ = 2 * Math.PI * r;
  const GAP = (4 / 360) * circ;

  const arcs = top5.map(d => (d.visit_count / total) * circ);
  const slices = top5.map((d, i) => {
    const arc = arcs[i];
    const dash = Math.max(0, arc - GAP);
    // offset = sum of preceding arcs (computed without a mutable accumulator)
    const offset = arcs.slice(0, i).reduce((s, a) => s + a, 0);
    return { domain: d.domain, visits: d.visit_count, pct: Math.round((d.visit_count / total) * 100), dash, offset, color: COLORS[i % COLORS.length] };
  });

  const h = hovered !== null ? slices[hovered] : null;

  return (
    <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
      <svg width={128} height={128} viewBox="0 0 128 128" style={{ flexShrink: 0 }}
        onMouseLeave={() => setHovered(null)}>
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={sw} />
        {slices.map((s, i) => (
          <circle key={i} cx={cx} cy={cy} r={r} fill="none"
            stroke={s.color}
            strokeWidth={hovered === i ? sw + 5 : sw}
            strokeOpacity={hovered !== null && hovered !== i ? 0.25 : 1}
            strokeDasharray={`${s.dash} ${circ}`}
            strokeDashoffset={-s.offset}
            onMouseEnter={() => setHovered(i)}
            style={{
              transform: 'rotate(-90deg)', transformOrigin: `${cx}px ${cy}px`,
              transition: 'stroke-width 0.15s ease, stroke-opacity 0.15s ease',
              cursor: 'pointer',
            }}
          />
        ))}
        {h ? (
          <>
            <text x={cx} y={cy - 4} textAnchor="middle" fill={h.color} fontSize={19} fontWeight={700} fontFamily="inherit">{h.pct}%</text>
            <text x={cx} y={cy + 13} textAnchor="middle" fill="var(--text-muted)" fontSize={8.5} fontFamily="inherit">{h.visits} visit{h.visits !== 1 ? 's' : ''}</text>
          </>
        ) : (
          <>
            <text x={cx} y={cy - 4} textAnchor="middle" fill="var(--text-primary)" fontSize={20} fontWeight={700} fontFamily="inherit">{total}</text>
            <text x={cx} y={cy + 13} textAnchor="middle" fill="var(--text-subtle)" fontSize={9} fontFamily="inherit">visits</text>
          </>
        )}
      </svg>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {slices.map((s, i) => (
          <div key={i}
            onMouseEnter={() => setHovered(i)}
            onMouseLeave={() => setHovered(null)}
            style={{
              display: 'flex', alignItems: 'center', gap: 8, cursor: 'default',
              opacity: hovered !== null && hovered !== i ? 0.35 : 1,
              transition: 'opacity 0.15s ease',
            }}>
            <div style={{ width: 8, height: 8, borderRadius: 2, background: s.color, flexShrink: 0 }} />
            <div style={{ flex: 1, fontSize: 12, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.domain}</div>
            <div style={{ fontSize: 11, color: hovered === i ? s.color : 'var(--text-muted)', flexShrink: 0, transition: 'color 0.15s ease' }}>{s.pct}%</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { user, isLoading: authLoading, logout } = useAuth();
  const router = useRouter();

  // Redirect to login if not authenticated
  useEffect(() => {
    if (!authLoading && !user) router.replace('/login');
  }, [authLoading, user, router]);

  const [period, setPeriod]       = useState<Period>('daily');
  const [scores, setScores]       = useState<ScoreEntry[]>([]);
  const [insight, setInsight]     = useState<Insight | null>(null);
  const [insightError, setInsightError] = useState<boolean>(false);
  const [insightLoading, setInsightLoading] = useState<boolean>(false);
  const [domains, setDomains]       = useState<Domain[]>([]);
  const [apps, setApps]             = useState<AppUsage[]>([]);
  const [goals, setGoals]           = useState<Goal[]>([]);
  const [loading, setLoading]       = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [activeNav, setActiveNav]   = useState<'overview' | 'goals' | 'focus' | 'reminders' | 'settings'>('overview');
  const [showAddGoal, setShowAddGoal] = useState(false);
  const [addForm, setAddForm]         = useState({ domain: '', label: '', limit_minutes: 60 });
  const [goalSaving, setGoalSaving]   = useState(false);

  // Reminders state
  const [reminders, setReminders]             = useState<Reminder[]>([]);
  const [showAddReminder, setShowAddReminder]   = useState(false);
  const [editingReminderId, setEditingReminderId] = useState<string | null>(null);
  const BLANK_REMINDER_FORM = {
    name: '', type: 'leetcode',
    customType: '',                          // used when type === '__custom__'
    topic: 'arrays', difficulty: 'medium', sheet_url: '',
    message: '', url: '',
    time: '21:00',
    days: [1, 2, 3, 4, 5] as number[],
    use_ollama: false,
    include_link: true,
  };
  const [reminderForm, setReminderForm]       = useState(BLANK_REMINDER_FORM);
  const [reminderSaving, setReminderSaving]   = useState(false);
  const [reminderError, setReminderError]     = useState<string | null>(null);
  const [goalError, setGoalError]     = useState<string | null>(null);
  const [editingGoal, setEditingGoal] = useState<string | null>(null);
  const [editLimit, setEditLimit]     = useState('');
  const mountedRef = useRef(false);

  // Settings
  const [settingsSection, setSettingsSection] = useState<'account' | 'appearance' | 'dashboard' | 'privacy'>('account');
  const [settings, setSettings] = useState({
    displayName: '', email: '',
    theme: 'dark' as 'dark' | 'light' | 'system',
    accentColor: '#6366f1', accentLight: '#8b5cf6',
    showAIInsights: true, showTrend: true,
    showMostVisited: true, showDesktopApps: true, showTabCategories: true,
    trackIncognito: false,
  });

  const updateSettings = (patch: Partial<typeof settings>) => {
    setSettings(prev => {
      const next = { ...prev, ...patch };
      localStorage.setItem('momentum-settings', JSON.stringify(next));
      return next;
    });
  };

  const dataCache    = useRef<Partial<Record<Period, { scores: ScoreEntry[]; domains: Domain[]; apps: AppUsage[]; fetchedAt: number }>>>({});
  const insightCache = useRef<Partial<Record<Period, { insight: Insight | null; insightError: boolean; fetchedAt: number }>>>({});

  // Fetches scores + domains + apps for a given period.
  // silent=true → background refresh (no full-page loader, just a small indicator).
  const fetchPeriodData = useCallback((p: Period, silent: boolean) => {
    if (!silent) setLoading(true);
    Promise.all([
      fetch(`${API}/scores?period=${p}`, { headers: HEADERS }).then(r => r.json()),
      fetch(`${API}/top-domains?period=${p}&limit=5`, { headers: HEADERS }).then(r => r.json()).catch(() => ({ domains: [] })),
      fetch(`${API}/top-apps?period=${p}&limit=5`, { headers: HEADERS }).then(r => r.json()).catch(() => ({ apps: [] })),
    ]).then(([scoresData, domainsData, appsData]) => {
      const s = scoresData.data || [];
      const d = domainsData.domains || [];
      const a = appsData.apps || [];
      dataCache.current[p] = { scores: s, domains: d, apps: a, fetchedAt: Date.now() };
      setScores(s);
      setDomains(d);
      setApps(a);
      setLastUpdated(new Date());
      setRefreshing(false);
      setLoading(false);
    }).catch(() => {
      setRefreshing(false);
      setLoading(false);
    });
  }, []);

  // Restore persisted settings, apply accent color and theme on mount
  useEffect(() => {
    const applyTheme = (theme: string) => {
      const isDark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    };

    const saved = localStorage.getItem('momentum-settings');
    if (!saved) {
      applyTheme('dark');
      return;
    }
    try {
      const s = JSON.parse(saved);
      setSettings(prev => ({ ...prev, ...s }));
      if (s.accentColor) document.documentElement.style.setProperty('--accent', s.accentColor);
      if (s.accentLight) document.documentElement.style.setProperty('--accent-light', s.accentLight);
      applyTheme(s.theme || 'dark');
    } catch {
      applyTheme('dark');
    }
  }, []);

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      delete dataCache.current['daily'];
      delete insightCache.current['daily'];
    }

    const cached = dataCache.current[period];
    const ttl    = period === 'daily' ? ONE_MIN : FIVE_MIN;
    if (cached && Date.now() - cached.fetchedAt < ttl) {
      setScores(cached.scores);
      setDomains(cached.domains);
      setApps(cached.apps);
      setLoading(false);
    } else {
      fetchPeriodData(period, false);
    }

    // ── Insights (slow — Ollama, loads independently) ──
    const cachedInsight = insightCache.current[period];
    if (cachedInsight && Date.now() - cachedInsight.fetchedAt < ttl) {
      setInsight(cachedInsight.insight);
      setInsightError(cachedInsight.insightError);
      setInsightLoading(false);
    } else {
      setInsightLoading(true);
      setInsightError(false);
      fetch(`${API}/insights?period=${period}`, { headers: HEADERS })
        .then(r => { if (!r.ok) throw new Error('failed'); return r.json(); })
        .catch(() => null)
        .then(insightData => {
          insightCache.current[period] = { insight: insightData, insightError: insightData === null, fetchedAt: Date.now() };
          setInsight(insightData);
          setInsightError(insightData === null);
          setInsightLoading(false);
        });
    }
  }, [period, fetchPeriodData]);

  // Auto-refresh — silently re-fetches daily data every 60s.
  useEffect(() => {
    const id = setInterval(() => {
      if (period !== 'daily') return;
      delete dataCache.current['daily'];
      setRefreshing(true);
      fetchPeriodData('daily', true);
    }, ONE_MIN);
    return () => clearInterval(id);
  }, [period, fetchPeriodData]);

  const fetchGoals = useCallback(() => {
    fetch(`${API}/goals`, { headers: HEADERS })
      .then(r => r.json())
      .then(d => setGoals(Array.isArray(d) ? d : []))
      .catch(() => {});
  }, []);

  useEffect(() => { fetchGoals(); }, [fetchGoals]);

  const fetchReminders = useCallback(() => {
    fetch(`${API}/reminders`, { headers: HEADERS })
      .then(r => r.json())
      .then(d => setReminders(Array.isArray(d) ? d : []))
      .catch(() => {});
  }, []);
  useEffect(() => { fetchReminders(); }, [fetchReminders]);
  useEffect(() => {
    if (activeNav !== 'reminders') return;
    fetchReminders();
    const id = setInterval(fetchReminders, 30_000);
    return () => clearInterval(id);
  }, [activeNav, fetchReminders]);

  // Re-fetch goals immediately on tab switch and every 30s while Goals tab is active.
  // This keeps usage percentages and breach status current without a full page reload.
  useEffect(() => {
    if (activeNav !== 'goals') return;
    fetchGoals();
    const id = setInterval(fetchGoals, 30_000);
    return () => clearInterval(id);
  }, [activeNav, fetchGoals]);

  async function createGoal() {
    if (!addForm.domain.trim()) { setGoalError('Domain is required'); return; }
    if (addForm.limit_minutes < 1) { setGoalError('Limit must be at least 1 minute'); return; }
    setGoalSaving(true);
    setGoalError(null);
    try {
      const res = await fetch(`${API}/goals`, {
        method: 'POST',
        headers: { ...HEADERS, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: addForm.domain.trim().replace(/^https?:\/\/(www\.)?/, '').split('/')[0],
          label: addForm.label.trim() || undefined,
          limit_minutes: addForm.limit_minutes,
        }),
      });
      if (res.status === 409) { setGoalError('A goal for this domain already exists'); return; }
      if (!res.ok) throw new Error('Failed to create goal');
      setAddForm({ domain: '', label: '', limit_minutes: 60 });
      setShowAddGoal(false);
      fetchGoals();
    } catch (e) {
      setGoalError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setGoalSaving(false);
    }
  }

  async function deleteGoal(id: string) {
    await fetch(`${API}/goals/${id}`, { method: 'DELETE', headers: HEADERS });
    fetchGoals();
  }

  async function toggleGoal(id: string, active: boolean) {
    await fetch(`${API}/goals/${id}`, {
      method: 'PATCH',
      headers: { ...HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify({ active }),
    });
    fetchGoals();
  }

  async function saveGoalLimit(id: string) {
    const mins = parseInt(editLimit, 10);
    if (isNaN(mins) || mins < 1) return;
    await fetch(`${API}/goals/${id}`, {
      method: 'PATCH',
      headers: { ...HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify({ limit_minutes: mins }),
    });
    setEditingGoal(null);
    fetchGoals();
  }

  const totalProd          = scores.reduce((s, e) => s + e.productive, 0);
  const totalUnprod        = scores.reduce((s, e) => s + e.unproductive, 0);
  const totalNeutral       = scores.reduce((s, e) => s + e.neutral, 0);
  const totalEvents        = scores.reduce((s, e) => s + e.total_events, 0);
  const totalActiveSecs    = scores.reduce((s, e) => s + (e.total_active_seconds ?? 0), 0);
  const totalProdSecs      = scores.reduce((s, e) => s + (e.productive_seconds ?? 0), 0);
  const totalUnprodSecs    = scores.reduce((s, e) => s + (e.unproductive_seconds ?? 0), 0);
  // Time-based productivity percentage (0–100)
  const prodPct      = totalActiveSecs > 0 ? Math.round((totalProdSecs   / totalActiveSecs) * 100) : 0;
  const unprodPct    = totalActiveSecs > 0 ? Math.round((totalUnprodSecs / totalActiveSecs) * 100) : 0;
  const neutralPct   = totalActiveSecs > 0 ? Math.max(0, 100 - prodPct - unprodPct) : 0;
  // Focus time from actual tracked seconds, not event count
  const focusSecs    = totalActiveSecs;
  const focusHours   = Math.floor(focusSecs / 3600);
  const focusMins    = Math.floor((focusSecs % 3600) / 60);

  const chartScores = (() => {
    if (period !== 'daily') return scores;
    // Logical day starts at 4am: the x-axis runs 4am → current hour, wrapping past
    // midnight so a 1am session sits at the end of the day it started, not a new one.
    const CUTOFF = 4;
    const n = new Date();
    const pad = (x: number) => String(x).padStart(2, '0');
    const start = new Date(n);
    if (n.getHours() < CUTOFF) start.setDate(start.getDate() - 1);
    const startStr = `${start.getFullYear()}-${pad(start.getMonth()+1)}-${pad(start.getDate())}`;
    const next = new Date(start); next.setDate(next.getDate() + 1);
    const nextStr = `${next.getFullYear()}-${pad(next.getMonth()+1)}-${pad(next.getDate())}`;
    const byHour: Record<number, ScoreEntry> = {};
    for (const e of scores) {
      const hour = parseInt(e.period_start.replace(' ', 'T').slice(11, 13), 10);
      if (!isNaN(hour)) byHour[hour] = e;
    }
    const hoursSince = ((n.getHours() - CUTOFF) + 24) % 24;
    return Array.from({ length: hoursSince + 1 }, (_, i) => {
      const h = (CUTOFF + i) % 24;
      const dateStr = h >= CUTOFF ? startStr : nextStr;
      return byHour[h] ?? {
        period_start: `${dateStr}T${pad(h)}:00:00`,
        total_events: 0, productive: 0, unproductive: 0, neutral: 0,
        total_active_seconds: 0, productive_seconds: 0, unproductive_seconds: 0,
        productivity_pct: 0,
      } as ScoreEntry;
    });
  })();

  const cumulData = chartScores.map(s => ({ ...s, cumul: s.productivity_pct }));

  const now = new Date();
  const dateStr = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

  // While checking auth, show a minimal loading screen
  if (authLoading || !user) {
    return (
      <div style={{
        minHeight: '100vh', background: 'var(--page-bg)',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 20,
      }}>
        <div style={{
          width: 40, height: 40, borderRadius: 11,
          background: 'linear-gradient(135deg, var(--accent), var(--accent-light))',
          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18,
        }}>⚡</div>
        <Loader />
      </div>
    );
  }

  return (
    <div style={{
      minHeight: '100vh',
      background: 'var(--page-bg)',
      fontFamily: '"SF Pro Display", -apple-system, BlinkMacSystemFont, sans-serif',
      color: 'var(--text-primary)',
      WebkitFontSmoothing: 'antialiased',
    }}>
      <PageLoader visible={loading} />
      <style>{`
        @keyframes fadeUp {
          from { opacity: 0; transform: translateY(16px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes boltPulse {
          0%, 100% { opacity: 0.15; transform: scale(0.9); }
          50%       { opacity: 1;    transform: scale(1.15); }
        }
        @keyframes boltGlow {
          0%, 100% { box-shadow: 0 0 0px rgba(99,102,241,0); }
          50%       { box-shadow: 0 0 24px rgba(99,102,241,0.6); }
        }
        @keyframes shimmer {
          0%   { background-position: -200% 0; }
          100% { background-position: 200% 0; }
        }
        .fade-up { animation: fadeUp 0.45s cubic-bezier(0.16,1,0.3,1) forwards; }
        .card {
          background: var(--card-bg);
          border: 1px solid var(--card-border);
          border-radius: 16px;
        }
        .card-hover { transition: border-color 0.2s, background 0.2s; }
        .card-hover:hover {
          border-color: var(--toggle-off);
          background: var(--surface-2);
        }
        .nav-btn {
          padding: 6px 16px;
          border-radius: 8px;
          border: none;
          cursor: pointer;
          font-size: 13px;
          font-weight: 500;
          font-family: inherit;
          transition: all 0.15s;
          letter-spacing: -0.1px;
        }
        .period-btn {
          padding: 5px 14px;
          border-radius: 6px;
          border: none;
          cursor: pointer;
          font-size: 12px;
          font-weight: 500;
          font-family: inherit;
          transition: all 0.15s;
        }
        .domain-row { transition: background 0.15s; border-radius: 10px; }
        .domain-row:hover { background: var(--surface); }
        .bolt-icon {
          animation: boltPulse 1.4s ease-in-out infinite, boltGlow 1.4s ease-in-out infinite;
        }
        .shimmer-line {
          background: linear-gradient(90deg,
            rgba(255,255,255,0.04) 25%,
            rgba(255,255,255,0.09) 50%,
            rgba(255,255,255,0.04) 75%
          );
          background-size: 200% 100%;
          animation: shimmer 1.8s ease-in-out infinite;
          border-radius: 4px;
        }
        ::-webkit-scrollbar { width: 0; }
      `}</style>

      {/* Nav */}
      <nav style={{
        position: 'sticky', top: 0, zIndex: 100,
        background: 'color-mix(in srgb, var(--page-bg) 85%, transparent)',
        backdropFilter: 'blur(24px)',
        borderBottom: '1px solid var(--divider)',
        padding: '0 32px',
        height: 52,
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{
            width: 26, height: 26, borderRadius: 7,
            background: 'linear-gradient(135deg, var(--accent), var(--accent-light))',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 13,
          }}>⚡</div>
          <span style={{ fontSize: 14, fontWeight: 600, letterSpacing: '-0.3px', color: 'var(--text-primary)' }}>Momentum</span>
          {settings.displayName && (
            <span style={{ fontSize: 12, color: 'var(--text-subtle)', marginLeft: 2 }}>· {settings.displayName}</span>
          )}
        </div>

        <div style={{ display: 'flex', gap: 2, background: 'var(--surface)', borderRadius: 10, padding: 3 }}>
          {(['overview', 'goals', 'focus', 'reminders'] as const).map(tab => (
            <button key={tab} className="nav-btn" onClick={() => setActiveNav(tab)} style={{
              background: activeNav === tab ? 'var(--surface-2)' : 'transparent',
              color: activeNav === tab ? 'var(--text-primary)' : 'var(--text-muted)',
            }}>
              {tab.charAt(0).toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </div>

        <button onClick={() => setActiveNav('settings')} title="Settings" style={{
          width: 38, height: 38, borderRadius: 10, border: 'none', cursor: 'pointer',
          background: activeNav === 'settings' ? 'var(--surface-2)' : 'transparent',
          color: activeNav === 'settings' ? 'var(--text-primary)' : 'var(--text-label)',
          fontSize: 22, display: 'flex', alignItems: 'center', justifyContent: 'center',
          transition: 'background 0.15s, color 0.15s',
        }}>⚙</button>

      </nav>

      <main style={{ maxWidth: 1100, margin: '0 auto', padding: '36px 32px 80px' }}>

        {/* Title + period selector (Overview only) */}
        <div className="fade-up" style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 32 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <h1 style={{ fontSize: 32, fontWeight: 700, letterSpacing: '-0.8px', margin: 0, color: 'var(--text-primary)' }}>
                {activeNav === 'overview' ? PERIOD_LABELS[period] : activeNav.charAt(0).toUpperCase() + activeNav.slice(1)}
              </h1>
              {activeNav === 'overview' && period === 'daily' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 4 }}>
                  <div style={{
                    width: 6, height: 6, borderRadius: '50%',
                    background: refreshing ? '#f59e0b' : '#34d399',
                    boxShadow: refreshing ? '0 0 6px #f59e0b' : '0 0 6px #34d399',
                    transition: 'all 0.4s ease',
                  }} />
                  <span style={{ fontSize: 11, color: 'var(--text-subtle)', fontWeight: 500 }}>
                    {refreshing ? 'Refreshing…' : lastUpdated ? `Updated ${formatTimeAgo(lastUpdated)}` : 'Live'}
                  </span>
                </div>
              )}
            </div>
            <p style={{ color: 'var(--text-muted)', fontSize: 14, margin: '4px 0 0' }}>{dateStr}</p>
          </div>
          {activeNav === 'overview' && (
            <div style={{ display: 'flex', gap: 2, background: 'var(--surface)', borderRadius: 8, padding: 3 }}>
              {(['daily', 'weekly', 'monthly', 'yearly'] as Period[]).map(p => (
                <button key={p} className="period-btn" onClick={() => setPeriod(p)} style={{
                  background: period === p ? 'var(--surface-2)' : 'transparent',
                  color: period === p ? 'var(--text-primary)' : 'var(--text-muted)',
                  textTransform: 'capitalize',
                }}>{p}</button>
              ))}
            </div>
          )}
        </div>

        {activeNav === 'overview' && (
          <>
            {/* Stat cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: 10 }}
              className="fade-up">

              {!loading && (
                <>
                  {/* Score */}
                  <div className="card" style={{ padding: '22px 24px' }}>
                    <div style={{ fontSize: 11, fontWeight: 500, letterSpacing: '0.08em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 10 }}>
                      Productivity Score
                    </div>
                    <div style={{
                      fontSize: 42, fontWeight: 700, letterSpacing: '-2px', lineHeight: 1,
                      color: prodPct >= 60 ? '#34d399' : prodPct >= 30 ? '#fbbf24' : prodPct > 0 ? '#f87171' : 'var(--text-muted)',
                    }}>
                      {totalActiveSecs > 0 ? `${prodPct}%` : '—'}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginTop: 8 }}>
                      of active time productive
                    </div>
                  </div>

                  {/* Total Events */}
                  <div className="card" style={{ padding: '22px 24px' }}>
                    <div style={{ fontSize: 11, fontWeight: 500, letterSpacing: '0.08em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 10 }}>
                      Total Events
                    </div>
                    <div style={{ fontSize: 42, fontWeight: 700, letterSpacing: '-2px', lineHeight: 1, color: 'var(--text-primary)' }}>
                      {totalEvents}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginTop: 8 }}>
                      {PERIOD_LABELS[period].toLowerCase()}
                    </div>
                  </div>

                  {/* Focus Time */}
                  <div className="card" style={{ padding: '22px 24px' }}>
                    <div style={{ fontSize: 11, fontWeight: 500, letterSpacing: '0.08em', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 10 }}>
                      Focus Time
                    </div>
                    <div style={{ fontSize: 42, fontWeight: 700, letterSpacing: '-2px', lineHeight: 1, color: 'var(--text-primary)' }}>
                      {focusSecs > 0 ? (focusHours > 0 ? `${focusHours}h ${focusMins}m` : `${focusMins}m`) : '—'}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginTop: 8 }}>
                      active {PERIOD_LABELS[period].toLowerCase()}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Split color bar */}
            {!loading && totalEvents > 0 && (
              <div className="card fade-up" style={{ padding: '16px 24px', marginBottom: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <span style={{ fontSize: 11, fontWeight: 500, letterSpacing: '0.06em', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                    Productive vs Unproductive
                  </span>
                  <div style={{ display: 'flex', gap: 16, fontSize: 12, color: 'var(--text-label)' }}>
                    <span style={{ color: '#34d399' }}>{totalProd} productive</span>
                    <span>·</span>
                    <span>{totalNeutral} neutral</span>
                    <span>·</span>
                    <span style={{ color: '#f87171' }}>{totalUnprod} unproductive</span>
                  </div>
                </div>
                <div style={{ display: 'flex', height: 8, borderRadius: 999, overflow: 'hidden', gap: 1 }}>
                  {prodPct > 0 && (
                    <div style={{ width: `${prodPct}%`, background: 'linear-gradient(90deg, #34d399, #10b981)', transition: 'width 0.6s ease' }} />
                  )}
                  {neutralPct > 0 && (
                    <div style={{ width: `${neutralPct}%`, background: 'var(--toggle-off)', transition: 'width 0.6s ease' }} />
                  )}
                  {unprodPct > 0 && (
                    <div style={{ width: `${unprodPct}%`, background: 'linear-gradient(90deg, #ef4444, #f87171)', transition: 'width 0.6s ease' }} />
                  )}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 11 }}>
                  <span style={{ color: '#34d399', fontWeight: 600 }}>{prodPct}% productive</span>
                  <span style={{ color: 'var(--text-subtle)' }}>{neutralPct}% neutral</span>
                  <span style={{ color: '#f87171', fontWeight: 600 }}>{unprodPct}% unproductive</span>
                </div>
              </div>
            )}

            {/* Charts row */}
            <div style={{ display: 'grid', gridTemplateColumns: settings.showTrend ? '1fr 300px' : '1fr', gap: 10, marginBottom: 10 }}>

              {/* Area chart */}
              <div className="card fade-up" style={{ padding: '24px 24px 14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.3px', color: 'var(--text-primary)' }}>Score over time</div>
                    <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginTop: 3 }}>
                      {period === 'daily' ? 'Activity composition by hour' : `Per ${period === 'yearly' ? 'month' : 'day'}`}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 14, fontSize: 11, color: 'var(--text-muted)', paddingTop: 2 }}>
                    {[
                      { color: '#34d399', label: 'Productive' },
                      { color: '#888780', label: 'Neutral', opacity: 0.5 },
                      { color: '#f87171', label: 'Unproductive' },
                    ].map(({ color, label, opacity }) => (
                      <span key={label} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                        <span style={{ width: 10, height: 10, borderRadius: 2, background: color, opacity: opacity ?? 0.8, display: 'inline-block' }} />
                        {label}
                      </span>
                    ))}
                  </div>
                </div>

                {loading ? null : chartScores.length === 0 ? (
                  <div style={{ height: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-subtle)', fontSize: 13 }}>No data yet</div>
                ) : (
                  <ResponsiveContainer width="100%" height={200}>
                    <ComposedChart data={chartScores} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
                      <defs>
                        <linearGradient id="gProd" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#34d399" stopOpacity={0.5} />
                          <stop offset="100%" stopColor="#34d399" stopOpacity={0.1} />
                        </linearGradient>
                        <linearGradient id="gNeutral" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#888780" stopOpacity={0.3} />
                          <stop offset="100%" stopColor="#888780" stopOpacity={0.05} />
                        </linearGradient>
                        <linearGradient id="gUnprod" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#f87171" stopOpacity={0.5} />
                          <stop offset="100%" stopColor="#f87171" stopOpacity={0.1} />
                        </linearGradient>
                      </defs>
                      <XAxis
                        dataKey="period_start"
                        tickFormatter={s => formatLabel(s, period)}
                        tick={{ fill: 'var(--text-subtle)', fontSize: 10, fontFamily: 'inherit' }}
                        axisLine={false} tickLine={false}
                        interval={period === 'daily' ? 2 : 0}
                      />
                      <YAxis hide />
                      <Tooltip content={<ScoreTooltip period={period} />} cursor={{ stroke: 'var(--divider)', strokeWidth: 1 }} />
                      <ReferenceLine y={0} stroke="var(--divider)" strokeWidth={1} />
                      <Area type="monotone" dataKey="productive" stroke="#34d399" strokeWidth={1.5} fill="url(#gProd)" stackId="1" dot={false} activeDot={false} />
                      <Area type="monotone" dataKey="neutral" stroke="rgba(136,135,128,0.4)" strokeWidth={1} fill="url(#gNeutral)" stackId="1" dot={false} activeDot={false} />
                      <Area type="monotone" dataKey="unproductive" stroke="#f87171" strokeWidth={1.5} fill="url(#gUnprod)" stackId="1" dot={false} activeDot={false} />
                      <Bar dataKey="total_events" fill="transparent" isAnimationActive={false} activeBar={{ fill: 'var(--surface)', stroke: 'none' }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                )}
              </div>

              {/* Trend */}
              {settings.showTrend && <div className="card fade-up" style={{ padding: '24px 20px 14px' }}>
                <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.3px', color: 'var(--text-primary)', marginBottom: 3 }}>Trend</div>
                <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginBottom: 20 }}>Cumulative score</div>
                {loading ? null : cumulData.length > 0 ? (
                  <ResponsiveContainer width="100%" height={200}>
                    <AreaChart data={cumulData} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
                      <defs>
                        <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" style={{ stopColor: 'var(--accent)', stopOpacity: 0.25 }} />
                          <stop offset="100%" style={{ stopColor: 'var(--accent)', stopOpacity: 0 }} />
                        </linearGradient>
                      </defs>
                      <XAxis hide />
                      <YAxis hide />
                      <Tooltip content={<ScoreTooltip period={period} />} cursor={{ stroke: 'rgba(99,102,241,0.2)', strokeWidth: 1 }} />
                      <Area type="monotone" dataKey="cumul" stroke="var(--accent)" strokeWidth={2} fill="url(#areaFill)" dot={false} activeDot={{ r: 4, fill: 'var(--accent)', strokeWidth: 0 }} />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div style={{ height: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-subtle)', fontSize: 13 }}>No data</div>
                )}
              </div>}
            </div>

            {/* AI Insight — full width */}
            {settings.showAIInsights && <div className="card fade-up" style={{ padding: '20px 24px', marginBottom: 10, position: 'relative', overflow: 'hidden' }}>
              <div style={{ position: 'absolute', top: -30, right: -30, width: 120, height: 120, borderRadius: '50%', background: 'radial-gradient(circle, rgba(99,102,241,0.07) 0%, transparent 70%)', pointerEvents: 'none' }} />
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
                <div style={{ width: 22, height: 22, borderRadius: 6, background: 'linear-gradient(135deg, var(--accent), var(--accent-light))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11 }}>✦</div>
                <span style={{ fontSize: 14, fontWeight: 600, letterSpacing: '-0.3px', color: 'var(--text-primary)' }}>AI Insight</span>
                <span style={{ fontSize: 12, color: 'var(--text-subtle)', marginLeft: 2 }}>· {PERIOD_LABELS[period].toLowerCase()}</span>
                {insight && (
                  <div style={{ display: 'flex', gap: 10, marginLeft: 'auto', fontSize: 11 }}>
                    <span style={{ color: 'var(--text-subtle)' }}>{insight.stats.total_events} events</span>
                    <span style={{ color: 'var(--text-subtle)' }}>·</span>
                    <span style={{ color: '#34d399', fontWeight: 600 }}>{insight.stats.productivity_pct ?? 0}% score</span>
                  </div>
                )}
              </div>
              {insightLoading ? (
                <InsightUnavailable reason="loading" />
              ) : insightError ? (
                <InsightUnavailable reason="offline" />
              ) : insight ? (
                insight.insight !== null && typeof insight.insight === 'object'
                  ? <InsightCards data={insight.insight as StructuredInsight} />
                  : <p style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.7, margin: 0 }}>
                      {typeof insight.insight === 'string' ? insight.insight : '—'}
                    </p>
              ) : (
                <InsightUnavailable reason="no-data" />
              )}
            </div>}

            {/* Bottom row */}
            <div style={{ display: 'grid', gridTemplateColumns: [settings.showMostVisited, settings.showDesktopApps, settings.showTabCategories].filter(Boolean).length === 1 ? '1fr' : [settings.showMostVisited, settings.showDesktopApps, settings.showTabCategories].filter(Boolean).length === 2 ? '1fr 1fr' : '1fr 1fr 1fr', gap: 10 }}>

              {/* Most visited */}
              {settings.showMostVisited && <MostVisitedCard period={period} />}

              {/* Desktop Apps */}
              {settings.showDesktopApps && <div className="card fade-up" style={{ padding: '24px' }}>
                <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.3px', color: 'var(--text-primary)', marginBottom: 3 }}>Desktop Apps</div>
                <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginBottom: 20 }}>
                  Top 5 apps {PERIOD_LABELS[period].toLowerCase()}
                </div>
                {loading ? null : apps.length === 0 ? (
                  <div style={{ color: 'var(--text-subtle)', fontSize: 13, textAlign: 'center', padding: '24px 0' }}>
                    <div style={{ fontSize: 24, marginBottom: 8 }}>🖥</div>
                    No app data yet — run the macOS tracker
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    {(() => {
                      const hasDuration = apps.some(a => a.total_seconds > 0);
                      const maxVal = hasDuration
                        ? (apps[0]?.total_seconds || 1)
                        : (apps[0]?.session_count || 1);
                      return apps.map((a, i) => {
                        const val = hasDuration ? a.total_seconds : a.session_count;
                        const pct = Math.round((val / maxVal) * 100);
                        const color = a.label === 'productive' ? '#34d399' : a.label === 'unproductive' ? '#f87171' : '#888888';
                        const metric = hasDuration ? formatSeconds(a.total_seconds) : `${a.session_count}x`;
                        return (
                          <div key={a.app_name} className="domain-row" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 6px' }}>
                            <div style={{
                              width: 22, height: 22, borderRadius: 6,
                              background: 'var(--surface)', border: '1px solid var(--card-border)',
                              display: 'flex', alignItems: 'center', justifyContent: 'center',
                              fontSize: 11, fontWeight: 600, color: 'var(--text-subtle)', flexShrink: 0,
                            }}>{i + 1}</div>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)', marginBottom: 5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {a.app_name}
                              </div>
                              <div style={{ height: 3, background: 'var(--surface-2)', borderRadius: 999, overflow: 'hidden' }}>
                                <div style={{ height: '100%', borderRadius: 999, width: `${pct}%`, background: color, transition: 'width 0.6s ease' }} />
                              </div>
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--text-subtle)', flexShrink: 0 }}>{metric}</div>
                            <div style={{
                              fontSize: 10, fontWeight: 600, padding: '2px 8px', borderRadius: 5,
                              background: a.label === 'productive' ? 'rgba(52,211,153,0.1)' : a.label === 'unproductive' ? 'rgba(248,113,113,0.1)' : 'var(--surface)',
                              color: a.label === 'productive' ? '#34d399' : a.label === 'unproductive' ? '#f87171' : 'var(--text-subtle)',
                              letterSpacing: '0.02em',
                            }}>{a.label}</div>
                          </div>
                        );
                      });
                    })()}
                  </div>
                )}
              </div>}

              {/* Tab Categories */}
              {settings.showTabCategories && <TabCategoriesCard period={period} currentDomains={domains} />}
            </div>
          </>
        )}

        {activeNav === 'goals' && (
          <div className="fade-up">

            {/* Header row */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div style={{ fontSize: 13, color: 'var(--text-subtle)' }}>
                {goals.length} goal{goals.length !== 1 ? 's' : ''} · resets daily at 4 AM
              </div>
              <button onClick={() => { setShowAddGoal(v => !v); setGoalError(null); }} style={{
                display: 'flex', alignItems: 'center', gap: 6,
                padding: '7px 14px', borderRadius: 8, border: '1px solid rgba(99,102,241,0.35)',
                background: showAddGoal ? 'rgba(99,102,241,0.18)' : 'rgba(99,102,241,0.08)',
                color: '#818cf8', fontSize: 13, fontWeight: 500, fontFamily: 'inherit', cursor: 'pointer',
                transition: 'all 0.15s',
              }}>
                <span style={{ fontSize: 16, lineHeight: 1 }}>{showAddGoal ? '×' : '+'}</span> {showAddGoal ? 'Cancel' : 'Add Goal'}
              </button>
            </div>

            {/* Add Goal form */}
            {showAddGoal && (
              <div className="card" style={{ padding: '20px 24px', marginBottom: 12, borderColor: 'rgba(99,102,241,0.2)' }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 14 }}>New Screen Time Goal</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 10, alignItems: 'end' }}>
                  <div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 5 }}>Domain</div>
                    <input
                      value={addForm.domain}
                      onChange={e => setAddForm(f => ({ ...f, domain: e.target.value }))}
                      onKeyDown={e => e.key === 'Enter' && createGoal()}
                      placeholder="instagram.com"
                      style={{
                        width: '100%', padding: '8px 12px', borderRadius: 8, boxSizing: 'border-box',
                        background: 'var(--surface)', border: '1px solid var(--card-border)',
                        color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit', outline: 'none',
                      }}
                    />
                  </div>
                  <div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 5 }}>Label (optional)</div>
                    <input
                      value={addForm.label}
                      onChange={e => setAddForm(f => ({ ...f, label: e.target.value }))}
                      onKeyDown={e => e.key === 'Enter' && createGoal()}
                      placeholder="Instagram"
                      style={{
                        width: '100%', padding: '8px 12px', borderRadius: 8, boxSizing: 'border-box',
                        background: 'var(--surface)', border: '1px solid var(--card-border)',
                        color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit', outline: 'none',
                      }}
                    />
                  </div>
                  <div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 5 }}>Daily limit (min)</div>
                    <input
                      type="number" min={1}
                      value={addForm.limit_minutes}
                      onChange={e => setAddForm(f => ({ ...f, limit_minutes: parseInt(e.target.value) || 1 }))}
                      onKeyDown={e => e.key === 'Enter' && createGoal()}
                      style={{
                        width: 90, padding: '8px 12px', borderRadius: 8, boxSizing: 'border-box',
                        background: 'var(--surface)', border: '1px solid var(--card-border)',
                        color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit', outline: 'none',
                      }}
                    />
                  </div>
                </div>
                {goalError && (
                  <div style={{ marginTop: 10, fontSize: 12, color: '#f87171' }}>{goalError}</div>
                )}
                <div style={{ marginTop: 14, display: 'flex', gap: 8 }}>
                  <button onClick={createGoal} disabled={goalSaving} style={{
                    padding: '7px 18px', borderRadius: 8, border: 'none',
                    background: 'var(--accent)', color: '#fff',
                    fontSize: 13, fontWeight: 500, fontFamily: 'inherit', cursor: goalSaving ? 'wait' : 'pointer',
                    opacity: goalSaving ? 0.6 : 1,
                  }}>
                    {goalSaving ? 'Saving…' : 'Save Goal'}
                  </button>
                </div>
              </div>
            )}

            {/* Goal cards */}
            {goals.length === 0 && !showAddGoal ? (
              <div className="card" style={{ padding: '56px 48px', textAlign: 'center' }}>
                <div style={{ fontSize: 36, marginBottom: 12 }}>🎯</div>
                <div style={{ fontSize: 16, fontWeight: 600, letterSpacing: '-0.3px', marginBottom: 6, color: 'var(--text-primary)' }}>No goals yet</div>
                <div style={{ fontSize: 13, color: 'var(--text-subtle)' }}>Set a daily screen time limit for any site. The extension will block it once you hit the limit.</div>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                {goals.map(goal => (
                  <div key={goal.id} className="card" style={{ padding: '22px 24px' }}>
                    {/* Title row */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.3px', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{goal.label}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 2 }}>{goal.domain}</div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, marginLeft: 10 }}>
                        <div style={{
                          fontSize: 10, fontWeight: 600, padding: '3px 8px', borderRadius: 5, letterSpacing: '0.04em',
                          background: goal.breached ? 'rgba(248,113,113,0.12)' : goal.active ? 'rgba(52,211,153,0.1)' : 'var(--surface)',
                          color: goal.breached ? '#f87171' : goal.active ? '#34d399' : 'var(--text-subtle)',
                        }}>
                          {goal.breached ? 'LIMIT HIT' : goal.active ? 'ACTIVE' : 'PAUSED'}
                        </div>
                      </div>
                    </div>

                    {/* Progress bar */}
                    <div style={{ marginBottom: 14 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-subtle)', marginBottom: 7 }}>
                        <span>{Math.round(goal.used_minutes)} min used</span>
                        {editingGoal === goal.id ? (
                          <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <input
                              type="number" min={1} value={editLimit}
                              onChange={e => setEditLimit(e.target.value)}
                              onKeyDown={e => { if (e.key === 'Enter') saveGoalLimit(goal.id); if (e.key === 'Escape') setEditingGoal(null); }}
                              autoFocus
                              style={{
                                width: 54, padding: '2px 6px', borderRadius: 5,
                                background: 'var(--surface-2)', border: '1px solid rgba(99,102,241,0.4)',
                                color: 'var(--text-primary)', fontSize: 11, fontFamily: 'inherit', outline: 'none',
                              }}
                            />
                            <span style={{ color: 'var(--text-subtle)' }}>min</span>
                            <button onClick={() => saveGoalLimit(goal.id)} style={{ background: 'none', border: 'none', color: '#34d399', cursor: 'pointer', fontSize: 13, padding: '0 2px' }}>✓</button>
                            <button onClick={() => setEditingGoal(null)} style={{ background: 'none', border: 'none', color: 'var(--text-subtle)', cursor: 'pointer', fontSize: 13, padding: '0 2px' }}>✕</button>
                          </span>
                        ) : (
                          <button onClick={() => { setEditingGoal(goal.id); setEditLimit(String(goal.limit_minutes)); }} style={{
                            background: 'none', border: 'none', color: 'var(--text-subtle)', cursor: 'pointer',
                            fontSize: 11, fontFamily: 'inherit', padding: 0,
                          }}>
                            {goal.limit_minutes} min limit ✎
                          </button>
                        )}
                      </div>
                      <div style={{ height: 6, background: 'var(--surface-2)', borderRadius: 999, overflow: 'hidden' }}>
                        <div style={{
                          height: '100%', borderRadius: 999,
                          width: `${Math.min(100, goal.usage_pct)}%`,
                          background: goal.usage_pct >= 100 ? '#ef4444' : goal.usage_pct >= 80 ? '#f59e0b' : '#34d399',
                          transition: 'width 0.8s ease',
                        }} />
                      </div>
                    </div>

                    {/* Bottom row: % + actions */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{
                        fontSize: 28, fontWeight: 700, letterSpacing: '-1px',
                        color: goal.usage_pct >= 100 ? '#f87171' : goal.usage_pct >= 80 ? '#f59e0b' : '#f0f0f2',
                      }}>
                        {goal.usage_pct}%
                        <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--text-subtle)', marginLeft: 6, letterSpacing: 0 }}>
                          {goal.limit_minutes - Math.round(goal.used_minutes) > 0
                            ? `${goal.limit_minutes - Math.round(goal.used_minutes)} min left`
                            : 'exceeded'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          onClick={() => toggleGoal(goal.id, !goal.active)}
                          title={goal.active ? 'Pause goal' : 'Resume goal'}
                          style={{
                            padding: '5px 10px', borderRadius: 7, border: '1px solid var(--card-border)',
                            background: 'var(--surface)', color: 'var(--text-muted)',
                            fontSize: 12, fontFamily: 'inherit', cursor: 'pointer',
                          }}>
                          {goal.active ? 'Pause' : 'Resume'}
                        </button>
                        <button
                          onClick={() => { if (confirm(`Delete goal for ${goal.domain}?`)) deleteGoal(goal.id); }}
                          title="Delete goal"
                          style={{
                            padding: '5px 8px', borderRadius: 7, border: '1px solid rgba(248,113,113,0.15)',
                            background: 'rgba(248,113,113,0.05)', color: 'rgba(248,113,113,0.6)',
                            fontSize: 12, fontFamily: 'inherit', cursor: 'pointer',
                          }}>
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}


        {activeNav === 'reminders' && (
          <div className="fade-up">

            {/* ── Header ── */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div style={{ fontSize: 13, color: 'var(--text-subtle)' }}>
                {reminders.length} reminder{reminders.length !== 1 ? 's' : ''} · fired via Chrome notification
              </div>
              {!editingReminderId && (
                <button onClick={() => { setShowAddReminder(v => !v); setReminderError(null); if (showAddReminder) setReminderForm(BLANK_REMINDER_FORM); }} style={{
                  display: 'flex', alignItems: 'center', gap: 6,
                  padding: '7px 14px', borderRadius: 8, border: '1px solid rgba(99,102,241,0.35)',
                  background: showAddReminder ? 'rgba(99,102,241,0.18)' : 'rgba(99,102,241,0.08)',
                  color: '#818cf8', fontSize: 13, fontWeight: 500, fontFamily: 'inherit', cursor: 'pointer',
                }}>
                  <span style={{ fontSize: 16, lineHeight: 1 }}>{showAddReminder ? '×' : '+'}</span>
                  {showAddReminder ? 'Cancel' : 'Add Reminder'}
                </button>
              )}
            </div>

            {/* ── Add / Edit Reminder form ── */}
            {(showAddReminder || editingReminderId !== null) && (() => {
              const inp: React.CSSProperties = {
                width: '100%', background: 'var(--surface)', border: '1px solid var(--card-border)',
                borderRadius: 8, padding: '8px 12px', color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit',
              };
              const lbl: React.CSSProperties = { fontSize: 11, color: 'var(--text-label)', marginBottom: 5 };
              const col = (span = 1) => ({ gridColumn: `span ${span}` } as React.CSSProperties);
              const rf = reminderForm;
              const dayLabels = ['M','T','W','T','F','S','S'];
              // cron weekday for each circle: Mon=1…Sat=6, Sun=0
              const dayValues = [1, 2, 3, 4, 5, 6, 0];
              const toggleDay = (d: number) =>
                setReminderForm(f => ({
                  ...f,
                  days: f.days.includes(d) ? f.days.filter(x => x !== d) : [...f.days, d],
                }));
              // Derive the "actual" type string to send to the backend
              const actualType = rf.type === '__custom__' ? (rf.customType.trim() || 'custom') : rf.type;
              const isLeetcode  = actualType === 'leetcode';
              const typeIcon    = REMINDER_TYPES.find(t => t.value === rf.type)?.icon || '⏰';

              // notification preview content
              const previewTopic = LEETCODE_TOPICS.find(t => t.value === rf.topic);
              const previewEmoji = TOPIC_EMOJI[rf.topic] || '💡';
              const previewDiff  = rf.difficulty === 'any' || !rf.difficulty ? '' : ` — ${rf.difficulty.charAt(0).toUpperCase() + rf.difficulty.slice(1)}`;
              const previewTitle = isLeetcode ? `🧠 ${rf.name || 'Nightly LeetCode'}` : `${typeIcon} ${rf.name || 'My Reminder'}`;
              const previewBody  = isLeetcode
                ? `LeetCode — ${previewTopic?.label || 'Arrays'} ${previewEmoji}`
                : (rf.message || 'Time to do the thing!');
              const previewSub   = isLeetcode ? `Tonight: Kth Smallest Element in a BST${previewDiff}` : '';

              return (
                <div className="card" style={{ padding: '22px 24px', marginBottom: 12, borderColor: 'rgba(99,102,241,0.2)' }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 14 }}>
                    {editingReminderId ? '✏️ Edit Reminder' : '+ New Reminder'}
                  </div>

                  {/* Row 1 — Name */}
                  <div style={{ marginBottom: 12 }}>
                    <div style={lbl}>Name</div>
                    <input value={rf.name} onChange={e => setReminderForm(f => ({ ...f, name: e.target.value }))}
                      placeholder="e.g. Nightly LeetCode" style={inp} />
                  </div>

                  {/* Row 2 — Type + topic/difficulty (LeetCode) or message/link (others) */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 10, marginBottom: isLeetcode ? 12 : 4 }}>
                    <div>
                      <div style={lbl}>Type</div>
                      <select value={rf.type} onChange={e => setReminderForm(f => ({ ...f, type: e.target.value }))} style={inp}>
                        {REMINDER_TYPES.map(t => <option key={t.value} value={t.value}>{t.icon} {t.label}</option>)}
                      </select>
                    </div>
                    {isLeetcode ? (<>
                      <div>
                        <div style={lbl}>Topic / category</div>
                        <select value={rf.topic} onChange={e => setReminderForm(f => ({ ...f, topic: e.target.value }))} style={inp}>
                          {LEETCODE_TOPICS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                        </select>
                      </div>
                      <div>
                        <div style={lbl}>Difficulty</div>
                        <select value={rf.difficulty} onChange={e => setReminderForm(f => ({ ...f, difficulty: e.target.value }))} style={inp}>
                          <option value="any">Any</option>
                          <option value="easy">Easy</option>
                          <option value="medium">Medium</option>
                          <option value="hard">Hard</option>
                        </select>
                      </div>
                    </>) : (<>
                      <div style={col(2)}>
                        {rf.type === '__custom__' ? (<>
                          <div style={lbl}>Custom type label</div>
                          <input value={rf.customType} onChange={e => setReminderForm(f => ({ ...f, customType: e.target.value }))}
                            placeholder="e.g. System Design Review" style={inp} />
                        </>) : (<>
                          <div style={lbl}>Message</div>
                          <input value={rf.message} onChange={e => setReminderForm(f => ({ ...f, message: e.target.value }))}
                            placeholder="Time to review system design!" style={inp} />
                        </>)}
                      </div>
                    </>)}
                  </div>

                  {/* Row 3 — Fire time + Day circles */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: 20, alignItems: 'start', marginBottom: 12 }}>
                    <div>
                      <div style={lbl}>Fire time</div>
                      <input type="time" value={rf.time}
                        onChange={e => setReminderForm(f => ({ ...f, time: e.target.value }))}
                        style={{ ...inp, width: 'auto', colorScheme: 'dark' }} />
                    </div>
                    <div>
                      <div style={lbl}>Repeat on</div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {dayLabels.map((label, i) => {
                          const d = dayValues[i];
                          const active = rf.days.includes(d);
                          return (
                            <button key={i} type="button" onClick={() => toggleDay(d)} style={{
                              width: 34, height: 34, borderRadius: '50%', fontFamily: 'inherit',
                              background: active ? 'var(--accent)' : 'var(--surface-2)',
                              color: active ? '#fff' : 'var(--text-muted)',
                              border: active ? '1px solid var(--accent)' : '1px solid var(--card-border)',
                              fontSize: 12, fontWeight: 600, cursor: 'pointer',
                            }}>{label}</button>
                          );
                        })}
                        <span style={{ alignSelf: 'center', fontSize: 12, color: 'var(--text-subtle)', marginLeft: 4 }}>
                          {fmtDays(rf.days)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Row 4 — Sheet URL (LeetCode) or Link (others) */}
                  {isLeetcode ? (
                    <div style={{ marginBottom: 12 }}>
                      <div style={lbl}>Tracking sheet URL (optional)</div>
                      <input value={rf.sheet_url} onChange={e => setReminderForm(f => ({ ...f, sheet_url: e.target.value }))}
                        placeholder="https://docs.google.com/…" style={inp} />
                    </div>
                  ) : (
                    <div style={{ marginBottom: 12 }}>
                      <div style={lbl}>Link (optional)</div>
                      <input value={rf.url} onChange={e => setReminderForm(f => ({ ...f, url: e.target.value }))}
                        placeholder="https://…" style={inp} />
                    </div>
                  )}

                  {/* Toggles */}
                  <div style={{ border: '1px solid var(--card-border)', borderRadius: 10, overflow: 'hidden', marginBottom: 16 }}>
                    {isLeetcode && (
                      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid var(--divider)', cursor: 'pointer' }}>
                        <div>
                          <div style={{ fontSize: 13, color: '#e2e2e8', fontWeight: 500 }}>Pick problem via Ollama</div>
                          <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 2 }}>Uses local AI to suggest a problem from your topic</div>
                        </div>
                        <input type="checkbox" checked={rf.use_ollama} onChange={e => setReminderForm(f => ({ ...f, use_ollama: e.target.checked }))}
                          style={{ width: 16, height: 16, accentColor: 'var(--accent)', cursor: 'pointer' }} />
                      </label>
                    )}
                    <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', cursor: 'pointer' }}>
                      <div>
                        <div style={{ fontSize: 13, color: '#e2e2e8', fontWeight: 500 }}>Include problem link in notification</div>
                        <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 2 }}>Adds an &ldquo;Open Problem&rdquo; button to the Chrome notification</div>
                      </div>
                      <input type="checkbox" checked={rf.include_link} onChange={e => setReminderForm(f => ({ ...f, include_link: e.target.checked }))}
                        style={{ width: 16, height: 16, accentColor: 'var(--accent)', cursor: 'pointer' }} />
                    </label>
                  </div>

                  {reminderError && <div style={{ color: '#f87171', fontSize: 12, marginBottom: 10 }}>{reminderError}</div>}

                  {/* Actions */}
                  <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginBottom: 20 }}>
                    <button onClick={() => {
                      setShowAddReminder(false); setEditingReminderId(null);
                      setReminderForm(BLANK_REMINDER_FORM); setReminderError(null);
                    }} style={{
                      padding: '9px 18px', borderRadius: 8, border: '1px solid var(--card-border)',
                      background: 'transparent', color: 'var(--text-label)', fontSize: 13, fontFamily: 'inherit', cursor: 'pointer',
                    }}>Cancel</button>
                    <button disabled={reminderSaving || !rf.name.trim() || (rf.type === '__custom__' && !rf.customType.trim())} onClick={async () => {
                      setReminderSaving(true); setReminderError(null);
                      const config: Record<string, string | boolean> = isLeetcode
                        ? {
                            topic: rf.topic, difficulty: rf.difficulty,
                            ...(rf.sheet_url ? { sheet_url: rf.sheet_url } : {}),
                            use_ollama: rf.use_ollama,
                            include_link: rf.include_link,
                          }
                        : {
                            ...(rf.message ? { message: rf.message } : {}),
                            ...(rf.url ? { url: rf.url } : {}),
                            include_link: rf.include_link,
                          };
                      try {
                        const payload = {
                          name: rf.name.trim(), type: actualType, config,
                          cron_expr: cronFromForm(rf.time, rf.days),
                        };
                        const isEditing = editingReminderId !== null;
                        const res = await fetch(
                          isEditing ? `${API}/reminders/${editingReminderId}` : `${API}/reminders`,
                          {
                            method: isEditing ? 'PATCH' : 'POST',
                            headers: { ...HEADERS, 'Content-Type': 'application/json' },
                            body: JSON.stringify(payload),
                          },
                        );
                        if (!res.ok) { const e = await res.json(); throw new Error(e.detail || 'Failed'); }
                        fetchReminders(); setShowAddReminder(false); setEditingReminderId(null);
                        setReminderForm(BLANK_REMINDER_FORM);
                      } catch (e: unknown) { setReminderError(e instanceof Error ? e.message : 'Error'); }
                      finally { setReminderSaving(false); }
                    }} style={{
                      padding: '9px 20px', borderRadius: 8, border: 'none',
                      background: 'linear-gradient(135deg, var(--accent), var(--accent-light))',
                      color: '#fff', fontSize: 13, fontWeight: 600, fontFamily: 'inherit',
                      cursor: reminderSaving || !rf.name.trim() ? 'not-allowed' : 'pointer',
                      opacity: reminderSaving || !rf.name.trim() ? 0.5 : 1,
                    }}>
                      {reminderSaving ? 'Saving…' : editingReminderId ? 'Update reminder' : 'Save reminder'}
                    </button>
                  </div>

                  {/* ── Notification preview ── */}
                  <div>
                    <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: '0.1em', color: 'var(--text-subtle)', marginBottom: 10 }}>WHAT THE NOTIFICATION LOOKS LIKE</div>
                    <div style={{
                      background: 'rgba(30,30,36,0.95)', borderRadius: 12, padding: '14px 16px',
                      border: '1px solid rgba(255,255,255,0.1)', maxWidth: 360,
                      boxShadow: '0 4px 24px rgba(0,0,0,0.4)',
                    }}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 12 }}>
                        <div style={{ width: 36, height: 36, borderRadius: 8, background: 'linear-gradient(135deg, var(--accent), var(--accent-light))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, flexShrink: 0 }}>⚡</div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 2 }}>
                            <span style={{ fontSize: 10, fontWeight: 700, color: 'rgba(255,255,255,0.5)', letterSpacing: '0.08em' }}>MOMENTUM</span>
                            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)' }}>{fmtDisplayTime(rf.time)}</span>
                          </div>
                          <div style={{ fontSize: 13, fontWeight: 600, color: '#fff', marginBottom: 2 }}>{previewTitle}</div>
                          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)', marginBottom: rf.type === 'leetcode' ? 2 : 0 }}>{previewBody}</div>
                          {previewSub && <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)' }}>{previewSub}</div>}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {isLeetcode && rf.include_link && (
                          <div style={{ padding: '5px 10px', borderRadius: 6, background: 'rgba(99,102,241,0.2)', color: '#818cf8', fontSize: 11, fontWeight: 500 }}>Open problem</div>
                        )}
                        {isLeetcode && rf.sheet_url && (
                          <div style={{ padding: '5px 10px', borderRadius: 6, background: 'var(--surface-2)', color: 'var(--text-muted)', fontSize: 11, fontWeight: 500 }}>Open sheet</div>
                        )}
                        {!isLeetcode && rf.url && rf.include_link && (
                          <div style={{ padding: '5px 10px', borderRadius: 6, background: 'rgba(99,102,241,0.2)', color: '#818cf8', fontSize: 11, fontWeight: 500 }}>Open link</div>
                        )}
                        <div style={{ padding: '5px 10px', borderRadius: 6, background: 'var(--surface-2)', color: 'var(--text-muted)', fontSize: 11, fontWeight: 500 }}>Snooze 30m</div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* ── Reminder cards ── */}
            {reminders.length === 0 && !showAddReminder && (
              <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--text-subtle)', fontSize: 14 }}>
                No reminders yet — add one to get Chrome notifications
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {reminders.map(r => {
                const { time, days } = parseFromCron(r.cron_expr);
                const cfgTopic = String(r.config.topic || 'arrays');
                const cardIsLeetcode = r.type === 'leetcode';
                const cardTypeIcon = REMINDER_TYPES.find(t => t.value === r.type)?.icon
                  || (cardIsLeetcode ? TOPIC_EMOJI[cfgTopic] || '🧠' : '⏰');
                const cardBadge = cardIsLeetcode ? cfgTopic.replace(/_/g, ' ') : r.type;
                return (
                  <div key={r.id} className="card" style={{ padding: '14px 20px', opacity: r.enabled ? 1 : 0.55 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3 }}>
                          <span style={{ fontSize: 15 }}>{cardIsLeetcode ? TOPIC_EMOJI[cfgTopic] || '🧠' : cardTypeIcon}</span>
                          <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.name}</span>
                          <span style={{ fontSize: 11, padding: '2px 7px', borderRadius: 4, background: 'rgba(99,102,241,0.15)', color: '#818cf8', whiteSpace: 'nowrap', flexShrink: 0 }}>
                            {cardBadge}
                          </span>
                          {cardIsLeetcode && r.config.difficulty && String(r.config.difficulty) !== 'any' && (
                            <span style={{ fontSize: 11, padding: '2px 7px', borderRadius: 4, background: 'var(--surface-2)', color: 'var(--text-label)', whiteSpace: 'nowrap', flexShrink: 0 }}>
                              {String(r.config.difficulty)}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-subtle)' }}>
                          {fmtDays(days)} at {fmtDisplayTime(time)}
                          {cardIsLeetcode && r.config.sheet_url && (
                            <a href={String(r.config.sheet_url)} target="_blank" rel="noreferrer"
                              style={{ marginLeft: 10, color: 'var(--accent)', textDecoration: 'none' }}>📋 Sheet</a>
                          )}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                        <button onClick={() => {
                          const { time: t, days: d } = parseFromCron(r.cron_expr);
                          const knownTypeValues = REMINDER_TYPES.filter(x => x.value !== '__custom__').map(x => x.value);
                          const typeVal = knownTypeValues.includes(r.type) ? r.type : '__custom__';
                          setReminderForm({
                            name: r.name,
                            type: typeVal,
                            customType: typeVal === '__custom__' ? r.type : '',
                            topic: String(r.config.topic || 'arrays'),
                            difficulty: String(r.config.difficulty || 'medium'),
                            sheet_url: String(r.config.sheet_url || ''),
                            message: String(r.config.message || ''),
                            url: String(r.config.url || ''),
                            time: t, days: d,
                            use_ollama: !!r.config.use_ollama,
                            include_link: r.config.include_link !== false,
                          });
                          setEditingReminderId(r.id);
                          setShowAddReminder(false);
                          setReminderError(null);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }} style={{
                          padding: '5px 10px', borderRadius: 6, border: '1px solid rgba(99,102,241,0.3)',
                          background: 'rgba(99,102,241,0.08)', color: '#818cf8',
                          fontSize: 12, fontFamily: 'inherit', cursor: 'pointer',
                        }}>Edit</button>
                        <button onClick={async () => {
                          await fetch(`${API}/reminders/${r.id}`, {
                            method: 'PATCH', headers: { ...HEADERS, 'Content-Type': 'application/json' },
                            body: JSON.stringify({ enabled: !r.enabled }),
                          });
                          fetchReminders();
                        }} style={{
                          padding: '5px 12px', borderRadius: 6, border: '1px solid var(--card-border)',
                          background: r.enabled ? 'rgba(34,197,94,0.12)' : 'var(--surface)',
                          color: r.enabled ? '#4ade80' : 'var(--text-subtle)',
                          fontSize: 12, fontFamily: 'inherit', cursor: 'pointer',
                        }}>{r.enabled ? 'On' : 'Off'}</button>
                        <button onClick={async () => {
                          if (!confirm(`Delete "${r.name}"?`)) return;
                          await fetch(`${API}/reminders/${r.id}`, { method: 'DELETE', headers: HEADERS });
                          fetchReminders();
                        }} style={{
                          padding: '5px 10px', borderRadius: 6, border: '1px solid rgba(239,68,68,0.2)',
                          background: 'rgba(239,68,68,0.08)', color: '#f87171',
                          fontSize: 12, fontFamily: 'inherit', cursor: 'pointer',
                        }}>Delete</button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

          </div>
        )}

        {activeNav === 'focus' && (
          <div className="fade-up">
            <PeakHoursHeatmap />
          </div>
        )}

        {activeNav === 'settings' && (
          <div className="fade-up" style={{ display: 'flex', gap: 0, maxWidth: 900, minHeight: 600 }}>

            {/* Sidebar */}
            <div style={{ width: 220, flexShrink: 0, paddingRight: 8, borderRight: '1px solid var(--divider)' }}>
              {/* Profile mini-card */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 12px 20px' }}>
                <div style={{
                  width: 38, height: 38, borderRadius: '50%', flexShrink: 0,
                  background: 'linear-gradient(135deg, var(--accent), var(--accent-light))',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 16, fontWeight: 700, color: '#fff',
                }}>
                  {settings.displayName ? settings.displayName.trim()[0].toUpperCase() : '?'}
                </div>
                <div>
                  <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', margin: 0, lineHeight: 1.3 }}>
                    {settings.displayName || 'Your name'}
                  </p>
                  <p style={{ fontSize: 11, color: 'var(--text-subtle)', margin: 0 }}>Local profile</p>
                </div>
              </div>

              {([
                { id: 'account',    label: 'Account',              icon: '👤' },
                { id: 'appearance', label: 'Appearance',           icon: '🎨' },
                { id: 'dashboard',  label: 'Dashboard',            icon: '📊' },
                { id: 'privacy',    label: 'Privacy & Tracking',   icon: '🔒' },
              ] as const).map(({ id, label, icon }) => (
                <button key={id} onClick={() => setSettingsSection(id)} style={{
                  display: 'flex', alignItems: 'center', gap: 10,
                  width: '100%', padding: '10px 12px', borderRadius: 9, border: 'none',
                  cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit',
                  background: settingsSection === id ? 'var(--surface-2)' : 'transparent',
                  color: settingsSection === id ? 'var(--text-primary)' : 'var(--text-label)',
                  fontSize: 13, fontWeight: settingsSection === id ? 600 : 400,
                  transition: 'background 0.15s, color 0.15s',
                  marginBottom: 2,
                }}>
                  <span style={{ fontSize: 15 }}>{icon}</span>
                  {label}
                  {settingsSection === id && (
                    <div style={{ marginLeft: 'auto', width: 4, height: 4, borderRadius: '50%', background: 'var(--accent)' }} />
                  )}
                </button>
              ))}
            </div>

            {/* Content */}
            <div style={{ flex: 1, paddingLeft: 40 }}>

              {/* ── ACCOUNT ── */}
              {settingsSection === 'account' && (
                <div>
                  <h2 style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.4px', color: 'var(--text-primary)', margin: '0 0 4px' }}>Account</h2>
                  <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '0 0 28px' }}>Manage your local profile.</p>

                  {(() => {
                    const [localName, setLocalName] = [settings.displayName, (v: string) => updateSettings({ displayName: v })];
                    const [localEmail, setLocalEmail] = [settings.email, (v: string) => updateSettings({ email: v })];
                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                        <div>
                          <label style={{ display: 'block', fontSize: 12, color: 'var(--text-muted)', marginBottom: 6, fontWeight: 500 }}>Display name</label>
                          <input
                            value={localName}
                            onChange={e => setLocalName(e.target.value)}
                            placeholder="Your name"
                            style={{
                              width: '100%', padding: '10px 14px', borderRadius: 9, fontSize: 14,
                              background: 'var(--surface-2)', border: '1px solid var(--card-border)',
                              color: 'var(--text-primary)', outline: 'none', fontFamily: 'inherit',
                            }}
                          />
                        </div>
                        <div>
                          <label style={{ display: 'block', fontSize: 12, color: 'var(--text-muted)', marginBottom: 6, fontWeight: 500 }}>Email <span style={{ color: 'var(--text-subtle)', fontWeight: 400 }}>(optional)</span></label>
                          <input
                            value={localEmail}
                            onChange={e => setLocalEmail(e.target.value)}
                            placeholder="you@example.com"
                            type="email"
                            style={{
                              width: '100%', padding: '10px 14px', borderRadius: 9, fontSize: 14,
                              background: 'var(--surface-2)', border: '1px solid var(--card-border)',
                              color: 'var(--text-primary)', outline: 'none', fontFamily: 'inherit',
                            }}
                          />
                          <p style={{ fontSize: 12, color: 'var(--text-subtle)', margin: '6px 0 0' }}>Stored locally only — never sent anywhere.</p>
                        </div>

                        {/* Sign out */}
                        <div style={{ paddingTop: 8, borderTop: '1px solid var(--divider)', marginTop: 8 }}>
                          <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>
                            Signed in as <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{user?.email}</span>
                          </p>
                          <button
                            onClick={() => logout()}
                            style={{
                              padding: '9px 18px', borderRadius: 9, fontSize: 13, fontWeight: 500,
                              background: 'transparent', border: '1px solid rgba(239,68,68,0.4)',
                              color: '#ef4444', cursor: 'pointer', fontFamily: 'inherit',
                              transition: 'background 0.15s ease, border-color 0.15s ease',
                            }}
                            onMouseEnter={e => {
                              (e.currentTarget as HTMLButtonElement).style.background = 'rgba(239,68,68,0.08)';
                              (e.currentTarget as HTMLButtonElement).style.borderColor = 'rgba(239,68,68,0.65)';
                            }}
                            onMouseLeave={e => {
                              (e.currentTarget as HTMLButtonElement).style.background = 'transparent';
                              (e.currentTarget as HTMLButtonElement).style.borderColor = 'rgba(239,68,68,0.4)';
                            }}
                          >
                            Sign out
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* ── APPEARANCE ── */}
              {settingsSection === 'appearance' && (
                <div>
                  <h2 style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.4px', color: 'var(--text-primary)', margin: '0 0 4px' }}>Appearance</h2>
                  <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '0 0 28px' }}>Customize how the dashboard looks.</p>

                  {/* Theme */}
                  <div style={{ marginBottom: 32 }}>
                    <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 4px' }}>Theme</p>
                    <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '0 0 14px' }}>Choose your preferred color scheme.</p>
                    <div style={{ display: 'flex', gap: 10 }}>
                      {(['dark', 'light', 'system'] as const).map(t => (
                        <button key={t} onClick={() => {
                          updateSettings({ theme: t });
                          const isDark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
                          document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
                        }} style={{
                          padding: '8px 18px', borderRadius: 8, fontSize: 13, fontWeight: 500,
                          fontFamily: 'inherit', cursor: 'pointer',
                          background: settings.theme === t ? 'var(--accent)' : 'var(--surface-2)',
                          color: settings.theme === t ? '#fff' : 'var(--text-muted)',
                          border: settings.theme === t ? 'none' : '1px solid var(--card-border)',
                          textTransform: 'capitalize',
                        }}>{t}</button>
                      ))}
                    </div>
                  </div>

                  {/* Accent color */}
                  <div>
                    <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 4px' }}>Accent color</p>
                    <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '0 0 14px' }}>Used for buttons, highlights, and active states throughout the dashboard.</p>

                    {/* Preset swatches */}
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
                      {[
                        { label: 'Indigo',  color: '#6366f1', light: '#8b5cf6' },
                        { label: 'Violet',  color: '#7c3aed', light: '#a78bfa' },
                        { label: 'Blue',    color: '#2563eb', light: '#60a5fa' },
                        { label: 'Cyan',    color: '#0891b2', light: '#22d3ee' },
                        { label: 'Emerald', color: '#059669', light: '#34d399' },
                        { label: 'Rose',    color: '#e11d48', light: '#fb7185' },
                        { label: 'Amber',   color: '#d97706', light: '#fbbf24' },
                      ].map(({ label, color, light }) => {
                        const active = settings.accentColor === color;
                        return (
                          <button key={color} title={label} onClick={() => {
                            updateSettings({ accentColor: color, accentLight: light });
                            document.documentElement.style.setProperty('--accent', color);
                            document.documentElement.style.setProperty('--accent-light', light);
                          }} style={{
                            width: 34, height: 34, borderRadius: '50%', background: color,
                            border: active ? '3px solid #fff' : '3px solid transparent',
                            outline: active ? `2px solid ${color}` : 'none',
                            cursor: 'pointer', transition: 'transform 0.15s',
                            transform: active ? 'scale(1.18)' : 'scale(1)',
                          }} />
                        );
                      })}
                    </div>

                    {/* Custom color picker */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>Custom:</label>
                      <input
                        type="color"
                        value={settings.accentColor}
                        onChange={e => {
                          const color = e.target.value;
                          updateSettings({ accentColor: color, accentLight: color + 'cc' });
                          document.documentElement.style.setProperty('--accent', color);
                          document.documentElement.style.setProperty('--accent-light', color);
                        }}
                        style={{ width: 40, height: 34, borderRadius: 8, border: '1px solid var(--card-border)', cursor: 'pointer', background: 'transparent', padding: 2 }}
                      />
                      <span style={{ fontSize: 12, color: 'var(--text-subtle)', fontFamily: 'monospace' }}>{settings.accentColor}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* ── DASHBOARD ── */}
              {settingsSection === 'dashboard' && (
                <div>
                  <h2 style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.4px', color: 'var(--text-primary)', margin: '0 0 4px' }}>Dashboard</h2>
                  <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '0 0 28px' }}>Choose which sections and widgets appear on your dashboard.</p>

                  {/* AI Insights */}
                  <p style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-subtle)', margin: '0 0 10px' }}>Features</p>
                  {[
                    { key: 'showAIInsights' as const, label: 'AI Insights', desc: 'Ollama-powered coaching card with daily tips and habit analysis.' },
                  ].map(({ key, label, desc }) => (
                    <div key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 0', borderBottom: '1px solid var(--divider)' }}>
                      <div>
                        <p style={{ fontSize: 14, fontWeight: 500, color: 'var(--text-primary)', margin: '0 0 3px' }}>{label}</p>
                        <p style={{ fontSize: 12, color: 'var(--text-subtle)', margin: 0 }}>{desc}</p>
                      </div>
                      <div onClick={() => updateSettings({ [key]: !settings[key] })} style={{
                        width: 44, height: 24, borderRadius: 12, cursor: 'pointer', flexShrink: 0, marginLeft: 16,
                        background: settings[key] ? 'var(--accent)' : 'var(--toggle-off)',
                        position: 'relative', transition: 'background 0.2s',
                      }}>
                        <div style={{
                          position: 'absolute', top: 4, width: 16, height: 16, borderRadius: '50%',
                          background: '#fff', transition: 'left 0.2s',
                          left: settings[key] ? 24 : 4,
                        }} />
                      </div>
                    </div>
                  ))}

                  <p style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-subtle)', margin: '24px 0 10px' }}>Charts & Widgets</p>
                  {[
                    { key: 'showTrend' as const,        label: 'Trend chart',         desc: 'Cumulative productivity score over time.' },
                    { key: 'showMostVisited' as const,   label: 'Most visited sites',  desc: 'Top domains you browsed in the selected period.' },
                    { key: 'showDesktopApps' as const,   label: 'Desktop apps',        desc: 'Time breakdown by macOS application.' },
                    { key: 'showTabCategories' as const, label: 'Tab categories',      desc: 'Donut chart of productive vs unproductive browsing.' },
                  ].map(({ key, label, desc }) => (
                    <div key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 0', borderBottom: '1px solid var(--divider)' }}>
                      <div>
                        <p style={{ fontSize: 14, fontWeight: 500, color: 'var(--text-primary)', margin: '0 0 3px' }}>{label}</p>
                        <p style={{ fontSize: 12, color: 'var(--text-subtle)', margin: 0 }}>{desc}</p>
                      </div>
                      <div onClick={() => updateSettings({ [key]: !settings[key] })} style={{
                        width: 44, height: 24, borderRadius: 12, cursor: 'pointer', flexShrink: 0, marginLeft: 16,
                        background: settings[key] ? 'var(--accent)' : 'var(--toggle-off)',
                        position: 'relative', transition: 'background 0.2s',
                      }}>
                        <div style={{
                          position: 'absolute', top: 4, width: 16, height: 16, borderRadius: '50%',
                          background: '#fff', transition: 'left 0.2s',
                          left: settings[key] ? 24 : 4,
                        }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* ── PRIVACY ── */}
              {settingsSection === 'privacy' && (
                <div>
                  <h2 style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.4px', color: 'var(--text-primary)', margin: '0 0 4px' }}>Privacy & Tracking</h2>
                  <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '0 0 28px' }}>Control what the extension monitors.</p>

                  {/* Incognito toggle */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', padding: '14px 0', borderBottom: '1px solid var(--divider)' }}>
                    <div style={{ flex: 1, paddingRight: 20 }}>
                      <p style={{ fontSize: 14, fontWeight: 500, color: 'var(--text-primary)', margin: '0 0 3px' }}>Track incognito windows</p>
                      <p style={{ fontSize: 12, color: 'var(--text-subtle)', margin: '0 0 8px' }}>Include private browsing tabs in your habits data and goals.</p>
                      <div style={{
                        display: 'inline-flex', alignItems: 'center', gap: 6,
                        background: 'rgba(251,191,36,0.1)', border: '1px solid rgba(251,191,36,0.2)',
                        borderRadius: 6, padding: '5px 10px',
                      }}>
                        <span style={{ fontSize: 12 }}>⚠</span>
                        <span style={{ fontSize: 11, color: 'rgba(251,191,36,0.8)', lineHeight: 1.5 }}>
                          Also enable <strong style={{ fontWeight: 600 }}>"Allow in incognito"</strong> on the extension in <code style={{ fontFamily: 'monospace', fontSize: 10 }}>chrome://extensions</code>
                        </span>
                      </div>
                    </div>
                    <div onClick={() => {
                      const next = !settings.trackIncognito;
                      updateSettings({ trackIncognito: next });
                    }} style={{
                      width: 44, height: 24, borderRadius: 12, cursor: 'pointer', flexShrink: 0, marginTop: 2,
                      background: settings.trackIncognito ? 'var(--accent)' : 'var(--toggle-off)',
                      position: 'relative', transition: 'background 0.2s',
                    }}>
                      <div style={{
                        position: 'absolute', top: 4, width: 16, height: 16, borderRadius: '50%',
                        background: '#fff', transition: 'left 0.2s',
                        left: settings.trackIncognito ? 24 : 4,
                      }} />
                    </div>
                  </div>

                </div>
              )}

            </div>
          </div>
        )}
      </main>
    </div>
  );
}