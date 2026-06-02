import sys
from pathlib import Path

# Ensure project root is on sys.path so tracker package can be resolved
project_root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(project_root))

from tracker.session_manager import open_session, close_session, merge_sessions
from datetime import datetime

def test_open_session():
    session = open_session("Code", "window_watcher.py — momentum")
    assert session.app_name == "Code"
    assert session.window_title == "window_watcher.py — momentum"
    assert session.end_time is None
    assert session.duration == 0.0

def test_close_session():
    session = open_session("Code", "window_watcher.py — momentum")
    close_session(session)
    # what would you assert here?
    assert session.end_time is not None
    assert session.duration > 0


def test_merge_sessions():
    session1 = open_session("Code", "window_watcher.py — momentum")
    session1.start_time = datetime(2024, 6, 1, 10, 0, 0)
    session1.end_time = datetime(2024, 6, 1, 10, 30, 0)
    session1.duration = (session1.end_time - session1.start_time).total_seconds()

    session2 = open_session("Code", "window_watcher.py — momentum")
    session2.start_time = datetime(2024, 6, 1, 10, 30, 0)
    session2.end_time = datetime(2024, 6, 1, 11, 0, 0)
    session2.duration = (session2.end_time - session2.start_time).total_seconds()

    merged_session = merge_sessions(session1, session2)

    assert merged_session.app_name == "Code"
    assert merged_session.window_title == "window_watcher.py — momentum"
    assert merged_session.start_time == datetime(2024, 6, 1, 10, 0, 0)
    assert merged_session.end_time == datetime(2024, 6, 1, 11, 0, 0)
    assert merged_session.duration == 3600.0