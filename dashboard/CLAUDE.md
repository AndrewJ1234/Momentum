@AGENTS.md

# Dashboard — Next.js 16 (App Router)

## Stack
Next.js 16.2.7, React 19, TypeScript, Tailwind v4, Recharts 3. App Router only.

## Key Files
- `app/page.tsx` — Overview / Goals / Focus tabs
- `app/layout.tsx` — root layout
- `app/components/PeakHoursHeatmap.tsx` — Focus tab heatmap

## API
Base: `http://127.0.0.1:8000`, `Authorization: Bearer dev-token-123`

| Endpoint | Used for |
|---|---|
| `GET /scores?period=` | area chart + trend |
| `GET /insights?period=` | AI summary card |
| `GET /top-domains?period=&limit=5` | Most Visited |
| `GET /goals` | Goals tab cards |
| `GET /peak-hours` | heatmap data |

Period selector: `daily | weekly | monthly | yearly`. Cache: 1 min TTL (daily), 5 min (others). Cleared on first mount.

## Run
```bash
npm run dev   # http://localhost:3000
npm run build
npm run lint
```
