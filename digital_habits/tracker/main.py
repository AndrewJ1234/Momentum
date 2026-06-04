'''
    - ⬜ `main.py` — daemon entry point
    - ⬜ Send session data to cloud API via HTTPS + Bearer token
'''

from tracker.window_watcher import get_active_window
from tracker.idle_detector import get_idle_time
from tracker.session_manager import open_session, close_session
import time

IDLE_THRESHOLD = 120
current_session = None
is_idle = False

while True:
    idle_time = get_idle_time()
    app_name, window_title = get_active_window()
    
    if idle_time > IDLE_THRESHOLD:
        if current_session:  # if there's an open session
            close_session(current_session)
            print(f"Session closed: {current_session.app_name} - {current_session.duration:.0f}s")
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
            current_session = open_session(app_name, window_title)
            print(f"Session opened: {app_name} - {window_title}")
        
    
    time.sleep(5)