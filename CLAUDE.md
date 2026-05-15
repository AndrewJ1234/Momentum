# CLAUDE.md — Digital Habits Tracker

## Project Overview
A personal performance dashboard that tracks digital habits, measures productivity, and identifies peak working hours. A Python daemon + Chrome extension collect data and send it to a cloud-hosted API. Users view stats via a Next.js web dashboard. AI insights powered by Ollama locally, Claude API in production.

## MVP Goals
1. **Productivity tracking** — how much useful work am I doing
2. **Peak hours** — when am I most focused during the day
3. **Sleep correlation** — how does sleep affect output (later)
4. **Burnout detection** — am I pushing too hard over time (later)

## Current Phase: Free side project, no paid tier

## Architecture
```
macOS Tracker (Python)  ──→  https://api.yourapp.com  ──→  PostgreSQL
Chrome Extension (JS)   ──→  https://api.yourapp.com  ──→  PostgreSQL
                                                                ↓
                                                    yourapp.com (Next.js)
                                                                ↓
                                                    Ollama (local) /
                                                    Claude API (production)
```

## Tech Stack
| Layer | Technology | Purpose |
|---|---|---|
| macOS Tracker | Python 3.11+ | Polls active app + window title every 5s |
| System Access | `pyobjc` / `AppKit` + `Quartz` | App name + window title |
| Chrome Extension | JavaScript | Captures active URL + tab title |
| Cloud API | Python + FastAPI | Receives tracker + extension data, serves dashboard |
| Database | PostgreSQL | Cloud-hosted, handles concurrent writes |
| Web Dashboard | Next.js (React) | Displays productivity stats and insights |
| Charts | Recharts | Data visualization |
| AI Insights (local) | Ollama | Free local AI during development |
| AI Insights (prod) | Anthropic Claude API | Swap in when ready to launch |
| Security | HTTPS + Bearer token | Encrypts transit, authenticates requests |

## Why These Choices Were Made
- **Python over Go** — Better macOS bindings (`pyobjc`), Anthropic SDK, faster to prototype
- **PostgreSQL over SQLite** — Cloud-hosted; SQLite locks on concurrent writes
- **Next.js over Electron** — API is cloud-hosted; website works on any device
- **Chrome Extension over ScreenCaptureKit** — Gets exact URLs cheaply without AI
- **Hosted API over localhost** — Scales to multiple users, enables web dashboard
- **Ollama over Claude API** — Free during development; swap to Claude API for production
- **No paid tier yet** — Build for yourself first, validate before monetizing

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
digital-habits/
├── tracker/                          # Runs locally on user's Mac
│   ├── window_watcher.py             # macOS active window polling (AppKit + Quartz)
│   ├── idle_detector.py              # Keyboard/mouse idle detection (2min threshold)
│   ├── session_manager.py            # Open, close, merge sessions
│   └── main.py                       # Daemon entry point
├── extension/                        # Chrome extension
│   ├── manifest.json                 # Manifest V3
│   ├── background.js                 # Watches tab changes, sends to API
│   └── popup.html                    # Optional mini UI
├── api/                              # Cloud-hosted FastAPI backend
│   ├── main.py                       # FastAPI entry point
│   ├── database/
│   │   ├── models.py                 # PostgreSQL table definitions (SQLAlchemy)
│   │   └── db.py                     # DB connection + queries
│   ├── routes/
│   │   ├── sessions.py               # Receive tracker + extension data
│   │   └── today.py                  # Today's sessions + score
│   ├── scoring/
│   │   ├── categorizer.py            # URL/app → productive/neutral/unproductive
│   │   └── scorer.py                 # Hourly + daily score calculation
│   └── ai/
│       └── insights.py               # Ollama (dev) / Claude API (prod) calls
├── dashboard/                        # Next.js web frontend
│   ├── pages/
│   │   ├── index.jsx                 # Landing page
│   │   ├── dashboard.jsx             # Today's productivity view
│   │   └── settings.jsx              # App/URL category config
│   └── components/
│       ├── ScoreCard.jsx             # Hourly + daily score display
│       ├── AppTimeline.jsx           # App/URL usage chart
│       └── InsightsPanel.jsx         # Ollama AI insights
├── config/
│   └── categories.json               # URL/app → category mappings
├── tests/
├── CLAUDE.md                         # This file
├── CHECKPOINT.md                     # Build progress tracker
└── README.md
```

## Security Model
- All API traffic over **HTTPS**
- Every request includes a **Bearer token** in the Authorization header
- API rejects requests without a valid token
- Token generated once per user, stored in extension + tracker config

## Environment Variables
```
DATABASE_URL=             # PostgreSQL connection string
OLLAMA_HOST=              # Ollama local endpoint (default: http://localhost:11434)
ANTHROPIC_API_KEY=        # Swap in for production AI insights
POLL_INTERVAL=5           # Seconds between window checks
IDLE_THRESHOLD=120        # Seconds before marking as idle
```

## Running Locally (Development)
```bash
# API
cd api
pip install -r requirements.txt
uvicorn main:app --reload --port 8765

# Dashboard
cd dashboard
npm install
npm run dev

# Tracker
cd tracker
python main.py

# Ollama (separate terminal)
ollama run llama3
```