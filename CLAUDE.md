# CLAUDE.md — Momentum

> Session state → `.claude/primer.md` | Live git context → `bash .claude/memory.sh`

## Overview

Personal productivity tracker. Python daemon + Chrome MV3 extension → FastAPI (port 8000) → PostgreSQL. Next.js dashboard (port 3000). Ollama for local AI (dev), Claude API (prod).

## Stack

| Layer | Tech |
|---|---|
| macOS Tracker | Python 3.11+, `pyobjc`/AppKit+Quartz, 5s poll |
| Chrome Extension | JS MV3 — URLs, tab titles, focus ratings, goal blocking |
| API | FastAPI + SQLAlchemy + PostgreSQL |
| Dashboard | Next.js 16, React 19, App Router, Tailwind v4, Recharts 3 |
| AI | Ollama `qwen2.5:1.5b` (dev) / Claude API (prod) |
| Auth | `Authorization: Bearer <token>` on all requests |

## Scoring

- Active = keyboard/mouse/scroll input. Idle = 2+ min no input (excluded from scoring).
- Tags: `productive` (+1), `neutral` (0), `unproductive` (−1)
- Hourly score = productive active min / total active min × 100. Daily = avg of hourly.
- Classification: hardcoded rules → `domain_labels` DB cache → Ollama fallback.
- Browser URLs handled by extension; tracker skips browser apps.

## Structure

```
api/
  main.py, auth.py, classifier.py, database.py, models.py
  routes/: sessions.py, tracker.py, scores.py, top_domains.py, peak_hours.py, goals.py
dashboard/app/
  page.tsx (Overview/Goals/Focus tabs)
  components/PeakHoursHeatmap.tsx
digital_habits/
  extension/: background.js, content.js, rating-inject.js, blocked.html
  tracker/: window_watcher.py, idle_detector.py, session_manager.py, main.py
```

## API Endpoints

| Method | Path | Notes |
|---|---|---|
| POST | `/sessions/batch` | Extension tab events |
| POST | `/tracker/sessions` | macOS app events |
| GET | `/scores` | `?period=daily/weekly/monthly/yearly` |
| GET | `/scores/daily` | Heatmap data |
| GET | `/top-domains` | `?period=&limit=5` |
| GET | `/insights` | Ollama summary `?period=` |
| GET/POST | `/peak-hours` | Focus ratings |
| GET | `/peak-hours/prompt` | Show rating overlay? |
| GET/POST | `/goals` | Screen time limits |
| GET | `/goal-status` | Breached domains today |

## Run

```bash
cd api && uvicorn main:app --reload --port 8000
cd dashboard && npm run dev
cd digital_habits && python -m tracker.main   # must use -m
ollama run qwen2.5:1.5b
```

## Branches

`main` stable → `dev` integration → `feature/*` (merge to dev first). Commits: one-liner, no attribution.
