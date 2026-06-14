# routes/goals.py
#
# Goal schema:
#   - domain        : e.g. "instagram.com"  (the site to limit)
#   - limit_minutes : e.g. 120              (daily cap in minutes)
#   - label         : e.g. "Instagram"      (display name)
#   - active        : bool                  (is the goal enforced right now?)
#
# GET  /goals            → list all goals + current usage + breach status
# POST /goals            → create a goal
# PATCH /goals/{id}      → update (toggle active, change limit)
# DELETE /goals/{id}     → remove a goal

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import text
from pydantic import BaseModel
from typing import Optional
from database import get_db
from models import Goal
from auth import verify_token
from day_window import TODAY_START
import uuid

router = APIRouter()

# ── Pydantic schemas ────────────────────────────────────────────────────────

class GoalCreate(BaseModel):
    domain: str
    limit_minutes: int
    label: Optional[str] = None
    active: bool = True

class GoalUpdate(BaseModel):
    limit_minutes: Optional[int] = None
    label: Optional[str] = None
    active: Optional[bool] = None

# ── Helpers ─────────────────────────────────────────────────────────────────

DURATION_FALLBACK = 60  # seconds, for events that predate duration tracking

def _usage_today(domain: str, db: Session) -> float:
    """Return how many minutes the user has spent on `domain` today (4am cutoff)."""
    row = db.execute(text(f"""
        SELECT COALESCE(SUM(COALESCE(duration_seconds, :fallback)), 0) AS total_seconds
        FROM events
        WHERE timestamp >= {TODAY_START}
          AND regexp_replace(
                regexp_replace(url, '^https?://(www\\.)?', ''),
                '/.*$', ''
              ) = :domain
    """), {"domain": domain, "fallback": DURATION_FALLBACK}).fetchone()
    return float(row.total_seconds) / 60.0 if row else 0.0

def _goal_to_dict(goal, usage_minutes: float) -> dict:
    pct = min(100, round((usage_minutes / goal.limit_minutes) * 100)) if goal.limit_minutes > 0 else 0
    return {
        "id":             str(goal.id),
        "domain":         goal.domain,
        "label":          goal.label or goal.domain,
        "limit_minutes":  goal.limit_minutes,
        "used_minutes":   round(usage_minutes, 1),
        "usage_pct":      pct,
        "breached":       usage_minutes >= goal.limit_minutes and goal.active,
        "active":         goal.active,
    }

# ── Routes ──────────────────────────────────────────────────────────────────

@router.get("/goals")
def list_goals(db: Session = Depends(get_db), _=Depends(verify_token)):
    goals = db.query(Goal).order_by(Goal.created_at).all()
    return [_goal_to_dict(g, _usage_today(g.domain, db)) for g in goals]


@router.post("/goals", status_code=201)
def create_goal(body: GoalCreate, db: Session = Depends(get_db), _=Depends(verify_token)):
    # Prevent duplicate domains
    existing = db.query(Goal).filter(Goal.domain == body.domain).first()
    if existing:
        raise HTTPException(status_code=409, detail=f"Goal for {body.domain} already exists")

    goal = Goal(
        id=uuid.uuid4(),
        domain=body.domain,
        limit_minutes=body.limit_minutes,
        label=body.label or body.domain,
        active=body.active,
    )
    db.add(goal)
    db.commit()
    db.refresh(goal)
    return _goal_to_dict(goal, _usage_today(goal.domain, db))


@router.patch("/goals/{goal_id}")
def update_goal(goal_id: str, body: GoalUpdate, db: Session = Depends(get_db), _=Depends(verify_token)):
    goal = db.query(Goal).filter(Goal.id == goal_id).first()
    if not goal:
        raise HTTPException(status_code=404, detail="Goal not found")

    if body.limit_minutes is not None:
        goal.limit_minutes = body.limit_minutes
    if body.label is not None:
        goal.label = body.label
    if body.active is not None:
        goal.active = body.active

    db.commit()
    db.refresh(goal)
    return _goal_to_dict(goal, _usage_today(goal.domain, db))


@router.delete("/goals/{goal_id}", status_code=204)
def delete_goal(goal_id: str, db: Session = Depends(get_db), _=Depends(verify_token)):
    goal = db.query(Goal).filter(Goal.id == goal_id).first()
    if not goal:
        raise HTTPException(status_code=404, detail="Goal not found")
    db.delete(goal)
    db.commit()


@router.get("/goal-status")
def goal_status(db: Session = Depends(get_db), _=Depends(verify_token)):
    """
    Lightweight endpoint polled by the Chrome extension every few minutes.
    Returns only active goals that are breached, so the extension knows
    which domains to block.
    """
    goals = db.query(Goal).filter(Goal.active == True).all()
    breached = []
    for g in goals:
        usage = _usage_today(g.domain, db)
        if usage >= g.limit_minutes:
            breached.append({
                "domain":        g.domain,
                "label":         g.label or g.domain,
                "limit_minutes": g.limit_minutes,
                "used_minutes":  round(usage, 1),
            })
    return {"breached_domains": breached}