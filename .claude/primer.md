# primer.md — Active Session State

> Rewrite at end of every session. Current state only — permanent facts live in CLAUDE.md.

## Branch
`dev`

## Last Session — 2026-06-11

### Completed
- Fixed macOS tracker: `import requests` → `import httpx`
- Fixed browser reopen bug in tracker flush loop
- Fixed `datetime.utcnow().hour` → `datetime.now().hour` in peak_hours.py
- Added desktop app 3-tier classification (hardcoded → DB cache → Ollama)
- Rewrote `api/routes/tracker.py` with full classification pipeline
- Updated `/insights` to use `COALESCE(url, app_name)`
- Added `ollama_classify_app()` to classifier.py
- Fixed peak hours notification spam: alarm was 1 min, `should_prompt` always true until rated
- Added `lastPromptedHour` dedup in `chrome.storage.session`, waking-hours gate (7am–11pm), `chrome.runtime.onStartup` alarm revival
- Fixed `rating-inject.js` crash: background now passes URL via `window.__momentumRatingUrl`
- Updated CHECKPOINT.md; removed `.claude/settings.local.json` from git

## Next Steps
1. Commit notification + rating-inject fixes
2. End-to-end test: tracker → extension → dashboard
3. Consider "dismiss" button on rating overlay

## Tech Debt (pre-ship)
- `FLUSH_INTERVAL_MINUTES` and `GOAL_CHECK_INTERVAL_MINUTES` still `1` (dev) — change to `60`/`5`
- Hardcoded `dev-token-123` in background.js `onInstalled`
- No cloud deployment yet
