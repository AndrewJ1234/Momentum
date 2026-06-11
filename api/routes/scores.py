from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy import func, text
from classifier import generate_insight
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

@router.get("/scores/daily")
def get_daily_scores(
    days: int = Query(default=365, ge=7, le=365),
    db: Session = Depends(get_db),
    _=Depends(verify_token)
):
    rows = db.execute(text(f"""
        SELECT
            date_trunc('day', timestamp) AS period,
            SUM(score)                   AS total_score,
            COUNT(*)                     AS total_events,
            COUNT(*) FILTER (WHERE score =  1) AS productive,
            COUNT(*) FILTER (WHERE score = -1) AS unproductive,
            COUNT(*) FILTER (WHERE score =  0) AS neutral
        FROM events
        WHERE timestamp >= now() - interval '{days} days'
        GROUP BY 1
        ORDER BY 1
    """)).fetchall()

    return {
        "data": [
            {
                "period_start":   row.period.isoformat(),
                "total_score":    row.total_score,
                "total_events":   row.total_events,
                "productive":     row.productive,
                "unproductive":   row.unproductive,
                "neutral":        row.neutral,
            }
            for row in rows
        ]
    }

@router.get("/insights")
async def get_insights(
    period: str = Query(default="daily", enum=["daily", "weekly", "monthly", "yearly"]),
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

    stats = db.execute(text(f"""
        SELECT
            COUNT(*) as total_events,
            COUNT(*) FILTER (WHERE score = 1)  as productive,
            COUNT(*) FILTER (WHERE score = -1) as unproductive,
            COUNT(*) FILTER (WHERE score = 0)  as neutral,
            SUM(score) as total_score
        FROM events
        WHERE timestamp >= now() - interval '{interval}'
    """)).fetchone()

    # Combine URLs (browser) and app names (tracker) into a single ranked list
    top_productive = db.execute(text(f"""
        SELECT COALESCE(
            regexp_replace(url, '^https?://(www\\.)?', ''),
            app_name
        ) AS item
        FROM events
        WHERE score = 1
        AND timestamp >= now() - interval '{interval}'
        AND (url IS NOT NULL OR app_name IS NOT NULL)
        GROUP BY item
        ORDER BY COUNT(*) DESC
        LIMIT 3
    """)).fetchall()

    top_unproductive = db.execute(text(f"""
        SELECT COALESCE(
            regexp_replace(url, '^https?://(www\\.)?', ''),
            app_name
        ) AS item
        FROM events
        WHERE score = -1
        AND timestamp >= now() - interval '{interval}'
        AND (url IS NOT NULL OR app_name IS NOT NULL)
        GROUP BY item
        ORDER BY COUNT(*) DESC
        LIMIT 3
    """)).fetchall()

    stats_dict = {
        "period": period,
        "total_events": stats.total_events,
        "productive": stats.productive,
        "unproductive": stats.unproductive,
        "neutral": stats.neutral,
        "total_score": stats.total_score,
        "top_productive": [row.item for row in top_productive],
        "top_unproductive": [row.item for row in top_unproductive],
    }

    insight = await generate_insight(stats_dict)

    return {
        "period": period,
        "stats": stats_dict,
        "insight": insight
    }