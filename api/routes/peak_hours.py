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


@router.get("/peak-hours/correlation")
def get_correlation(days: int = 30, db: Session = Depends(get_db), _=Depends(verify_token)):
    """
    For each hour 0-23, returns avg focus rating + productivity % from actual browsing.
    Used to show the correlation between self-reported focus and real productivity.
    """
    rating_rows = db.execute(text("""
        SELECT hour,
               ROUND(AVG(rating)::numeric, 2) AS avg_rating,
               COUNT(*) AS rating_count
        FROM peak_hour_ratings
        WHERE rated_date >= CURRENT_DATE - :days * INTERVAL '1 day'
        GROUP BY hour ORDER BY hour
    """), {"days": days}).fetchall()

    score_rows = db.execute(text("""
        SELECT EXTRACT(HOUR FROM timestamp)::int AS hour,
               COUNT(*) FILTER (WHERE label = 'productive')   AS productive,
               COUNT(*) FILTER (WHERE label = 'unproductive') AS unproductive,
               COUNT(*) AS total
        FROM events
        WHERE timestamp >= NOW() - :days * INTERVAL '1 day'
        GROUP BY EXTRACT(HOUR FROM timestamp) ORDER BY hour
    """), {"days": days}).fetchall()

    rating_map = {r.hour: {"avg_rating": float(r.avg_rating), "count": r.rating_count} for r in rating_rows}
    score_map  = {r.hour: {
        "productivity_pct": round(r.productive / r.total * 100) if r.total > 0 else None,
        "total_events": r.total,
    } for r in score_rows}

    hours = []
    for h in range(24):
        ri = rating_map.get(h, {})
        si = score_map.get(h, {})
        hours.append({
            "hour":             h,
            "avg_rating":       ri.get("avg_rating"),
            "rating_count":     ri.get("count", 0),
            "productivity_pct": si.get("productivity_pct"),
            "total_events":     si.get("total_events", 0),
        })
    return {"hours": hours}


@router.get("/peak-hours/ai-insights")
async def get_ai_insights(days: int = 30, db: Session = Depends(get_db), _=Depends(verify_token)):
    """
    AI analysis of peak hours correlated with actual productivity.
    Returns specific, data-backed claims about the user's best work windows.
    """
    # Reuse correlation data
    corr = get_correlation(days, db, _)
    active = [h for h in corr["hours"] if h["avg_rating"] is not None or h["productivity_pct"] is not None]

    if not active:
        return {"insight": None, "reason": "no_data"}

    def fmt_hour(h: int) -> str:
        return f"{'12' if h % 12 == 0 else h % 12}{'AM' if h < 12 else 'PM'}"

    lines = []
    for h in active:
        parts = [f"{fmt_hour(h['hour'])}"]
        if h["avg_rating"] is not None:
            parts.append(f"focus {h['avg_rating']:.1f}/4")
        if h["productivity_pct"] is not None:
            parts.append(f"productivity {h['productivity_pct']}%")
        if h["total_events"]:
            parts.append(f"{h['total_events']} events")
        lines.append(", ".join(parts))

    prompt = (
        "You are a productivity coach analyzing a user's digital habits data.\n\n"
        f"Hourly data (last {days} days):\n" + "\n".join(lines) + "\n\n"
        "Write a concise analysis (3-4 sentences) that:\n"
        "1. Names the specific peak hours with exact numbers as proof\n"
        "2. Identifies any low-energy windows and when they occur\n"
        "3. Notes any correlation (or mismatch) between self-reported focus and actual productivity\n"
        "4. Gives one concrete, actionable scheduling tip\n"
        "Be specific. Use the actual hours and percentages from the data."
    )

    try:
        import httpx, os
        async with httpx.AsyncClient(timeout=30) as client:
            res = await client.post(
                f"{os.getenv('OLLAMA_URL')}/api/generate",
                json={"model": "qwen3.5", "prompt": prompt, "stream": False, "think": False}
            )
            text_out = res.json()["response"].strip()
            # Find the strongest peak hour for the summary badge
            rated = [h for h in corr["hours"] if h["avg_rating"] is not None]
            peak  = max(rated, key=lambda h: h["avg_rating"]) if rated else None
            return {
                "insight":      text_out,
                "peak_hour":    peak["hour"] if peak else None,
                "peak_rating":  peak["avg_rating"] if peak else None,
                "hours_analyzed": len(active),
            }
    except Exception as e:
        return {"insight": None, "reason": str(e)}


@router.get("/peak-hours/history")
def get_history(days: int = 7, db: Session = Depends(get_db), _=Depends(verify_token)):
    """
    Returns all ratings for the past N days as { date, hour, rating } rows.
    Used by the dashboard's hour×day heatmap.
    """
    rows = db.execute(text("""
        SELECT rated_date::text AS date, hour, rating
        FROM peak_hour_ratings
        WHERE rated_date >= CURRENT_DATE - :days * INTERVAL '1 day'
        ORDER BY rated_date, hour
    """), {"days": days}).fetchall()
    return {"ratings": [{"date": r.date, "hour": r.hour, "rating": r.rating} for r in rows]}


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