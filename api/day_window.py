# Logical-day boundary.
#
# A "day" runs from 4am to 3:59am, not midnight to midnight. Activity before 4am
# counts toward the day you *started* (e.g. a 1:40am session belongs to the night
# before). events.timestamp is stored as naive local time, so all the SQL below
# operates in local wall-clock terms.

from datetime import datetime, timedelta, date

DAY_CUTOFF_HOURS = 4
SHIFT = f"interval '{DAY_CUTOFF_HOURS} hours'"

# Start of the current logical day, as a naive-local timestamp.
TODAY_START = f"(date_trunc('day', LOCALTIMESTAMP - {SHIFT}) + {SHIFT})"


def logical_day(col: str = "timestamp") -> str:
    """SQL expr → calendar-midnight of the logical day a timestamp belongs to."""
    return f"date_trunc('day', {col} - {SHIFT})"


def logical_today() -> date:
    """Python → today's date under the 4am cutoff (before 4am → yesterday)."""
    return (datetime.now() - timedelta(hours=DAY_CUTOFF_HOURS)).date()
