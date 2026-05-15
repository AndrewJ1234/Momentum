# CHECKPOINT.md — Build Progress

> Last updated: 2026-05-15
> Current phase: 0 — Project setup

---

## Legend
- ✅ Done
- 🔄 In progress
- ⬜ Not started
- 🔒 Paid tier (implement later)

---

## Phase 0 — Project Setup
- ✅ Define tech stack (Python + Electron)
- ✅ Define free vs paid feature split
- ✅ Create CLAUDE.md (project spec)
- ✅ Create CHECKPOINT.md (this file)
- ⬜ Initialize Python project + `requirements.txt`
- ⬜ Initialize Electron + React project
- ⬜ Set up `.env` + `python-dotenv`
- ⬜ Create folder structure

---

## Phase 1 — Core Tracker (Free Tier)
- ⬜ `window_watcher.py` — poll active app/window title every 5s
- ⬜ `idle_detector.py` — detect mouse/keyboard idle (2min threshold)
- ⬜ `session_manager.py` — open, close, and merge sessions
- ⬜ `schema.sql` — define SQLite tables
- ⬜ `db.py` — DB connection, insert, and query helpers
- ⬜ `categorizer.py` — map app names → productive/neutral/unproductive
- ⬜ `categories.json` — default category config file
- ⬜ `scorer.py` — calculate productivity score 0–100
- ⬜ `main.py` — daemon entry point (runs tracker loop)

---

## Phase 2 — API Layer
- ⬜ FastAPI app setup (`api/main.py`)
- ⬜ `GET /today` — return today's sessions + score (free)
- ⬜ `GET /today/breakdown` — app-by-app time breakdown (free)
- ⬜ `GET /history` — return N days of history 🔒
- ⬜ `GET /insights` — return AI-generated insight 🔒
- ⬜ Tier gating middleware (free vs paid check)

---

## Phase 3 — Electron Dashboard (UI)
- ⬜ Electron + React scaffold
- ⬜ `Dashboard.jsx` — main today view
- ⬜ `ScoreCard.jsx` — productivity score (big number + ring chart)
- ⬜ `AppTimeline.jsx` — bar chart of app usage
- ⬜ Fetch from local FastAPI (`localhost:8765`)
- ⬜ Free tier lock screen / upgrade prompt

---

## Phase 4 — Paid Tier: AI Insights 🔒
- ⬜ `ai/insights.py` — call Anthropic Claude API
- ⬜ Build prompt with weekly activity summary
- ⬜ Parse and return structured insight text
- ⬜ `InsightsPanel.jsx` — display AI insights in UI
- ⬜ Stripe integration for payment + license verification

---

## Phase 5 — Paid Tier: Health Integrations 🔒
- ⬜ `integrations/fitbit.py` — OAuth + sleep data fetch
- ⬜ `integrations/apple_health.py` — HealthKit bridge
- ⬜ Correlate sleep score with productivity score
- ⬜ Surface sleep data in dashboard

---

## Phase 6 — Polish + Distribution
- ⬜ Package Python daemon with PyInstaller
- ⬜ Package Electron app as `.dmg`
- ⬜ macOS menu bar icon (tray app)
- ⬜ Auto-launch on login (LaunchAgent)
- ⬜ Onboarding flow (first-run setup)
- ⬜ Settings screen (categories, idle threshold, etc.)

---

## Bugs & Notes
> Add issues here as they come up during development

- None yet

---

## Decision Log
| Date | Decision | Reason |
|---|---|---|
| 2026-05-15 | Python over Go | Better macOS bindings, Anthropic SDK, faster prototyping |
| 2026-05-15 | SQLite over Postgres | Local-first, no server needed, simple packaging |
| 2026-05-15 | FastAPI over Flask | Async support, auto docs, cleaner routing |
| 2026-05-15 | Free tier = today only | Clear upgrade incentive, simple DB query filter |
