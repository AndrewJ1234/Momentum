# routes/reminders.py
#
# Reminder schema:
#   type = "leetcode"  → config: { "topic": "trees", "sheet_url": "..." }
#   type = "general"   → config: { "message": "...", "url": "..." }
#   cron_expr          : standard 5-field cron, e.g. "0 21 * * *" = 9 pm daily
#
# GET    /reminders              → list all
# POST   /reminders              → create
# PATCH  /reminders/{id}         → update (toggle, change schedule, etc.)
# DELETE /reminders/{id}         → delete
# GET    /reminders/pending       → polled by extension; returns + acks unnotified log entries
# POST   /reminders/log/{id}/opened → mark a log entry as opened (user clicked "Open")

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import text
from pydantic import BaseModel
from typing import Optional, Any
from database import get_db
from models import Reminder, ReminderLog
from auth import verify_token
import uuid
from datetime import datetime

router = APIRouter()

# ── Pydantic schemas ─────────────────────────────────────────────────────────

class ReminderCreate(BaseModel):
    name: str
    type: str                         # "leetcode" | "general"
    config: dict[str, Any] = {}
    cron_expr: str                    # "0 21 * * *"
    enabled: bool = True

class ReminderUpdate(BaseModel):
    name: Optional[str] = None
    type: Optional[str] = None
    config: Optional[dict[str, Any]] = None
    cron_expr: Optional[str] = None
    enabled: Optional[bool] = None

# ── Helpers ──────────────────────────────────────────────────────────────────

def _reminder_to_dict(r: Reminder) -> dict:
    return {
        "id":        str(r.id),
        "name":      r.name,
        "type":      r.type,
        "config":    r.config,
        "cron_expr": r.cron_expr,
        "enabled":   r.enabled,
        "created_at": r.created_at.isoformat(),
    }

# ── CRUD routes ──────────────────────────────────────────────────────────────

@router.get("/reminders")
def list_reminders(db: Session = Depends(get_db), _=Depends(verify_token)):
    reminders = db.query(Reminder).order_by(Reminder.created_at).all()
    return [_reminder_to_dict(r) for r in reminders]


@router.post("/reminders", status_code=201)
def create_reminder(body: ReminderCreate, db: Session = Depends(get_db), _=Depends(verify_token)):
    # Validate cron expression
    try:
        from apscheduler.triggers.cron import CronTrigger
        CronTrigger.from_crontab(body.cron_expr)
    except Exception:
        raise HTTPException(status_code=400, detail=f"Invalid cron expression: {body.cron_expr}")

    reminder = Reminder(
        id=uuid.uuid4(),
        name=body.name,
        type=body.type,
        config=body.config,
        cron_expr=body.cron_expr,
        enabled=body.enabled,
    )
    db.add(reminder)
    db.commit()
    db.refresh(reminder)

    # Schedule it immediately without a full reload
    from scheduler import schedule_reminder
    schedule_reminder(reminder)

    return _reminder_to_dict(reminder)


@router.patch("/reminders/{reminder_id}")
def update_reminder(reminder_id: str, body: ReminderUpdate, db: Session = Depends(get_db), _=Depends(verify_token)):
    reminder = db.query(Reminder).filter(Reminder.id == reminder_id).first()
    if not reminder:
        raise HTTPException(status_code=404, detail="Reminder not found")

    if body.name is not None:
        reminder.name = body.name
    if body.type is not None:
        reminder.type = body.type
    if body.config is not None:
        reminder.config = body.config
    if body.cron_expr is not None:
        try:
            from apscheduler.triggers.cron import CronTrigger
            CronTrigger.from_crontab(body.cron_expr)
        except Exception:
            raise HTTPException(status_code=400, detail=f"Invalid cron expression: {body.cron_expr}")
        reminder.cron_expr = body.cron_expr
    if body.enabled is not None:
        reminder.enabled = body.enabled

    db.commit()
    db.refresh(reminder)

    # Re-schedule (or remove) the job
    from scheduler import schedule_reminder, remove_reminder
    if reminder.enabled:
        schedule_reminder(reminder)
    else:
        remove_reminder(str(reminder.id))

    return _reminder_to_dict(reminder)


