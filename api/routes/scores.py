from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy import func, text
from database import get_db
from models import Event
from auth import verify_token
from datetime import datetime

router = APIRouter()

@router.get("/scores")
def get_scores(
    period: str = Query(default="weekly", enum=["daily", "weekly", "monthly", "yearly"]),
    db: Session = Depends(get_db),
    _=Depends(verify_token)
):
    if period == "daily":
        trunc = "hour"
        interval = "1 day"
    elif period == "weekly":
        trunc = "day"
        interval = "7 days"
    elif period == "monthly":
        trunc = "day"
        interval = "30 days"
    else:
        trunc = "month"
        interval = "365 days"

    # debug — check what postgres thinks now() is
    now_row = db.execute(text("SELECT now()")).fetchone()
    print(f"Postgres now(): {now_row[0]}")

    # debug — check raw event count
    count_row = db.execute(text("SELECT COUNT(*) FROM events")).fetchone()
    print(f"Total events in DB: {count_row[0]}")

    # debug — check how many fall in range
    range_row = db.execute(text(f"""
        SELECT COUNT(*) FROM events
        WHERE timestamp >= now() - interval '{interval}'
    """)).fetchone()
    print(f"Events in range: {range_row[0]}")

    rows = db.execute(text(f"""
        SELECT
            date_trunc('{trunc}', timestamp) as period,
            SUM(score) as total_score,
            COUNT(*) as total_events,
            COUNT(*) FILTER (WHERE score = 1)  as productive,
            COUNT(*) FILTER (WHERE score = -1) as unproductive,
            COUNT(*) FILTER (WHERE score = 0)  as neutral
        FROM events
        WHERE timestamp >= now() - interval '{interval}'
        GROUP BY 1
        ORDER BY 1
    """)).fetchall()

    print(f"Rows returned: {len(rows)}")

    return {
        "period": period,
        "data": [
            {
                "period_start": row.period.isoformat(),
                "total_score": row.total_score,
                "total_events": row.total_events,
                "productive": row.productive,
                "unproductive": row.unproductive,
                "neutral": row.neutral,
            }
            for row in rows
        ]
    }