# routes/top_domains.py

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy import text
from database import get_db
from auth import verify_token
from day_window import TODAY_START

router = APIRouter()

@router.get("/top-domains")
def get_top_domains(
    period: str = Query(default="daily", enum=["daily", "weekly", "monthly", "yearly", "alltime"]),
    limit: int = Query(default=5, ge=1, le=20),
    order_by: str = Query(default="visits", enum=["visits", "time"]),
    db: Session = Depends(get_db),
    _=Depends(verify_token)
):
    # Daily = current logical day (4am cutoff); longer periods = rolling window.
    interval_map = {"weekly": "7 days", "monthly": "30 days", "yearly": "365 days"}
    if period == "daily":
        time_filter = f"AND timestamp >= {TODAY_START}"
    elif period in interval_map:
        time_filter = f"AND timestamp >= now() - interval '{interval_map[period]}'"
    else:
        time_filter = ""

    order_col = "total_seconds" if order_by == "time" else "visit_count"

    rows = db.execute(text(f"""
        SELECT
            regexp_replace(
                regexp_replace(url, '^https?://(www\\.)?', ''),
                '/.*$', ''
            ) AS domain,
            COUNT(*)            AS visit_count,
            SUM(COALESCE(duration_seconds, 60)) AS total_seconds,
            MAX(label)          AS label,
            SUM(score)          AS total_score,
            COUNT(*) FILTER (WHERE score = 1)  AS productive,
            COUNT(*) FILTER (WHERE score = -1) AS unproductive
        FROM events
        WHERE url IS NOT NULL
          {time_filter}
        GROUP BY domain
        ORDER BY {order_col} DESC
        LIMIT :limit
    """), {"limit": limit}).fetchall()

    return {
        "period": period,
        "domains": [
            {
                "domain":        row.domain,
                "visit_count":   row.visit_count,
                "total_seconds": float(row.total_seconds or 0),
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
    intervals = {"weekly": "7 days", "monthly": "30 days", "yearly": "365 days"}
    time_filter = f"timestamp >= {TODAY_START}" if period == "daily" \
        else f"timestamp >= now() - interval '{intervals[period]}'"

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
        WHERE {time_filter}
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