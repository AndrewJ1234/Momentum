from tracker.window_watcher import get_active_window
from tracker.idle_detector import get_idle_time
from tracker.session_manager import open_session, close_session
import time
import httpx
import os
from dotenv import load_dotenv

load_dotenv()

API_URL   = os.getenv("API_URL", "http://127.0.0.1:8000")
API_TOKEN = os.getenv("API_BEARER_TOKEN", "dev-token-123")
IDLE_THRESHOLD  = 120   # seconds before marking idle
FLUSH_INTERVAL  = 60    # seconds between API flushes

BROWSER_APPS = {
    "arc", "chrome", "google chrome", "safari", "firefox",
    "brave browser", "brave", "microsoft edge", "opera",
    "vivaldi", "chromium",
}

current_session = None
is_idle         = False
session_buffer  = []
last_flush      = time.time()


def is_browser(app_name: str) -> bool:
    return app_name.lower() in BROWSER_APPS


def record_session(session):
    session_buffer.append({
        "app_name":     session.app_name,
        "window_title": session.window_title,
        "timestamp":    session.start_time.isoformat(),
        "duration":     session.duration,
    })


def flush_to_api():
    global session_buffer
    if not session_buffer:
        return
    try:
        response = httpx.post(
            f"{API_URL}/tracker/sessions",
            json={"events": session_buffer},
            headers={"Authorization": f"Bearer {API_TOKEN}"},
            timeout=10,
        )
        if response.is_success:
            print(f"[Momentum] Flushed {len(session_buffer)} sessions")
            session_buffer = []
        else:
            print(f"[Momentum] Flush failed: {response.status_code}")
    except Exception as e:
        print(f"[Momentum] Flush error: {e}")


while True:
    idle_time              = get_idle_time()
    app_name, window_title = get_active_window()

    if app_name is None:
        time.sleep(5)
        continue

    if idle_time > IDLE_THRESHOLD:
        if current_session:
            close_session(current_session)
            print(f"[idle] closed: {current_session.app_name} ({current_session.duration:.0f}s)")
            if not is_browser(current_session.app_name):
                record_session(current_session)
            current_session = None
        is_idle = True

    else:
        if is_idle or current_session is None:
            if not is_browser(app_name):
                current_session = open_session(app_name, window_title)
                print(f"[open] {app_name} — {window_title}")
            is_idle = False

        elif app_name != current_session.app_name:
            # switched to a different app
            close_session(current_session)
            print(f"[close] {current_session.app_name} ({current_session.duration:.0f}s)")
            if not is_browser(current_session.app_name):
                record_session(current_session)

            if not is_browser(app_name):
                current_session = open_session(app_name, window_title)
                print(f"[open] {app_name} — {window_title}")
            else:
                current_session = None

        elif window_title and window_title != current_session.window_title:
            # same app, different window — update title so the flush captures it
            current_session.window_title = window_title

    # Periodic flush: close current session, flush, reopen so nothing is lost
    if time.time() - last_flush > FLUSH_INTERVAL:
        if current_session and not is_idle:
            close_session(current_session)
            if not is_browser(current_session.app_name):
                record_session(current_session)
            flush_to_api()
            current_session = open_session(app_name, window_title) if not is_browser(app_name) else None
        else:
            flush_to_api()
        last_flush = time.time()

    time.sleep(5)