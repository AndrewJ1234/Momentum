from AppKit import NSWorkspace
from Quartz import CGWindowListCopyWindowInfo, kCGWindowListOptionOnScreenOnly, kCGNullWindowID

# macOS system processes that surface as the "active app" during lock screen,
# screensaver, or other non-user states — exclude them from tracking.
_SYSTEM_APPS = {"loginwindow", "ScreenSaverEngine", "Dock", "SystemUIServer"}

def get_active_window():
    workspace = NSWorkspace.sharedWorkspace()
    active_app = workspace.activeApplication()
    app_name = active_app['NSApplicationName']

    if app_name in _SYSTEM_APPS:
        return None, None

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

    