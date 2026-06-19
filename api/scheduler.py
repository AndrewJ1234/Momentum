# scheduler.py
#
# APScheduler wrapper. Imported by main.py (startup/shutdown) and by the
# reminders router (to add/remove jobs when reminders are created or updated).

import json
import random
import uuid
import logging
from datetime import datetime, timezone as _tz
from pathlib import Path

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from sqlalchemy import text

from database import SessionLocal
from models import Reminder, ReminderLog

logger = logging.getLogger(__name__)

# How long to keep raw data before purging (days).
# Scores (hourly/daily aggregates) are kept indefinitely — they're tiny and
# valuable for year-over-year comparisons.
RETENTION = {
    "events": 30,        # raw tracker/extension events
    "reminder_log": 90,  # reminder fire history
}

# Use the machine's local timezone so cron expressions are in wall-clock time.
_local_tz = datetime.now(_tz.utc).astimezone().tzinfo
_scheduler = BackgroundScheduler(timezone=_local_tz)

DATA_DIR = Path(__file__).parent / "data"


# ── Public API ───────────────────────────────────────────────────────────────

def start():
    _load_all_jobs()
    _schedule_retention()
    _scheduler.start()
    logger.info("[Reminders] Scheduler started.")


def stop():
    _scheduler.shutdown(wait=False)


def schedule_reminder(reminder: Reminder):
    """Add or replace the APScheduler job for a single Reminder ORM object."""
    job_id = str(reminder.id)
    _scheduler.add_job(
        _fire_reminder,
        CronTrigger.from_crontab(reminder.cron_expr, timezone=_local_tz),
        args=[job_id],
        id=job_id,
        replace_existing=True,
    )
    logger.info(f"[Reminders] Scheduled '{reminder.name}' ({reminder.cron_expr})")

    # APScheduler computes the *next* future occurrence, so a cron matching the
    # current minute is skipped until tomorrow. Fire immediately if it matches now.
    _fire_if_matches_now(job_id, reminder.cron_expr)


def remove_reminder(reminder_id: str):
    """Remove the APScheduler job for a reminder (called on disable/delete)."""
    try:
        _scheduler.remove_job(reminder_id)
        logger.info(f"[Reminders] Removed job {reminder_id}")
    except Exception:
        pass  # job may not exist yet


# ── Internal ─────────────────────────────────────────────────────────────────

def _fire_if_matches_now(job_id: str, cron_expr: str):
    """
    APScheduler always schedules the *next* future occurrence, so if the cron
    expression matches the current minute it won't fire until tomorrow.
    This function detects that case and adds a one-shot date job to fire in 2s.
    """
    from apscheduler.triggers.date import DateTrigger
    from datetime import timedelta

    parts = cron_expr.strip().split()
    if len(parts) != 5:
        return

    minute_str, hour_str, _dom, _month, dow_str = parts
    now = datetime.now(_local_tz)

    def _matches(field: str, value: int) -> bool:
        if field == '*':
            return True
        for part in field.split(','):
            if '-' in part:
                lo, hi = part.split('-', 1)
                if int(lo) <= value <= int(hi):
                    return True
            elif part.isdigit() and int(part) == value:
                return True
        return False

    # dow: cron uses 0=Sun or 7=Sun; Python weekday() is 0=Mon..6=Sun
    py_dow = now.weekday()               # Mon=0 … Sun=6
    cron_dow = (py_dow + 1) % 7         # convert to cron Sun=0 … Sat=6

    if (
        _matches(minute_str, now.minute)
        and _matches(hour_str, now.hour)
        and _matches(dow_str, cron_dow)
    ):
        imm_id = f"{job_id}_immediate"
        _scheduler.add_job(
            _fire_reminder,
            DateTrigger(run_date=datetime.now(_local_tz) + timedelta(seconds=2)),
            args=[job_id],
            id=imm_id,
            replace_existing=True,
        )
        logger.info(f"[Reminders] Firing immediately for job {job_id} (cron matches current minute)")


def _schedule_retention():
    """Register the nightly data-retention purge at 02:00 local time."""
    _scheduler.add_job(
        _purge_old_data,
        CronTrigger(hour=2, minute=0, timezone=_local_tz),
        id="retention_purge",
        replace_existing=True,
    )
    logger.info("[Retention] Nightly purge scheduled at 02:00.")


