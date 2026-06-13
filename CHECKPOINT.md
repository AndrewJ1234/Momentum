# CHECKPOINT.md

> Last updated: 2026-06-11

## Status
All core phases complete and working end-to-end:
- Phase 0 Setup, Phase 1 macOS Tracker, Phase 2 Chrome Extension, Phase 3 API, Phase 4 Classifier, Phase 5 Dashboard, Phase 6 AI Insights — all ✅
- Pending: cloud deploy, HTTPS, Claude API swap for prod

## Future (Post-MVP)
- Sleep correlation (Fitbit / Apple Health)
- Burnout detection (sustained low scores)
- Paid tier + Stripe
- User accounts + multi-user
- Cloud deployment (Railway / Render / Fly.io)
- CSV/PDF exports, mobile dashboard

## Bugs Fixed
| Date | File | Bug | Fix |
|---|---|---|---|
| 2026-06-11 | `tracker/main.py` | `import requests` not in venv | → `import httpx` |
| 2026-06-11 | `tracker/main.py` | Browser reopen bug in flush loop | Added `is_browser()` guard after flush |
| 2026-06-11 | `api/routes/peak_hours.py` | `datetime.utcnow().hour` returned UTC | → `datetime.now().hour` |
| 2026-06-11 | `tracker/main.py` | `ModuleNotFoundError` when run directly | Must use `python -m tracker.main` |
