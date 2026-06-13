# API Architecture

## Data Flow

```
Chrome extension  →  POST /sessions/batch
macOS tracker     →  POST /tracker/sessions
                         ↓
                   classifier.py
                   1. domain_labels cache hit → label
                   2. hardcoded list hit → label + write cache
                   3. Ollama → label + write cache
                         ↓
                   events table + scores table
                         ↓
Next.js dashboard ←  GET /scores, /insights, /top-domains, /peak-hours, /goals
```

## Key Files

| File | Role |
|---|---|
| `database.py` | Engine + `SessionLocal` + `get_db()` dependency |
| `models.py` | ORM: `events`, `domain_labels`, `scores`, `Goal`, `PeakHourRating` |
| `auth.py` | Bearer token middleware — 401 if missing/wrong |
| `classifier.py` | 3-tier classification + `generate_insight()` |
| `main.py` | FastAPI entry, CORS, router registration |

## events table — dual source

| source | url | app_name |
|---|---|---|
| `extension` | `github.com/...` | null |
| `tracker` | null | `Figma` |

Scoring uses `COALESCE(url, app_name)` to unify both.
