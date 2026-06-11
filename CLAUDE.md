# CLAUDE.md — Momentum (Layer 1: Permanent Rules)

> This file never describes what we're currently working on.
> For session state → `.claude/primer.md`
> For live git context → run `.claude/memory.sh`

---

## Memory Architecture

| Layer | File | Purpose | Refresh cadence |
|---|---|---|---|
| 1 | `CLAUDE.md` | Permanent rules. Architecture, stack, conventions. Never changes. | Manually, when decisions change |
| 2 | `.claude/primer.md` | Active project state. Last completed, exact next step, blockers. | End of every session |
| 3 | `.claude/memory.sh` | Live git context. Last 5 commits, modified files, current branch. | Injected at session start |
| 4 | Agent memory | Extracts behavioral patterns from past sessions. Changes how Claude responds. | Automatic |
| 5 | Obsidian vault | Full personal knowledge base as working context. | Continuous |

**Start every session with:**
```bash
bash .claude/memory.sh
```

---

## Project Overview

Momentum is a personal productivity tracker. A Python daemon + Chrome MV3 extension collect data and send it to a local FastAPI backend. Users view stats in a Next.js dashboard. AI classification and insights run via Ollama locally, swappable to Claude API for production.

**MVP goals:**
1. Productivity tracking — how much useful work am I doing
2. Peak hours — when am I most focused during the day
3. Sleep correlation — how does sleep affect output *(later)*
4. Burnout detection — am I pushing too hard over time *(later)*

---

## Architecture

```
macOS Tracker (Python)  ──→  http://127.0.0.1:8000  ──→  PostgreSQL
Chrome Extension (JS)   ──→  http://127.0.0.1:8000  ──→  PostgreSQL
                                                              ↓
                                                  localhost:3000 (Next.js)
                                                              ↓
                                             Ollama (dev) / Claude API (prod)
```

---

## Tech Stack

| Layer | Technology | Purpose |
|---|---|---|
| macOS Tracker | Python 3.11+ | Polls active app + window title every 5s |
| System Access | `pyobjc` / `AppKit` + `Quartz` | App name + window title via PID matching |
| Chrome Extension | JavaScript (MV3) | Captures active URL + tab title, focus ratings |
| API | Python + FastAPI | Receives tracker + extension data, serves dashboard |
| Database | PostgreSQL | Handles concurrent writes from multiple sources |
| Web Dashboard | Next.js 16 + React 19 (App Router) | Displays productivity stats and insights |
| Styling | Tailwind v4 | Utility-first CSS |
| Charts | Recharts 3 | Data visualization |
| AI (dev) | Ollama `qwen2.5:1.5b` / `qwen3.5` | Classification + insight generation |
| AI (prod) | Anthropic Claude API | Swap in when deploying |
| Auth | Bearer token | All clients send `Authorization: Bearer <token>` |

---

## Why These Choices Were Made

- **Python over Go** — Better macOS bindings (`pyobjc`), Anthropic SDK, faster prototyping
- **PostgreSQL over SQLite** — Cloud-hosted; SQLite locks on concurrent writes
- **Next.js over Electron** — API is cloud-hosted; dashboard works on any device
- **Chrome Extension over ScreenCaptureKit** — Gets exact URLs cheaply without AI
- **Hosted API over localhost** — Scales to multiple users, enables web dashboard
- **Ollama over Claude API** — Free during dev; swap for production
- **No paid tier yet** — Validate before monetizing
- **App Router over Pages Router** — Next.js 16 default; better layouts and streaming
- **Unified events table** — Single scoring pipeline for browser + desktop; `COALESCE(url, app_name)`
- **3-tier classification** — hardcoded rules → `domain_labels` DB cache → Ollama fallback

---

## Scoring Model

- **Active** — any keyboard, mouse, scroll, or tab input detected
- **Idle** — no input for 2+ minutes; excluded from all scoring
- Every app and URL is tagged: `productive` (+1), `neutral` (0), or `unproductive` (−1)
- **Hourly score** = productive active minutes / total active minutes × 100
- **Daily score** = average of all hourly scores (idle hours excluded entirely)

---

## Classification Pipeline

