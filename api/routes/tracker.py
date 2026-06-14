from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from sqlalchemy import text
from pydantic import BaseModel
from datetime import datetime
from typing import Optional
from database import get_db
from models import Event, DomainLabel
from classifier import ollama_classify_app, SCORE_MAP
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
    # Editors & IDEs
    "code", "xcode", "cursor", "windsurf", "zed",
    "pycharm", "webstorm", "intellij idea", "android studio", "goland", "rubymine", "clion", "rider",
    "sublime text", "vim", "neovim", "emacs", "bbedit", "nova", "textmate",
    # Terminals
    "terminal", "iterm2", "warp", "ghostty", "alacritty", "kitty", "hyper",
    # Design
    "figma", "sketch", "affinity designer", "affinity photo", "affinity publisher",
    "adobe photoshop", "adobe illustrator", "adobe premiere pro", "adobe after effects",
    "adobe xd", "davinci resolve", "final cut pro", "logic pro",
    # Databases & API tools
    "sequel pro", "tableplus", "postico", "datagrip", "db browser for sqlite",
    "postman", "insomnia", "proxyman", "charles", "paw",
    # Dev tools
    "docker desktop", "simulator", "instruments", "reveal",
    "fork", "sourcetree", "tower", "github desktop",
    # Writing & notes (knowledge work)
    "obsidian", "notion", "bear", "craft", "ulysses", "ia writer", "typora", "markdown editor",
    "day one", "drafts", "microsoft onenote", "onenote",
    # Task & project management
    "linear", "things", "omnifocus", "todoist", "ticktick", "asana",
    # Communication (work)
    "slack", "zoom", "microsoft teams", "discord", "loom",
    # Office
    "microsoft word", "microsoft excel", "microsoft powerpoint",
    "pages", "numbers", "keynote", "google docs", "google sheets", "google slides",
    # AI assistants (work tools)
    "claude", "chatgpt", "cursor ai",
}

UNPRODUCTIVE_APPS = {
    # Music / media players (passive consumption)
    "spotify", "apple music", "youtube music", "tidal", "deezer",
    "vlc", "quicktime player", "infuse", "plex", "jellyfin",
    # Social & messaging (personal)
    "messages", "facetime", "snapchat", "instagram", "tiktok", "twitter",
    "reddit", "facebook",
    # Games
    "chess", "steam", "epic games", "battle.net", "gog galaxy", "itch.io",
    "minecraft", "roblox",
}

NEUTRAL_APPS = {
    # macOS system
    "finder", "system preferences", "system settings",
    "activity monitor", "disk utility", "console", "keychain access",
    "app store", "migration assistant", "boot camp assistant",
    # Comms (personal, not games/social)
    "mail", "calendar", "contacts", "reminders", "notes",
    # Media (passive but not games)
    "preview", "photos", "podcasts", "apple tv", "music",
    # Utilities
    "1password", "bitwarden", "lastpass",
    "alfred", "raycast", "bartender", "cleanmymac",
    "rectangle", "magnet", "moom",
    "istatmenus", "stats", "usage",
    "dropbox", "google drive", "onedrive",
    "zoom", "loom",
}

BROWSER_APPS = {
    "arc", "chrome", "google chrome", "safari", "firefox",
    "brave browser", "brave", "microsoft edge", "opera",
    "vivaldi", "chromium", "internet explorer", "edge",
}


def _classify_app_hardcoded(name: str) -> str | None:
    """Returns a hardcoded label for well-known apps, None if unknown."""
    if name in PRODUCTIVE_APPS:   return "productive"
    if name in UNPRODUCTIVE_APPS: return "unproductive"
    if name in NEUTRAL_APPS:      return "neutral"
    return None


@router.post("/tracker/sessions")
async def ingest_tracker(payload: TrackerPayload, db: Session = Depends(get_db), _=Depends(verify_token)):
    saved = 0

    for event in payload.events:
        app_key = event.app_name.lower()

        # Skip browser apps — URLs are classified by the Chrome extension
        if app_key in BROWSER_APPS:
            continue

        # 1. Hardcoded rules (instant, always correct)
        label = _classify_app_hardcoded(app_key)
        label_source = "hardcoded"

        if label is None:
            # 2. Check domain_labels cache (covers previously Ollama-classified apps)
            cached = db.query(DomainLabel).filter_by(domain=app_key).first()
            if cached:
                label = cached.label
                label_source = cached.source
            else:
                # 3. Ollama fallback for unknown apps
                label = await ollama_classify_app(event.app_name, event.window_title or "")
                label_source = "ollama"
                db.execute(text("""
                    INSERT INTO domain_labels (domain, label, source, created_at)
                    VALUES (:domain, :label, :source, :created_at)
                    ON CONFLICT (domain) DO UPDATE SET label = :label, source = :source
                """), {
                    "domain": app_key,
                    "label": label,
                    "source": "ollama",
                    "created_at": datetime.utcnow(),
                })
        else:
            # Cache hardcoded result so it's visible in domain_labels
            db.execute(text("""
                INSERT INTO domain_labels (domain, label, source, created_at)
                VALUES (:domain, :label, :source, :created_at)
                ON CONFLICT (domain) DO NOTHING
            """), {
                "domain": app_key,
                "label": label,
                "source": "hardcoded",
                "created_at": datetime.utcnow(),
            })

        score = SCORE_MAP[label]

        db.add(Event(
            app_name=event.app_name,
            title=event.window_title,
            duration_seconds=event.duration,
            timestamp=datetime.fromisoformat(event.timestamp),
            source="tracker",
            label=label,
            score=score,
        ))
        saved += 1

    db.commit()
    return {"saved": saved}
