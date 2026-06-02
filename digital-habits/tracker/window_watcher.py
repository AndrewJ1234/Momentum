from AppKit import NSWorkspace # talks to macOS
import time # for sleeping

app = NSWorkspace.sharedWorkspace().activeApplication()

while True:
    app = NSWorkspace.sharedWorkspace().activeApplication() # update the active application
    print(f"Current active application: {app['NSApplicationName']}") # print the name of the active application
    time.sleep(5) # wait for 5 seconds before checking again
    