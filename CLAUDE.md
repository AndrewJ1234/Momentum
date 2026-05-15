# CLAUDE.md — Digital Habits Tracker

## Project Overview
A macOS desktop app that monitors digital habits, tracks productivity, and provides AI-powered insights. Built with Python (backend daemon) + Electron (UI dashboard).

## Product Tiers
- **Free**: Today's data only, basic productivity score, manual app categorization
- **Paid**: Full history, AI insights via Claude API, Fitbit + Apple Health integration, auto-categorization, CSV/PDF exports

## Tech Stack
| Layer | Technology | Purpose |
|---|---|---|
| Tracker Daemon | Python 3.11+ | Polls active window every 5s, detects idle |
| System Access | `pyobjc` / `AppKit` | macOS window/app name access |
| Database | SQLite (via `sqlite3`) | Local storage of sessions |
| API Server | FastAPI | Bridge between Python backend and Electron UI |
| Frontend | Electron + React | Dashboard UI |
| Charts | Recharts | Data visualization |
| AI Insights | Anthropic Claude API | Paid tier analysis |
| Auth/Payments | Stripe | Paid tier gating |
| Health Data | Fitbit API + Apple HealthKit | Sleep + activity (paid) |

## Project Structure
```
digital-habits/
├── backend/
│   ├── tracker/
│   │   ├── __init__.py
│   │   ├── window_watcher.py      # macOS active window polling
│   │   ├── idle_detector.py       # Mouse/keyboard idle detection
│   │   └── session_manager.py     # Start/end/merge sessions
│   ├── database/
│   │   ├── __init__.py
│   │   ├── schema.sql             # SQLite schema definitions
│   │   ├── db.py                  # DB connection + queries
│   │   └── migrations/            # Schema version migrations
│   ├── scoring/
│   │   ├── __init__.py
│   │   ├── categorizer.py         # App → productive/neutral/unproductive
│   │   └── scorer.py              # Productivity score 0–100
│   ├── api/
│   │   ├── __init__.py
│   │   ├── main.py                # FastAPI app entry point
│   │   └── routes/
│   │       ├── today.py           # Free tier endpoints
│   │       ├── history.py         # Paid tier endpoints
│   │       └── insights.py        # AI insight endpoints (paid)
│   ├── ai/
│   │   ├── __init__.py
│   │   └── insights.py            # Claude API calls for analysis
│   ├── integrations/              # Paid tier only
│   │   ├── fitbit.py
│   │   └── apple_health.py
│   └── main.py                    # Daemon entry point
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── Dashboard.jsx      # Main today view
│   │   │   ├── ScoreCard.jsx      # Productivity score display
│   │   │   ├── AppTimeline.jsx    # App usage chart
│   │   │   └── InsightsPanel.jsx  # AI insights (paid)
│   │   ├── App.jsx
│   │   └── main.js                # Electron entry
│   ├── package.json
│   └── electron.js
├── data/
│   └── habits.db                  # SQLite database (gitignored)
├── config/
│   └── categories.json            # App → category mappings
├── tests/
├── CLAUDE.md                      # This file
├── CHECKPOINT.md                  # Build progress tracker
├── requirements.txt
└── README.md
```

## Coding Conventions
- Python: follow PEP8, use type hints everywhere
- Use `dataclasses` or `pydantic` models for data structures
- All DB queries go through `database/db.py` — no raw SQL elsewhere
- Feature flag `IS_PAID` gates all paid functionality
- Never hardcode API keys — use `.env` + `python-dotenv`
- Poll interval: 5 seconds (configurable in `config/`)

## Key Design Decisions
1. **Local-first**: All data stays on device in SQLite. No cloud sync (yet).
2. **Daemon + API**: Python runs as a background process, exposes a local FastAPI server on `localhost:8765` for Electron to consume.
3. **Free tier enforcement**: SQLite queries for free users filter to `DATE('now')` only. History is stored but not surfaced without paid unlock.
4. **Idle threshold**: 2 minutes of no input = session ends. Configurable.

## Environment Variables
```
ANTHROPIC_API_KEY=        # Required for paid AI insights
STRIPE_SECRET_KEY=        # Required for payment processing
FITBIT_CLIENT_ID=         # Optional, paid tier
FITBIT_CLIENT_SECRET=     # Optional, paid tier
IS_PAID=false             # Toggle for tier (will be Stripe-verified in prod)
POLL_INTERVAL=5           # Seconds between window checks
IDLE_THRESHOLD=120        # Seconds before marking as idle
```

## Running Locally
```bash
# Backend
cd backend
pip install -r requirements.txt
python main.py

# Frontend (separate terminal)
cd frontend
npm install
npm run dev
```