def _purge_old_data():
    """
    Delete rows older than their configured retention window.
    Raw events are expensive to store but already summarised in the scores
    table, so 30 days is more than enough for any detailed drill-down.
    """
    db = SessionLocal()
    try:
        totals = {}
        for table, days in RETENTION.items():
            result = db.execute(
                text(f"DELETE FROM {table} WHERE created_at < NOW() - INTERVAL '{days} days'")
            )
            totals[table] = result.rowcount
        db.commit()
        logger.info(f"[Retention] Purged: { {t: f'{n} rows' for t, n in totals.items()} }")
    except Exception as e:
        logger.error(f"[Retention] Purge failed: {e}")
        db.rollback()
    finally:
        db.close()


def _load_all_jobs():
    """Load all enabled reminders from DB and schedule them."""
    db = SessionLocal()
    try:
        reminders = db.query(Reminder).filter(Reminder.enabled == True).all()
        for r in reminders:
            schedule_reminder(r)
        logger.info(f"[Reminders] Loaded {len(reminders)} reminder jobs.")
    finally:
        db.close()


def _fire_reminder(reminder_id: str):
    """Called by APScheduler when a reminder's cron fires."""
    db = SessionLocal()
    try:
        reminder = db.query(Reminder).filter(Reminder.id == reminder_id).first()
        if not reminder or not reminder.enabled:
            return

        problem_slug = problem_title = problem_url = None

        if reminder.type == "leetcode":
            cfg = reminder.config or {}
            topic      = cfg.get("topic", "arrays")
            difficulty = cfg.get("difficulty")  # None → any difficulty
            problem = _pick_leetcode_problem(reminder_id, topic, db, difficulty)
            if problem:
                problem_slug  = problem["slug"]
                problem_title = problem["title"]
                problem_url   = f"https://leetcode.com/problems/{problem['slug']}/"

        log = ReminderLog(
            id=uuid.uuid4(),
            reminder_id=reminder.id,
            fired_at=datetime.utcnow(),
            problem_slug=problem_slug,
            problem_title=problem_title,
            problem_url=problem_url,
        )
        db.add(log)
        db.commit()
        logger.info(f"[Reminders] Fired '{reminder.name}' → {problem_title or 'general'}")
    except Exception as e:
        logger.error(f"[Reminders] Error firing reminder {reminder_id}: {e}")
    finally:
        db.close()


def _pick_leetcode_problem(reminder_id: str, topic: str, db, difficulty: str | None = None) -> dict | None:
    """
    Weighted random selection from the seed file for the given topic.
    Weights: never solved = 10, solved once = 3, solved 2+ times = 1.
    If difficulty is given (Easy/Medium/Hard), only problems of that level are candidates.
    """
    seeds_path = DATA_DIR / "leetcode_seeds.json"
    try:
        with open(seeds_path) as f:
            seeds = json.load(f)
    except FileNotFoundError:
        logger.error(f"[Reminders] leetcode_seeds.json not found at {seeds_path}")
        return None

    # Normalize topic key (spaces → underscores, lowercase)
    key = topic.lower().replace(" ", "_").replace("-", "_")
    problems = seeds.get(key) or seeds.get("arrays", [])
    if not problems:
        return None

    # Filter by difficulty when specified
    if difficulty and difficulty.lower() not in ("any", ""):
        cap = difficulty.capitalize()
        filtered = [p for p in problems if p.get("difficulty") == cap]
        if filtered:
            problems = filtered
        # else fall back to all difficulties for this topic

    # Query solve history for this reminder
    rows = db.execute(text("""
        SELECT problem_slug, COUNT(*) AS cnt
        FROM reminder_log
        WHERE reminder_id = :rid AND problem_slug IS NOT NULL
        GROUP BY problem_slug
    """), {"rid": reminder_id}).fetchall()
    history = {r.problem_slug: r.cnt for r in rows}

    weights = []
    for p in problems:
        cnt = history.get(p["slug"], 0)
        weights.append(10 if cnt == 0 else 3 if cnt == 1 else 1)

    return random.choices(problems, weights=weights, k=1)[0]
