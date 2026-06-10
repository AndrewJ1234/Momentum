# CLAUDE.md — Digital Habits Tracker

## Project Overview
A personal performance dashboard that tracks digital habits, measures productivity, and identifies peak working hours. A Python daemon + Chrome extension collect data and send it to a local FastAPI backend. Users view stats via a Next.js web dashboard. AI insights powered by Ollama locally, Claude API in production.

## MVP Goals
1. **Productivity tracking** — how much useful work am I doing
2. **Peak hours** — when am I most focused during the day
3. **Sleep correlation** — how does sleep affect output (later)
4. **Burnout detection** — am I pushing too hard over time (later)

## Current Phase: Local dev, no cloud deployment yet

## Architecture
```
macOS Tracker (Python)  ──→  http://127.0.0.1:8000  ──→  PostgreSQL
Chrome Extension (JS)   ──→  http://127.0.0.1:8000  ──→  PostgreSQL
                                                              ↓
                                                  localhost:3000 (Next.js)
                                                              ↓
                                                  Ollama (local) /
                                                  Claude API (production)
```

## Tech Stack
| Layer | Technology | Purpose |
|---|---|---|
| macOS Tracker | Python 3.11+ | Polls active app + window title every 5s |
| System Access | `pyobjc` / `AppKit` + `Quartz` | App name + window title |
| Chrome Extension | JavaScript (MV3) | Captures active URL + tab title, focus ratings |
| Cloud API | Python + FastAPI | Receives tracker + extension data, serves dashboard |
| Database | PostgreSQL | Cloud-hosted, handles concurrent writes |
| Web Dashboard | Next.js 16 + React 19 (App Router) | Displays productivity stats and insights |
| Language | TypeScript | Dashboard is fully typed |
| Styling | Tailwind v4 | Utility-first CSS |
| Charts | Recharts 3 | Data visualization |
| AI Insights (local) | Ollama | Free local AI during development |
| AI Insights (prod) | Anthropic Claude API | Swap in when ready to launch |
| Security | Bearer token | Authenticates requests (HTTPS when deployed) |

## Why These Choices Were Made
- **Python over Go** — Better macOS bindings (`pyobjc`), Anthropic SDK, faster to prototype
- **PostgreSQL over SQLite** — Cloud-hosted; SQLite locks on concurrent writes
- **Next.js over Electron** — API is cloud-hosted; website works on any device
- **Chrome Extension over ScreenCaptureKit** — Gets exact URLs cheaply without AI
- **Hosted API over localhost** — Scales to multiple users, enables web dashboard
- **Ollama over Claude API** — Free during development; swap to Claude API for production
- **No paid tier yet** — Build for yourself first, validate before monetizing
- **App Router over Pages Router** — Next.js 16 default; better layouts and streaming

## Scoring Model
### Activity States
- **Active** — any keyboard, mouse, scroll, or tab input detected
- **Idle** — no input for 2 minutes; excluded from all scoring

### Productivity Score
- Every app and URL is tagged: `productive`, `neutral`, or `unproductive`
- **Hourly score** = `productive active minutes / total active minutes × 100`
- **Daily score** = average of all hourly scores
- Idle hours are excluded from daily average entirely

### Why Percentage Over Binary
- A percentage gives a spectrum (67% vs 95% vs 30%) rather than just "productive/unproductive"
- Makes peak hour detection natural — just look for consistently high hourly scores

