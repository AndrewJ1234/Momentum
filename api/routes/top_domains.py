# routes/top_domains.py

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy import text
from database import get_db
from auth import verify_token

router = APIRouter()

@router.get("/top-domains")
def get_top_domains(
    period: str = Query(default="daily", enum=["daily", "weekly", "monthly", "yearly"]),
    limit: int = Query(default=5, ge=1, le=20),
    db: Session = Depends(get_db),
    _=Depends(verify_token)
):
    if period == "daily":
        interval = "1 day"
    elif period == "weekly":
        interval = "7 days"
    elif period == "monthly":
        interval = "30 days"
    else:
        interval = "365 days"

    rows = db.execute(text(f"""
        SELECT
            -- extract just the domain from the URL
            regexp_replace(
                regexp_replace(url, '^https?://(www\\.)?', ''),
                '/.*$', ''
            ) AS domain,
            COUNT(*)            AS visit_count,
            MAX(label)          AS label,
            SUM(score)          AS total_score,
            COUNT(*) FILTER (WHERE score = 1)  AS productive,
            COUNT(*) FILTER (WHERE score = -1) AS unproductive
        FROM events
        WHERE timestamp >= now() - interval '{interval}'
          AND url IS NOT NULL
        GROUP BY domain
        ORDER BY visit_count DESC
        LIMIT :limit
    """), {"limit": limit}).fetchall()

    return {
        "period": period,
        "domains": [
            {
                "domain":        row.domain,
                "visit_count":   row.visit_count,
                "label":         row.label,
                "total_score":   row.total_score,
                "productive":    row.productive,
                "unproductive":  row.unproductive,
            }
            for row in rows
        ]
    }


@router.get("/top-apps")
def get_top_apps(
    period: str = Query(default="daily", enum=["daily", "weekly", "monthly", "yearly"]),
    limit: int = Query(default=5, ge=1, le=20),
    db: Session = Depends(get_db),
    _=Depends(verify_token)
):
    intervals = {"daily": "1 day", "weekly": "7 days", "monthly": "30 days", "yearly": "365 days"}
    interval = intervals[period]

    rows = db.execute(text(f"""
        SELECT
            app_name,
            COUNT(*)                          AS session_count,
            COALESCE(SUM(duration_seconds), 0) AS total_seconds,
            MAX(label)                         AS label,
            SUM(score)                         AS total_score,
            COUNT(*) FILTER (WHERE score =  1) AS productive,
            COUNT(*) FILTER (WHERE score = -1) AS unproductive
        FROM events
        WHERE timestamp >= now() - interval '{interval}'
          AND app_name IS NOT NULL
          AND source = 'tracker'
        GROUP BY app_name
        ORDER BY total_seconds DESC, session_count DESC
        LIMIT :limit
    """), {"limit": limit}).fetchall()

    return {
        "period": period,
        "apps": [
            {
                "app_name":      row.app_name,
                "session_count": row.session_count,
                "total_seconds": float(row.total_seconds),
                "label":         row.label,
                "total_score":   row.total_score,
                "productive":    row.productive,
                "unproductive":  row.unproductive,
            }
            for row in rows
        ]
    }