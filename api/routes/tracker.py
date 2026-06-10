from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from sqlalchemy import text
from pydantic import BaseModel
from datetime import datetime
from typing import Optional
from database import get_db
from models import Event, DomainLabel
from classifier import classify, hardcoded_classify
from auth import verify_token

router = APIRouter()

class AppEvent(BaseModel):
    app_name: str
    window_title: Optional[str] = None
    timestamp: str
    duration: Optional[float] = None  # seconds spent in this app

class TrackerPayload(BaseModel):
    events: list[AppEvent]

PRODUCTIVE_APPS = {
    "code", "xcode", "terminal", "iterm2", "pycharm",
    "webstorm", "intellij idea", "figma", "notion", "linear",
    "slack", "zoom", "cursor"
}

UNPRODUCTIVE_APPS = {
    "spotify", "netflix", "vlc", "youtube music",
    "messages", "facetime"
}

NEUTRAL_APPS = {
    "finder", "mail",
    "calendar", "notes", "system preferences", "system settings"
}

BROWSER_APPS = {
    "arc", "chrome", "safari", "firefox", "brave browser",
    "microsoft edge", "opera", "brave", "vivaldi", "chromium", "internet explorer",
    "edge"
}

def classify_app(app_name: str) -> tuple[str, int]:
    name = app_name.lower()
    
    if name in BROWSER_APPS:
        return None  # defer to URL-based classification for browsers  
    
    if name in PRODUCTIVE_APPS:
        return "productive", 1
    if name in UNPRODUCTIVE_APPS:
        return "unproductive", -1
    if name in NEUTRAL_APPS:
        return "neutral", 0
    
    return "neutral", 0  # default unknown apps to neutral

@router.post("/tracker/sessions")
async def ingest_tracker(payload: TrackerPayload, db: Session = Depends(get_db), _=Depends(verify_token)):
    saved = 0
    seen_apps = set()

    for event in payload.events:
        result = classify_app(event.app_name)

        if result is None:
            continue  # skip browser apps since they will be captured by the extension with URL context

        label, score = result

        # cache app classification in domain_labels table reusing same structure
        if event.app_name and event.app_name not in seen_apps:
            db.execute(text("""
                INSERT INTO domain_labels (domain, label, source, created_at)
                VALUES (:domain, :label, :source, :created_at)
                ON CONFLICT (domain) DO NOTHING
            """), {
                "domain": event.app_name.lower(),
                "label": label,
                "source": "hardcoded",
                "created_at": datetime.utcnow()
            })
            seen_apps.add(event.app_name)

        db.add(Event(
            app_name=event.app_name,
            title=event.window_title,
            duration_seconds=event.duration,
            timestamp=datetime.fromisoformat(event.timestamp),
            source="tracker",
            label=label,
            score=score
        ))

        saved += 1

    db.commit()
    return { "saved": saved }