# primer.md — Layer 2: Active Session State

> Rewrite this at the end of every session.
> Describes where the project is RIGHT NOW, not permanent facts (those live in CLAUDE.md).

---

## Active Project
Momentum — productivity tracker (local dev, not yet deployed)

## Current Branch
`dev`

## Last Session — 2026-06-11

### Completed
- Fixed macOS tracker not running: `import requests` → `import httpx` (requests not in venv)
- Fixed browser reopen bug in tracker flush loop
- Fixed `datetime.utcnow().hour` → `datetime.now().hour` in peak_hours.py
- Added desktop app tracking: 3-tier classification (hardcoded → DB cache → Ollama)
- Rewrote `api/routes/tracker.py` with full classification pipeline
- Updated `/insights` to use `COALESCE(url, app_name)` combining browser + desktop sources
- Added `ollama_classify_app()` to classifier.py for unknown desktop apps
- Fixed peak hours notification spam: alarm was 1 min (dev value never changed to 60), popup re-fired every minute because `should_prompt` was always true until rated
- Added `lastPromptedHour` deduplication in `chrome.storage.session`
- Added waking-hours gate (7am–11pm only)
- Added `chrome.runtime.onStartup` — alarms were dying on browser restart
- Fixed `rating-inject.js` crash: `chrome.runtime.getURL` is undefined when extension context is stale; background now passes URL via `window.__momentumRatingUrl` global
- Updated CHECKPOINT.md with all phases, bugs fixed, run commands
- Removed `.claude/settings.local.json` from git tracking, added to .gitignore

### Uncommitted Changes
- `digital_habits/extension/background.js` — notification fixes
- `digital_habits/extension/rating-inject.js` — chrome.runtime fix
- `CLAUDE.md` — restructured to 5-layer memory architecture
- `.claude/primer.md` — this file (new)
- `.claude/memory.sh` — new

## Next Steps
1. Commit the notification + rating-inject fixes
2. Test the full flow end-to-end: tracker running → extension capturing → dashboard displaying
3. Consider adding a "dismiss" button to the rating overlay (currently only backdrop click closes it)

## Open Blockers
- None

## Known Issues / Tech Debt
- `FLUSH_INTERVAL_MINUTES` and `GOAL_CHECK_INTERVAL_MINUTES` in background.js are still set to `1` (dev values) — change to `60` and `5` before shipping
- Dev token `dev-token-123` hardcoded in background.js `onInstalled` — replace before shipping
- No cloud deployment yet
- `api/routes/tracker.py` endpoint path inconsistency: registered as `/tracker/sessions` in router but CLAUDE.md listed it as `/tracker`
