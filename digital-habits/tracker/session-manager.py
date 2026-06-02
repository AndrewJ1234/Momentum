from dataclasses import dataclass
from datetime import datetime

@dataclass
class Session:
    app_name: str
    window_title: str
    start_time: datetime
    end_time: datetime = None
    duration: float = 0.0

def open_session(app_name, window_title):
    # creates and returns a new Session
    start_time = datetime.now()
    return Session(app_name=app_name, window_title=window_title, start_time=start_time)

def close_session(session):
    # sets end time and duration
    session.end_time = datetime.now()
    session.duration = (session.end_time - session.start_time).total_seconds()
    return session

def merge_sessions(session1, session2):
    # combines two sessions
    if session1.app_name != session2.app_name or session1.window_title != session2.window_title:
        raise ValueError("Sessions must be for the same app and window to merge")
    end_time = max(session1.end_time, session2.end_time) if session1.end_time and session2.end_time else None
    duration = (end_time - min(session1.start_time, session2.start_time)).total_seconds() if end_time else 0.0

    merged_session = Session(
        app_name=session1.app_name,
        window_title=session1.window_title,
        start_time=min(session1.start_time, session2.start_time),
        end_time=end_time,
        duration=duration
    )
    return merged_session