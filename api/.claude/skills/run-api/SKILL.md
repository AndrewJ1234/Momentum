---
name: run-api
description: Run, start, launch, smoke-test, or verify the Momentum FastAPI backend. Use when making API changes and needing to confirm endpoints work.
---

FastAPI backend serving all Momentum data. Driven by `smoke.sh`, which launches the server (if not already running) and hits every endpoint with curl. All commands run from `api/`.

## Prerequisites

- PostgreSQL running locally with a `momentum` database (`pg_isready` should pass)
- Python venv at `api/.venv/` with deps installed

```bash
cd api
python3.11 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

> `apscheduler` was missing from `requirements.txt` initially — it was added (v3.11.2). If you get `ModuleNotFoundError: No module named 'apscheduler'`, run the install step above.

## Run (agent path)

```bash
cd api
bash .claude/skills/run-api/smoke.sh
```

The script detects if the server is already up and skips launching a second instance. It tests all 10 endpoints and exits non-zero on any failure.

To launch only (no smoke tests):

```bash
cd api
.venv/bin/uvicorn main:app --port 8000 --reload
```

## Endpoints covered by smoke.sh

| Method | Path | Notes |
|---|---|---|
| GET | `/scores?period=daily\|weekly\|monthly\|yearly` | |
| GET | `/scores/daily` | |
| GET | `/top-domains?period=daily&limit=5` | |
| GET | `/goals` | |
| GET | `/peak-hours` | |
| GET | `/reminders` | |
| POST | `/sessions/batch` | `{"events":[{"url":…,"title":…,"timestamp":…,"duration_seconds":…}]}` |
| POST | `/tracker/sessions` | `{"events":[{"app_name":…,"window_title":…,"timestamp":…,"duration":…}]}` |

Auth: all endpoints require `Authorization: Bearer dev-token-123` (from `api/.env`).

## Manual curl

```bash
TOKEN="dev-token-123"
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8000/scores?period=daily
```

## Gotchas

- **Missing Authorization header → 422, not 401.** FastAPI treats a missing required header as a validation error. Wrong token → 401.
- **`/tracker/sessions` field is `duration`, not `duration_seconds`.** Browser events (`/sessions/batch`) use `duration_seconds`. Desktop events use `duration`. Getting this wrong gives a silent 200 with `{"saved":0}` if the event is a browser app (filtered out), or a 422.
- **`apscheduler` not in requirements.txt.** The scheduler for reminders requires it. Install with `pip install -r requirements.txt` after the fix is pulled.
- **`/insights` calls Ollama.** If Ollama isn't running, the endpoint returns a fallback string rather than erroring. The smoke script skips `/insights` for this reason.
- **Port 8000 already in use.** The smoke script detects this and reuses the running instance. If you need a clean restart: `lsof -ti:8000 | xargs kill -9`.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `ModuleNotFoundError: No module named 'apscheduler'` | `cd api && .venv/bin/pip install APScheduler==3.11.2` |
| `FATAL: database "momentum" does not exist` | `createdb momentum` |
| `[Errno 48] address already in use` | `lsof -ti:8000 | xargs kill -9` |
| `POST /tracker/sessions` returns 422 | Payload must be `{"events":[…]}` with field `duration` (not `duration_seconds`) |
