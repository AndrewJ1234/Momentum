from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy import func, text
from classifier import generate_insight
from database import get_db
from models import Event
from auth import verify_token
from day_window import TODAY_START, SHIFT, logical_day
from datetime import datetime

router = APIRouter()

# For events that predate duration tracking, assume 60s as a fallback.
DURATION_FALLBACK = 60

@router.get("/scores")
def get_scores(
    period: str = Query(default="weekly", enum=["daily", "weekly", "monthly", "yearly"]),
    db: Session = Depends(get_db),
    _=Depends(verify_token)
):
    # Daily = the current logical day, bucketed by real clock hour.
    # Longer periods = a rolling window, bucketed by logical day/month.
    if period == "daily":
        bucket = "date_trunc('hour', timestamp)"
        where  = f"timestamp >= {TODAY_START}"
    elif period == "weekly":
        bucket = logical_day()
        where  = "timestamp >= now() - interval '7 days'"
    elif period == "monthly":
        bucket = logical_day()
        where  = "timestamp >= now() - interval '30 days'"
    else:
        bucket = f"date_trunc('month', timestamp - {SHIFT})"
        where  = "timestamp >= now() - interval '365 days'"

    rows = db.execute(text(f"""
        SELECT
            {bucket}                                                               AS period,
            COUNT(*)                                                                AS total_events,
            COUNT(*) FILTER (WHERE score =  1)                                      AS productive,
            COUNT(*) FILTER (WHERE score = -1)                                      AS unproductive,
            COUNT(*) FILTER (WHERE score =  0)                                      AS neutral,
            SUM(COALESCE(duration_seconds, {DURATION_FALLBACK}))                    AS total_active_seconds,
            SUM(COALESCE(duration_seconds, {DURATION_FALLBACK}))
                FILTER (WHERE score =  1)                                           AS productive_seconds,
            SUM(COALESCE(duration_seconds, {DURATION_FALLBACK}))
                FILTER (WHERE score = -1)                                           AS unproductive_seconds,
            ROUND(
                100.0
                * SUM(COALESCE(duration_seconds, {DURATION_FALLBACK})) FILTER (WHERE score =  1)
                / NULLIF(
                    SUM(COALESCE(duration_seconds, {DURATION_FALLBACK})) FILTER (WHERE score =  1)
                    + SUM(COALESCE(duration_seconds, {DURATION_FALLBACK})) FILTER (WHERE score = -1)
                  , 0)
            )                                                                       AS productivity_pct
        FROM events
        WHERE {where}
        GROUP BY 1
        ORDER BY 1
    """)).fetchall()

    return {
        "period": period,
        "data": [
            {
                "period_start":          row.period.isoformat(),
                "total_events":          row.total_events,
                "productive":            row.productive,
                "unproductive":          row.unproductive,
                "neutral":               row.neutral,
                "total_active_seconds":  float(row.total_active_seconds or 0),
                "productive_seconds":    float(row.productive_seconds or 0),
                "unproductive_seconds":  float(row.unproductive_seconds or 0),
                "productivity_pct":      int(row.productivity_pct or 0),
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
            {logical_day()}                                                         AS period,
            COUNT(*)                                                                AS total_events,
            COUNT(*) FILTER (WHERE score =  1)                                      AS productive,
            COUNT(*) FILTER (WHERE score = -1)                                      AS unproductive,
            COUNT(*) FILTER (WHERE score =  0)                                      AS neutral,
            SUM(COALESCE(duration_seconds, {DURATION_FALLBACK}))                    AS total_active_seconds,
            ROUND(
                100.0
                * SUM(COALESCE(duration_seconds, {DURATION_FALLBACK})) FILTER (WHERE score =  1)
                / NULLIF(
                    SUM(COALESCE(duration_seconds, {DURATION_FALLBACK})) FILTER (WHERE score =  1)
                    + SUM(COALESCE(duration_seconds, {DURATION_FALLBACK})) FILTER (WHERE score = -1)
                  , 0)
            )                                                                       AS productivity_pct
        FROM events
        WHERE timestamp >= now() - interval '{days} days'
        GROUP BY 1
        ORDER BY 1
    """)).fetchall()

    return {
        "data": [
            {
                "period_start":         row.period.isoformat(),
                "total_events":         row.total_events,
                "productive":           row.productive,
                "unproductive":         row.unproductive,
                "neutral":              row.neutral,
                "total_active_seconds": float(row.total_active_seconds or 0),
                "productivity_pct":     int(row.productivity_pct or 0),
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
        where_time = f"timestamp >= {TODAY_START}"
    elif period == "weekly":
        where_time = "timestamp >= now() - interval '7 days'"
    elif period == "monthly":
        where_time = "timestamp >= now() - interval '30 days'"
    else:
        where_time = "timestamp >= now() - interval '365 days'"

    stats = db.execute(text(f"""
        SELECT
            COUNT(*)                                                                AS total_events,
            COUNT(*) FILTER (WHERE score =  1)                                      AS productive,
            COUNT(*) FILTER (WHERE score = -1)                                      AS unproductive,
            COUNT(*) FILTER (WHERE score =  0)                                      AS neutral,
            SUM(COALESCE(duration_seconds, {DURATION_FALLBACK}))                    AS total_active_seconds,
            ROUND(
                100.0
                * SUM(COALESCE(duration_seconds, {DURATION_FALLBACK})) FILTER (WHERE score =  1)
                / NULLIF(
                    SUM(COALESCE(duration_seconds, {DURATION_FALLBACK})) FILTER (WHERE score =  1)
                    + SUM(COALESCE(duration_seconds, {DURATION_FALLBACK})) FILTER (WHERE score = -1)
                  , 0)
            )                                                                       AS productivity_pct
        FROM events
        WHERE {where_time}
    """)).fetchone()

    # Combine URLs (browser) and app names (tracker) into a single ranked list,
    # weighted by time spent so brief visits don't dominate.
    top_productive = db.execute(text(f"""
        SELECT COALESCE(
            regexp_replace(url, '^https?://(www\\.)?', ''),
            app_name
        ) AS item
        FROM events
        WHERE score = 1
        AND {where_time}
        AND (url IS NOT NULL OR app_name IS NOT NULL)
        GROUP BY item
        ORDER BY SUM(COALESCE(duration_seconds, {DURATION_FALLBACK})) DESC
        LIMIT 3
    """)).fetchall()

    top_unproductive = db.execute(text(f"""
        SELECT COALESCE(
            regexp_replace(url, '^https?://(www\\.)?', ''),
            app_name
        ) AS item
        FROM events
        WHERE score = -1
        AND {where_time}
        AND (url IS NOT NULL OR app_name IS NOT NULL)
        GROUP BY item
        ORDER BY SUM(COALESCE(duration_seconds, {DURATION_FALLBACK})) DESC
        LIMIT 3
    """)).fetchall()

    stats_dict = {
        "period":               period,
        "total_events":         stats.total_events,
        "productive":           stats.productive,
        "unproductive":         stats.unproductive,
        "neutral":              stats.neutral,
        "total_active_seconds": float(stats.total_active_seconds or 0),
        "productivity_pct":     int(stats.productivity_pct or 0),
        "top_productive":       [row.item for row in top_productive],
        "top_unproductive":     [row.item for row in top_unproductive],
    }

    insight = await generate_insight(stats_dict)

    return {
        "period":  period,
        "stats":   stats_dict,
        "insight": insight,
    }