1. **Hardcoded rules** — 50+ known apps and domains, always correct, instant
2. **`domain_labels` DB cache** — stores previously Ollama-classified apps/domains by lowercase name
3. **Ollama fallback** — `qwen2.5:1.5b` classifies unknowns and writes result back to cache
- Browser apps are skipped in the tracker — the extension handles URLs directly
- `SCORE_MAP`: productive=+1, neutral=0, unproductive=−1

---

## Project Structure

```
momentum/
├── api/
│   ├── main.py                   # FastAPI entry, CORS, router registration
│   ├── auth.py                   # Bearer token middleware
│   ├── classifier.py             # URL/app classification + Ollama + insight generation
│   ├── database.py               # PostgreSQL / SQLAlchemy
│   ├── models.py                 # Event, DomainLabel, Score, Goal, PeakHourRating
│   └── routes/
│       ├── sessions.py           # POST /sessions — extension tab events
│       ├── tracker.py            # POST /tracker/sessions — macOS app events
│       ├── scores.py             # GET /scores, /scores/daily, /insights
│       ├── top_domains.py        # GET /top-domains
│       ├── peak_hours.py         # GET/POST /peak-hours, /peak-hours/prompt
│       └── goals.py              # GET/POST /goals, /goal-status
├── dashboard/
│   └── app/
│       ├── page.tsx              # Main dashboard — Overview / Goals / Focus tabs
│       └── components/
│           └── PeakHoursHeatmap.tsx
├── digital_habits/
│   ├── extension/
│   │   ├── background.js         # Tab tracking, heartbeat, goal blocking, peak prompts
│   │   ├── content.js            # Content script
│   │   ├── rating-inject.js      # Injects focus rating iframe overlay
│   │   ├── rating.html / rating.js
│   │   └── blocked.html          # Shown when goal limit hit
│   └── tracker/
│       ├── window_watcher.py     # PID-based window title matching
│       ├── idle_detector.py      # 2-min idle threshold
│       ├── session_manager.py    # Open / close / merge sessions
│       └── main.py               # Daemon — 5s poll, 60s flush
├── .claude/
│   ├── primer.md                 # Layer 2: current session state
│   └── memory.sh                 # Layer 3: live git context script
└── CHECKPOINT.md                 # Full build progress log
```

---

## API Endpoints

| Method | Path | Purpose |
|---|---|---|
| POST | `/sessions/batch` | Chrome extension tab events |
| POST | `/tracker/sessions` | macOS tracker app events |
| GET | `/scores` | Aggregated scores (`?period=daily/weekly/monthly/yearly`) |
| GET | `/scores/daily` | Daily scores for heatmap |
| GET | `/top-domains` | Top visited domains |
| GET | `/insights` | AI-generated summary (`?period=`) |
| GET/POST | `/peak-hours` | Focus ratings per hour |
| GET | `/peak-hours/prompt` | Should extension show rating overlay now? |
| GET/POST | `/goals` | Screen time limits per domain |
| GET | `/goal-status` | Which domains have breached today's limit |

---

## Security Model

- Every request requires `Authorization: Bearer <token>`
- Token stored in extension storage + tracker `.env`
- API rejects all requests without a valid token
- HTTPS + SSL when deployed (not yet)

---

## Environment Variables

```bash
# api/.env
DATABASE_URL=          # PostgreSQL connection string
API_TOKEN=             # Bearer token
OLLAMA_URL=            # e.g. http://localhost:11434
ANTHROPIC_API_KEY=     # Production AI (not yet used)

# digital_habits/.env
API_URL=http://127.0.0.1:8000
API_BEARER_TOKEN=
OLLAMA_URL=
```

---

## Run Commands

```bash
# API
cd api && uvicorn main:app --reload --port 8000

# Dashboard
cd dashboard && npm run dev

# macOS Tracker  ← must use -m, NOT python tracker/main.py
cd digital_habits && python -m tracker.main

# Ollama
ollama run qwen2.5:1.5b
```

---

## Branch Strategy

- `main` — stable
- `dev` — integration branch
- `feature/*` — feature branches, merge into dev first
- Commit style: one-liner, no "Co-Authored-By" attribution
