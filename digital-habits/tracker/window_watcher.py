from AppKit import NSWorkspace # talks to macOS
from Quartz import CGWindowListCopyWindowInfo, kCGWindowListOptionOnScreenOnly, kCGNullWindowID
import time # for sleeping

app = NSWorkspace.sharedWorkspace().activeApplication()
windows = CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly, kCGNullWindowID)

while True:
    app = NSWorkspace.sharedWorkspace().activeApplication() # update the active application
    windows = CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly, kCGNullWindowID) # update the list of windows
    print(f"Current active application: {app['NSApplicationName']}") # print the name of the active application
    # print(f"Windows on screen: {len(windows)}") # print the number of windows on screen
    
    for window in windows:
        # print(window.get('kCGWindowOwnerName', 'Unknown')) # print the owner of the window
        if app['NSApplicationName'] in window.get('kCGWindowOwnerName', ''):
            print(f"Owner: {window.get('kCGWindowOwnerName')} | Title: {window.get('kCGWindowName')}")
            break

    time.sleep(5) # wait for 5 seconds before checking again