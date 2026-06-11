from AppKit import NSWorkspace
from Quartz import CGWindowListCopyWindowInfo, kCGWindowListOptionOnScreenOnly, kCGNullWindowID

def get_active_window():
    workspace = NSWorkspace.sharedWorkspace()
    active_app = workspace.activeApplication()
    app_name = active_app['NSApplicationName']
    pid = active_app.get('NSApplicationProcessIdentifier', -1)

    windows = CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly, kCGNullWindowID)

    # Match by PID and require a normal window (layer 0) with a non-empty title.
    # CGWindowList returns windows front-to-back, so the first match is the focused one.
    for window in windows:
        if (window.get('kCGWindowOwnerPID') == pid
                and window.get('kCGWindowLayer') == 0
                and window.get('kCGWindowName', '')):
            return app_name, window['kCGWindowName']

    return app_name, ''

    