# CHECKPOINT.md — Build Progress

> Last updated: 2026-05-15
> Current phase: 0 — Architecture finalized, ready to build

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
- ⬜ Initialize Python project + `requirements.txt`
- ⬜ Initialize Next.js dashboard project
- ⬜ Set up `.env` + `python-dotenv`
- ⬜ Create folder structure
- ⬜ Set up PostgreSQL (local dev instance)
- ⬜ Install and test Ollama locally

---

## Phase 1 — macOS Tracker
- ⬜ `window_watcher.py` — poll active app + window title every 5s (AppKit + Quartz)
- ⬜ `idle_detector.py` — detect keyboard/mouse idle (2min threshold)
- ⬜ `session_manager.py` — open, close, merge sessions
- ⬜ `main.py` — daemon entry point
- ⬜ Send session data to cloud API via HTTPS + Bearer token

---

## Phase 2 — Chrome Extension
- ⬜ `manifest.json` — Manifest V3 config
- ⬜ `background.js` — watch active tab URL + title changes
- ⬜ Send URL + tab title to API on tab change
- ⬜ Bearer token auth header on every request
- ⬜ Handle offline/retry logic

---

## Phase 3 — Cloud API
- ⬜ FastAPI app setup (`api/main.py`)
- ⬜ PostgreSQL connection + SQLAlchemy models
- ⬜ `POST /sessions` — receive tracker + extension data
- ⬜ Bearer token middleware
- ⬜ `GET /today` — today's sessions + hourly scores
- ⬜ `GET /today/breakdown` — app/URL time breakdown
- ⬜ Deploy to cloud (Railway / Render / Fly.io)
- ⬜ HTTPS + SSL certificate

---

## Phase 4 — Scoring Engine
- ⬜ `categories.json` — default URL/app → category mappings
- ⬜ `categorizer.py` — map app names + URLs → productive/neutral/unproductive
- ⬜ `scorer.py` — hourly + daily score calculation
- ⬜ Idle time excluded from score

---

## Phase 5 — Next.js Dashboard
- ⬜ Next.js project scaffold
- ⬜ `pages/dashboard.jsx` — today's productivity view
- ⬜ `components/ScoreCard.jsx` — hourly + daily score display
- ⬜ `components/AppTimeline.jsx` — app/URL usage chart (peak hours visible)
- ⬜ `pages/settings.jsx` — category configuration
- ⬜ Fetch from cloud API

---

## Phase 6 — AI Insights (Ollama)
- ⬜ Install + test Ollama locally (llama3)
- ⬜ `ai/insights.py` — send daily summary to Ollama
- ⬜ Display insights in dashboard
- ⬜ Abstract AI client so Claude API can be swapped in later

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

---

## Bugs & Notes
> Add issues here as they come up

- None yet