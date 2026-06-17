from fastapi import FastAPI
from routes import goals, peak_hours, top_domains
from routes import tracker, sessions, scores, reminders, auth
from fastapi.middleware.cors import CORSMiddleware
from database import engine
from sqlalchemy import text
import scheduler

app = FastAPI()

@app.on_event("startup")
def startup():
    # Run schema migrations
    with engine.connect() as conn:
        conn.execute(text("ALTER TABLE events ADD COLUMN IF NOT EXISTS duration_seconds FLOAT;"))
        conn.execute(text("""
            CREATE TABLE IF NOT EXISTS reminders (
                id          UUID PRIMARY KEY,
                name        TEXT NOT NULL,
                type        TEXT NOT NULL,
                config      JSONB NOT NULL DEFAULT '{}',
                cron_expr   TEXT NOT NULL,
                enabled     BOOLEAN NOT NULL DEFAULT TRUE,
                created_at  TIMESTAMP NOT NULL DEFAULT NOW()
            );
        """))
        conn.execute(text("""
            CREATE TABLE IF NOT EXISTS reminder_log (
                id            UUID PRIMARY KEY,
                reminder_id   UUID NOT NULL REFERENCES reminders(id) ON DELETE CASCADE,
                fired_at      TIMESTAMP NOT NULL,
                problem_slug  TEXT,
                problem_title TEXT,
                problem_url   TEXT,
                notified_at   TIMESTAMP,
                opened        BOOLEAN NOT NULL DEFAULT FALSE,
                created_at    TIMESTAMP NOT NULL DEFAULT NOW()
            );
        """))
        conn.execute(text("ALTER TABLE reminder_log ADD COLUMN IF NOT EXISTS completed BOOLEAN NOT NULL DEFAULT FALSE;"))
        conn.commit()

    # Users table
    with engine.connect() as conn:
        conn.execute(text("""
            CREATE TABLE IF NOT EXISTS users (
                id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                email                 TEXT NOT NULL UNIQUE,
                hashed_password       TEXT NOT NULL,
                display_name          TEXT,
                failed_login_attempts INTEGER NOT NULL DEFAULT 0,
                locked_until          TIMESTAMP,
                last_login            TIMESTAMP,
                created_at            TIMESTAMP NOT NULL DEFAULT NOW()
            );
        """))
        conn.commit()

    # Start reminder scheduler
    scheduler.start()

@app.on_event("shutdown")
def shutdown():
    scheduler.stop()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(sessions.router)
app.include_router(scores.router)
app.include_router(tracker.router)
app.include_router(top_domains.router)
app.include_router(peak_hours.router)
app.include_router(goals.router)
app.include_router(reminders.router)
app.include_router(auth.router)