@router.delete("/reminders/{reminder_id}", status_code=204)
def delete_reminder(reminder_id: str, db: Session = Depends(get_db), _=Depends(verify_token)):
    reminder = db.query(Reminder).filter(Reminder.id == reminder_id).first()
    if not reminder:
        raise HTTPException(status_code=404, detail="Reminder not found")

    from scheduler import remove_reminder
    remove_reminder(reminder_id)

    db.delete(reminder)
    db.commit()


# ── Extension polling ────────────────────────────────────────────────────────

@router.get("/reminders/pending")
def pending_reminders(db: Session = Depends(get_db), _=Depends(verify_token)):
    """
    Polled by the Chrome extension every minute.
    Returns reminder log entries fired in the last 10 minutes that haven't
    been delivered yet, then marks them as notified so they aren't returned again.
    """
    rows = db.execute(text("""
        SELECT rl.id, rl.reminder_id, rl.fired_at,
               rl.problem_slug, rl.problem_title, rl.problem_url,
               r.name, r.type, r.config
        FROM reminder_log rl
        JOIN reminders r ON r.id = rl.reminder_id
        WHERE rl.notified_at IS NULL
          AND rl.fired_at > NOW() - INTERVAL '10 minutes'
        ORDER BY rl.fired_at
    """)).mappings().fetchall()

    if not rows:
        return []

    # Mark as notified so the extension doesn't see them again
    ids = [str(row["id"]) for row in rows]
    db.execute(text("""
        UPDATE reminder_log SET notified_at = NOW()
        WHERE id = ANY(ARRAY[:ids]::uuid[])
    """), {"ids": ids})
    db.commit()

    result = []
    for row in rows:
        item: dict = {
            "log_id":      str(row["id"]),
            "reminder_id": str(row["reminder_id"]),
            "name":        row["name"],
            "type":        row["type"],
        }
        config = row["config"] or {}
        if row["type"] == "leetcode":
            item["problem_title"] = row["problem_title"]
            item["problem_url"]   = row["problem_url"]
            item["sheet_url"]     = config.get("sheet_url")
        else:
            item["message"]           = config.get("message", row["name"])
            item["url"]               = config.get("url")
            item["min_time_minutes"]  = config.get("min_time_minutes")  # optional: enables page tracking
        result.append(item)

    return result


@router.post("/reminders/log/{log_id}/opened", status_code=204)
def mark_opened(log_id: str, db: Session = Depends(get_db), _=Depends(verify_token)):
    """Called by the extension when the user clicks 'Open Problem' or 'Open Link'."""
    db.execute(
        text("UPDATE reminder_log SET opened = TRUE WHERE id = :id"),
        {"id": log_id},
    )
    db.commit()


@router.post("/reminders/log/{log_id}/completed", status_code=204)
def mark_completed(log_id: str, db: Session = Depends(get_db), _=Depends(verify_token)):
    """Called by the extension when the user clicks 'Mark Done' — stops enforcement loop."""
    db.execute(
        text("UPDATE reminder_log SET completed = TRUE, opened = TRUE WHERE id = :id"),
        {"id": log_id},
    )
    db.commit()


@router.get("/reminders/{reminder_id}/history")
def reminder_history(reminder_id: str, db: Session = Depends(get_db), _=Depends(verify_token)):
    """Returns the last 30 log entries for a reminder (for the dashboard history view)."""
    rows = db.execute(text("""
        SELECT id, fired_at, problem_slug, problem_title, problem_url, notified_at, opened, completed
        FROM reminder_log
        WHERE reminder_id = :rid
        ORDER BY fired_at DESC
        LIMIT 30
    """), {"rid": reminder_id}).mappings().fetchall()

    return [
        {
            "id":            str(r["id"]),
            "fired_at":      r["fired_at"].isoformat(),
            "problem_slug":  r["problem_slug"],
            "problem_title": r["problem_title"],
            "problem_url":   r["problem_url"],
            "notified":      r["notified_at"] is not None,
            "opened":        r["opened"],
            "completed":     r["completed"],
        }
        for r in rows
    ]
