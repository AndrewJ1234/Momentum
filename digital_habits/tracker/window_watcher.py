from AppKit import NSWorkspace # talks to macOS
from Quartz import CGWindowListCopyWindowInfo, kCGWindowListOptionOnScreenOnly, kCGNullWindowID
import time # for sleeping

def get_active_window():
    app = NSWorkspace.sharedWorkspace().activeApplication()
    windows = CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly, kCGNullWindowID)
    app_name = app['NSApplicationName']
    
    for window in windows:
        if app_name in window.get('kCGWindowOwnerName', ''):
            window_title = window.get('kCGWindowName', 'Unknown')
            return app_name, window_title
    
    return app_name, 'Unknown'

    