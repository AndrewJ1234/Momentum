# CHECKPOINT.md — Build Progress

> Last updated: 2026-06-11
> Current phase: Active development — core pipeline working end-to-end

---

## Legend
- ✅ Done
- 🔄 In progress
- ⬜ Not started
- 🔮 Future (post-MVP)

---

## Architecture Decisions Log
| Date | Decision | Reason |
|---|---|---|
| 2026-05-15 | Python over Go | Better macOS bindings, Anthropic SDK, faster prototyping |
| 2026-05-15 | PostgreSQL over SQLite | Cloud-hosted; SQLite locks on concurrent writes |
| 2026-05-15 | Next.js over Electron | API is cloud-hosted; website works on any device |
| 2026-05-15 | Chrome Extension over ScreenCaptureKit | Gets exact URLs cheaply without AI |
| 2026-05-15 | Hosted API over localhost | Scales to multiple users, enables web dashboard |
| 2026-05-15 | Ollama over Claude API | Free during development; swap to Claude API for production |
| 2026-05-15 | No paid tier for MVP | Build for yourself first, validate before monetizing |
| 2026-05-15 | Percentage score over binary | Spectrum gives richer data for peak hour detection |
| 2026-05-15 | Two activity states (active/idle) | Neutral and idle are indistinguishable without screen capture; not worth the complexity |
| 2026-05-15 | 2 min idle threshold | Long enough to exclude walking away, short enough to catch reading |
| 2026-06-11 | Unified events table for browser + desktop | Single scoring pipeline; COALESCE(url, app_name) combines both sources |
| 2026-06-11 | 3-tier app classification | hardcoded rules → domain_labels DB cache → Ollama fallback; fast + accurate |
| 2026-06-11 | domain_labels doubles as app cache | Same table used for browser domains and desktop app names (keyed by lowercase) |

---

## Scoring Model (Finalized)
- **Active** — any keyboard, mouse, scroll, or tab input detected
- **Idle** — no input for 2 minutes; excluded from all scoring
- **Hourly score** = productive active minutes / total active minutes × 100
- **Daily score** = average of all hourly scores (idle hours excluded)

---

## Phase 0 — Project Setup
- ✅ Define tech stack
- ✅ Finalize architecture
- ✅ Finalize scoring model
- ✅ Create CLAUDE.md
- ✅ Create CHECKPOINT.md
- ✅ Initialize Python project + `requirements.txt`
- ✅ Initialize Next.js dashboard project
- ✅ Set up `.env` + `python-dotenv`
- ✅ Create folder structure
- ✅ Set up PostgreSQL (local dev instance)
- ✅ Install and test Ollama locally

---

## Phase 1 — macOS Tracker
- ✅ `window_watcher.py` — poll active app + window title every 5s (AppKit + Quartz)
- ✅ `idle_detector.py` — detect keyboard/mouse idle (2min threshold)
- ✅ `session_manager.py` — open, close, merge sessions
- ✅ `main.py` — daemon entry point with 60s flush loop
- ✅ Send session data to API via Bearer token (`httpx`)
- ✅ Buffer sessions in memory, flush every 60s
- ✅ Skip browser apps (classified by extension instead)
- ✅ PID-based window title matching (AppKit + CGWindowListCopyWindowInfo)

---

## Phase 2 — Chrome Extension
- ✅ `manifest.json` — Manifest V3 config
- ✅ `background.js` — watch active tab URL + title changes, heartbeat
- ✅ Send URL + tab title to API on tab change
- ✅ Bearer token auth header on every request
- ✅ Goal blocking — shows `blocked.html` when daily limit reached
- ✅ Focus rating prompts — injects iframe overlay instead of notification buttons (MV3 workaround)
- ✅ `rating-inject.js` + `rating.html` + `rating.js` — focus rating UI flow

---

