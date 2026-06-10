from fastapi import FastAPI
from routes import goals, peak_hours, top_domains
from routes import tracker, sessions, scores
from fastapi.middleware.cors import CORSMiddleware
from database import engine
from sqlalchemy import text

app = FastAPI()

@app.on_event("startup")
def run_migrations():
    with engine.connect() as conn:
        conn.execute(text("ALTER TABLE events ADD COLUMN IF NOT EXISTS duration_seconds FLOAT;"))
        conn.commit()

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
app.include_router(peak_hours.router)  # peak_hours router
app.include_router(goals.router)       # goals router
    