## Project Structure
```
momentum/
├── api/                              # FastAPI backend (runs at :8000)
│   ├── main.py                       # FastAPI entry point, CORS, router registration
│   ├── auth.py                       # Bearer token middleware
│   ├── classifier.py                 # URL/app → productive/neutral/unproductive
│   ├── database.py                   # PostgreSQL connection (SQLAlchemy)
│   ├── models.py                     # SQLAlchemy table definitions
│   ├── migration_new_tables.sql      # DB migration SQL
│   ├── requirements.txt
│   └── routes/
│       ├── sessions.py               # POST /sessions — receive extension data
│       ├── tracker.py                # POST /tracker — receive macOS tracker data
│       ├── scores.py                 # GET /scores — hourly + daily score data
│       ├── top_domains.py            # GET /top-domains — most visited domains
│       ├── peak_hours.py             # GET/POST /peak-hours — focus ratings
│       └── goals.py                  # GET/POST /goals — screen time limits
├── dashboard/                        # Next.js 16 web frontend (runs at :3000)
│   ├── app/
│   │   ├── page.tsx                  # Main dashboard (overview, goals, focus tabs)
│   │   ├── layout.tsx                # Root layout
│   │   ├── globals.css               # Global styles
│   │   └── components/
│   │       └── PeakHoursHeatmap.tsx  # Focus rating heatmap (Focus tab)
│   ├── public/
│   ├── package.json
│   └── CLAUDE.md                     # Dashboard-specific notes
├── digital_habits/
│   ├── extension/                    # Chrome extension (Manifest V3)
│   │   ├── manifest.json             # MV3 config, permissions, content scripts
│   │   ├── background.js             # Tab tracking, heartbeat, goal blocking, peak prompts
│   │   ├── content.js                # Content script (injected on all pages)
│   │   ├── blocked.html              # Shown when a goal limit is reached
│   │   ├── rating-inject.js          # Injects rating iframe overlay into active tab
│   │   ├── rating.html               # Focus rating popup UI
│   │   ├── rating.js                 # Rating form logic (submits to /peak-hours)
│   │   └── icons/                    # icon16, icon48, icon128
│   └── tracker/                      # Runs locally on user's Mac
│       ├── window_watcher.py         # macOS active window polling (AppKit + Quartz)
│       ├── idle_detector.py          # Keyboard/mouse idle detection (2min threshold)
│       ├── session_manager.py        # Open, close, merge sessions
│       └── main.py                   # Daemon entry point
├── CLAUDE.md                         # This file
├── CHECKPOINT.md                     # Build progress tracker
└── README.md
```

## Extension — Focus Rating Flow
Notification click → `rating-inject.js` injects an iframe overlay → `rating.html` + `rating.js` render the rating UI → user picks focus level (0–4) → POST to `/peak-hours` → overlay closes. This replaces the MV3-broken notification button API.

## API Endpoints (current)
| Method | Path | Purpose |
|---|---|---|
| POST | `/sessions` | Chrome extension tab events |
| POST | `/tracker` | macOS tracker window events |
| GET | `/scores` | Hourly/daily/weekly/monthly scores (`?period=`) |
| GET | `/top-domains` | Top visited domains (`?period=&limit=`) |
| GET/POST | `/peak-hours` | Focus ratings per hour |
| GET/POST | `/goals` | Screen time limits per domain |
| GET | `/insights` | AI-generated summary (`?period=`) |

## Security Model
- Every request includes a **Bearer token** in the Authorization header
- API rejects requests without a valid token
- Token generated once per user, stored in extension + tracker config
- HTTPS + SSL when deployed to cloud (not yet)

## Environment Variables
```
# api/.env
DATABASE_URL=             # PostgreSQL connection string
API_TOKEN=                # Bearer token for all clients

# digital_habits/.env
API_URL=http://127.0.0.1:8000
API_TOKEN=

POLL_INTERVAL=5           # Seconds between window checks
IDLE_THRESHOLD=120        # Seconds before marking as idle
OLLAMA_HOST=              # Ollama local endpoint (default: http://localhost:11434)
ANTHROPIC_API_KEY=        # Swap in for production AI insights
```

## Running Locally (Development)
```bash
# API (port 8000)
cd api
pip install -r requirements.txt
uvicorn main:app --reload --port 8000

# Dashboard (port 3000)
cd dashboard
npm install
npm run dev

# macOS Tracker
cd digital_habits
python tracker/main.py

# Ollama (separate terminal)
ollama run llama3
```

## Branch Strategy
- `main` — stable
- `dev` — integration branch
- `feature/*` — feature branches, merge into dev first