## Phase 3 — Cloud API
- ✅ FastAPI app (`api/main.py`) with CORS + router registration
- ✅ PostgreSQL connection + SQLAlchemy models
- ✅ `POST /sessions` — receive Chrome extension tab events
- ✅ `POST /tracker/sessions` — receive macOS tracker app events
- ✅ Bearer token middleware (`auth.py`)
- ✅ `GET /scores` — hourly/daily/weekly/monthly score aggregates
- ✅ `GET /scores/daily` — daily scores for heatmap/calendar
- ✅ `GET /top-domains` — top visited domains by period
- ✅ `GET /insights` — AI-generated productivity summary
- ✅ `GET/POST /peak-hours` — focus ratings per hour
- ✅ `GET/POST /goals` — screen time limits per domain
- ⬜ Deploy to cloud (Railway / Render / Fly.io)
- ⬜ HTTPS + SSL certificate

---

## Phase 4 — Scoring Engine / Classifier
- ✅ `classifier.py` — hardcoded domain lists (productive/neutral/unproductive)
- ✅ Subdomain fallback (e.g. `play.hulu.com` → `hulu.com`)
- ✅ Keyword rules (`UNPRODUCTIVE_URL_KEYWORDS`) catch entertainment regardless of domain
- ✅ Ollama fallback (`qwen2.5:1.5b`) for unknown browser URLs
- ✅ Desktop app classification — hardcoded lists for 50+ known apps
- ✅ Ollama fallback for unknown desktop apps (`ollama_classify_app()`)
- ✅ `domain_labels` DB cache — avoids re-classifying known apps/domains
- ✅ `SCORE_MAP` — productive=+1, neutral=0, unproductive=-1

---

## Phase 5 — Next.js Dashboard
- ✅ Next.js 16 + React 19 App Router scaffold
- ✅ Main dashboard page (`app/page.tsx`) — Overview / Goals / Focus tabs
- ✅ Productivity score cards (daily, weekly, monthly, yearly)
- ✅ Stacked area chart — productive/neutral/unproductive breakdown over time
- ✅ Top domains list
- ✅ Desktop apps bar chart
- ✅ AI insight cards (`InsightCards` component) — working/habit/tip from Ollama
- ✅ Focus heatmap (`PeakHoursHeatmap.tsx`) — self-reported focus ratings by hour
- ✅ Goals management tab — set/view screen time limits
- ✅ Live refresh indicator + auto-refresh every 60s
- ✅ `formatTimeAgo()` helper for last-updated display
- ✅ Period selector (daily/weekly/monthly/yearly)

---

## Phase 6 — AI Insights (Ollama)
- ✅ `ollama_classify()` — classify browser URLs via `qwen2.5:1.5b`
- ✅ `ollama_classify_app()` — classify desktop apps via `qwen2.5:1.5b`
- ✅ `generate_insight()` — generates working/habit/tip JSON via `qwen3.5`
- ✅ `_parse_json_response()` — strips markdown fences, extracts JSON robustly
- ✅ Insight displayed as structured cards in dashboard
- ⬜ Swap Ollama for Claude API in production

---

## Future (Post-MVP) 🔮
- 🔮 Peak hours analysis (built naturally from hourly scores)
- 🔮 Sleep correlation (Fitbit / Apple Health)
- 🔮 Burnout detection (sustained low scores over time)
- 🔮 Paid tier + Stripe
- 🔮 Claude API swap for production AI
- 🔮 User accounts + multi-user support
- 🔮 CSV/PDF exports
- 🔮 Mobile dashboard
- 🔮 Cloud deployment (Railway / Render / Fly.io)

---

## Bugs Fixed
| Date | File | Bug | Fix |
|---|---|---|---|
| 2026-06-11 | `tracker/main.py` | `import requests` — `requests` not installed in venv | Replaced with `import httpx` throughout |
| 2026-06-11 | `tracker/main.py` | Browser reopen bug: flush loop reopened browser as tracked session | Added `if not is_browser(app_name)` guard after flush |
| 2026-06-11 | `api/routes/peak_hours.py` | `datetime.utcnow().hour` returned UTC hour, not local time | Changed to `datetime.now().hour` |
| 2026-06-11 | `tracker/main.py` | `ModuleNotFoundError` when run as `python tracker/main.py` | Must be run as `python -m tracker.main` from `digital_habits/` |

---

## Run Commands (Dev)
```bash
# API (port 8000)
cd api && uvicorn main:app --reload --port 8000

# Dashboard (port 3000)
cd dashboard && npm run dev

# macOS Tracker (must use -m, not direct path)
cd digital_habits && python -m tracker.main

# Ollama
ollama run qwen2.5:1.5b
```
