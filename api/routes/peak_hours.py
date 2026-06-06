# routes/peak_hours.py
#
# Peak hours = user self-reports when they feel most focused/productive.
# The feature can be toggled on/off globally.
#
# GET  /peak-hours                → all 24 hour slots + whether prompting is enabled
# POST /peak-hours                → set rating for a specific hour (0-4 scale)
# GET  /peak-hours/settings       → just the enabled toggle
# PATCH /peak-hours/settings      → toggle prompting on/off
# GET  /peak-hours/prompt         → returns the current hour's prompt if it's due
#                                   (extension calls this; returns null if prompting off
#                                    or hour already rated today)

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import text
from pydantic import BaseModel, Field
from typing import Optional
from database import get_db
from models import PeakHourRating, PeakHourSettings
from auth import verify_token
from datetime import datetime, date
import uuid

router = APIRouter()

class HourRating(BaseModel):
    hour: int = Field(..., ge=0, le=23, description="Hour of day 0-23")
    rating: int = Field(..., ge=0, le=4, description="0=exhausted 1=low 2=ok 3=good 4=peak")
    note: Optional[str] = None   # optional free-text note

class SettingsUpdate(BaseModel):
    prompting_enabled: bool

RATING_LABELS = {0: "exhausted", 1: "low energy", 2: "okay", 3: "focused", 4: "peak"}

def _get_or_create_settings(db: Session) -> PeakHourSettings:
    settings = db.query(PeakHourSettings).first()
    if not settings:
        settings = PeakHourSettings(id=uuid.uuid4(), prompting_enabled=True)
        db.add(settings)
        db.commit()
        db.refresh(settings)
    return settings

def _avg_ratings(db: Session) -> dict:
    """Return average rating per hour across all recorded days."""
    rows = db.execute(text("""
        SELECT hour, ROUND(AVG(rating)::numeric, 2) AS avg_rating, COUNT(*) AS days_recorded
        FROM peak_hour_ratings
        GROUP BY hour
        ORDER BY hour
    """)).fetchall()
    return {row.hour: {"avg_rating": float(row.avg_rating), "days": row.days_recorded} for row in rows}

@router.get("/peak-hours")
def get_peak_hours(db: Session = Depends(get_db), _=Depends(verify_token)):
    settings = _get_or_create_settings(db)
    averages = _avg_ratings(db)

    # Today's ratings
    today_rows = db.execute(text("""
        SELECT hour, rating, note
        FROM peak_hour_ratings
        WHERE rated_date = :today
    """), {"today": date.today()}).fetchall()
    today_map = {row.hour: {"rating": row.rating, "note": row.note} for row in today_rows}

    hours = []
    for h in range(24):
        avg = averages.get(h, {})
        today = today_map.get(h)
        hours.append({
            "hour":           h,
            "label":          f"{h:02d}:00",
            "today_rating":   today["rating"] if today else None,
            "today_note":     today["note"] if today else None,
            "avg_rating":     avg.get("avg_rating"),
            "days_recorded":  avg.get("days", 0),
            "rating_label":   RATING_LABELS.get(today["rating"]) if today else None,
            "is_peak":        avg.get("avg_rating", 0) >= 3.5,
        })

    return {
        "prompting_enabled": settings.prompting_enabled,
        "hours": hours,
        "peak_hours": [h["hour"] for h in hours if h["is_peak"]],
    }


@router.post("/peak-hours", status_code=201)
def rate_hour(body: HourRating, db: Session = Depends(get_db), _=Depends(verify_token)):
    today = date.today()

    # Upsert: if already rated this hour today, update it
    existing = db.execute(text("""
        SELECT id FROM peak_hour_ratings
        WHERE hour = :hour AND rated_date = :today
    """), {"hour": body.hour, "today": today}).fetchone()

    if existing:
        db.execute(text("""
            UPDATE peak_hour_ratings
            SET rating = :rating, note = :note
            WHERE id = :id
        """), {"rating": body.rating, "note": body.note, "id": existing.id})
    else:
        db.execute(text("""
            INSERT INTO peak_hour_ratings (id, hour, rating, note, rated_date, created_at)
            VALUES (:id, :hour, :rating, :note, :today, :now)
        """), {
            "id":     str(uuid.uuid4()),
            "hour":   body.hour,
            "rating": body.rating,
            "note":   body.note,
            "today":  today,
            "now":    datetime.utcnow(),
        })

    db.commit()
    return {
        "hour":         body.hour,
        "rating":       body.rating,
        "rating_label": RATING_LABELS[body.rating],
        "note":         body.note,
        "date":         str(today),
    }


@router.get("/peak-hours/settings")
def get_settings(db: Session = Depends(get_db), _=Depends(verify_token)):
    settings = _get_or_create_settings(db)
    return {"prompting_enabled": settings.prompting_enabled}


@router.patch("/peak-hours/settings")
def update_settings(body: SettingsUpdate, db: Session = Depends(get_db), _=Depends(verify_token)):
    settings = _get_or_create_settings(db)
    settings.prompting_enabled = body.prompting_enabled
    db.commit()
    return {"prompting_enabled": settings.prompting_enabled}


@router.get("/peak-hours/prompt")
def get_prompt(db: Session = Depends(get_db), _=Depends(verify_token)):
    """
    Called by the Chrome extension once per hour.
    Returns a prompt if:
      - prompting is enabled
      - the current hour hasn't been rated yet today
    Otherwise returns null so the extension stays silent.
    """
    settings = _get_or_create_settings(db)

    if not settings.prompting_enabled:
        return {"should_prompt": False, "reason": "prompting disabled"}

    current_hour = datetime.utcnow().hour
    already_rated = db.execute(text("""
        SELECT 1 FROM peak_hour_ratings
        WHERE hour = :hour AND rated_date = :today
        LIMIT 1
    """), {"hour": current_hour, "today": date.today()}).fetchone()

    if already_rated:
        return {"should_prompt": False, "reason": "already rated"}

    return {
        "should_prompt": True,
        "hour":          current_hour,
        "hour_label":    f"{current_hour:02d}:00",
        "question":      f"How focused are you feeling right now ({current_hour:02d}:00)?",
        "options": [
            {"value": 0, "label": "😴 Exhausted"},
            {"value": 1, "label": "😐 Low energy"},
            {"value": 2, "label": "🙂 Okay"},
            {"value": 3, "label": "💪 Focused"},
            {"value": 4, "label": "⚡ Peak"},
        ],
        "post_to": "/peak-hours",
    }