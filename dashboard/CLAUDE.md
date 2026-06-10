@AGENTS.md

# Dashboard — Next.js 16 (App Router)

## Stack
- Next.js 16.2.7, React 19, TypeScript, Tailwind v4, Recharts 3
- App Router (`app/` directory) — not the Pages Router

## Key Files
| File | Purpose |
|---|---|
| `app/page.tsx` | Main dashboard — Overview, Goals, Focus tabs |
| `app/layout.tsx` | Root layout |
| `app/components/PeakHoursHeatmap.tsx` | Focus rating heatmap (Focus tab) |

## API
All requests go to `http://127.0.0.1:8000` with `Authorization: Bearer dev-token-123` during local dev.

Endpoints used:
- `GET /scores?period=` — stacked area chart + trend data
- `GET /insights?period=` — Ollama AI summary card
- `GET /top-domains?period=&limit=5` — Most Visited list
- `GET /goals` — Goals tab progress cards
- `GET /peak-hours` — PeakHoursHeatmap data

## Dashboard Tabs
- **Overview** — stat cards (score, events, focus time), stacked area chart, cumulative trend, most visited domains, AI insight
- **Goals** — per-domain screen time limit cards with usage bars
- **Focus** — PeakHoursHeatmap showing self-rated focus levels by hour

## Period Selector
`daily | weekly | monthly | yearly` — controls all Overview data fetches. Cached in-memory (1 min TTL for daily, 5 min for others). Cache is cleared on first mount so page-load always gets fresh daily data.

## Running
```bash
npm run dev   # http://localhost:3000
npm run build
npm run lint
```
