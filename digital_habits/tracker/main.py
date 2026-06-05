'''
    - ⬜ `main.py` — daemon entry point
    - ⬜ Send session data to cloud API via HTTPS + Bearer token
'''
from tracker.window_watcher import get_active_window
from tracker.idle_detector import get_idle_time
from tracker.session_manager import open_session, close_session
import time
import requests
import os
from dotenv import load_dotenv

load_dotenv()

API_URL = os.getenv("API_URL", "http://127.0.0.1:8000")
API_TOKEN = os.getenv("API_BEARER_TOKEN", "dev-token-123")
IDLE_THRESHOLD = 120
FLUSH_INTERVAL = 60  # flush every 60 seconds

current_session = None
is_idle = False
session_buffer = []
last_flush = time.time()

IDLE_THRESHOLD = 120
current_session = None
is_idle = False

def flush_to_api():
    global session_buffer
    if not session_buffer:
        return

    try:
        response = requests.post(
            f"{API_URL}/tracker/sessions",
            json={"events": session_buffer},
            headers={"Authorization": f"Bearer {API_TOKEN}"},
            timeout=10
        )
        if response.ok:
            print(f"[Momentum] Flushed {len(session_buffer)} sessions to API")
            session_buffer = []
        else:
            print(f"[Momentum] Flush failed: {response.status_code}")
    except Exception as e:
        print(f"[Momentum] Flush error: {e}")

while True:
    idle_time = get_idle_time()
    app_name, window_title = get_active_window()
    
    if idle_time > IDLE_THRESHOLD:
        if current_session:  # if there's an open session
            close_session(current_session)
            print(f"Session closed: {current_session.app_name} - {current_session.duration:.0f}s")
            session_buffer.append({
                "app_name": current_session.app_name,
                "window_title": current_session.window_title,
                "timestamp": current_session.start_time.isoformat(),
                "duration": current_session.duration
            })
            current_session = None
        is_idle = True
    else:
        if is_idle or current_session is None:
            # user just became active or no session exists
            current_session = open_session(app_name, window_title)
            print(f"Session opened: {app_name} - {window_title}")
            is_idle = False
        elif app_name != current_session.app_name:
            # user switched apps
            close_session(current_session)
            print(f"Session closed: {current_session.app_name} - {current_session.duration:.0f}s")
            session_buffer.append({
                "app_name": current_session.app_name,
                "window_title": current_session.window_title,
                "timestamp": current_session.start_time.isoformat(),
                "duration": current_session.duration
            })
            current_session = open_session(app_name, window_title)
            print(f"Session opened: {app_name} - {window_title}")
    if time.time() - last_flush > FLUSH_INTERVAL:
        flush_to_api()
        last_flush = time.time()
        
    
    time.sleep(5)