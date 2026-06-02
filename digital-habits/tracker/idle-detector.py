from Quartz import CGEventSourceSecondsSinceLastEventType, kCGEventSourceStateHIDSystemState, kCGAnyInputEventType
import time

'''
CGEventSourceSecondsSinceLastEventType: Returns the time in seconds since the last event of a particular type was received by the system.
kCGEventSourceStateHIDSystemState: Indicates that the event source is the system's
'''


def get_idle_time():
    idle_time = CGEventSourceSecondsSinceLastEventType(kCGEventSourceStateHIDSystemState, kCGAnyInputEventType)
    return idle_time

is_idle = False

def main():
    global is_idle
    while True:
        idle_time = get_idle_time()
        print(f"Idle time: {idle_time:.2f} seconds")

        if idle_time > 120:  # If idle for more than 60 seconds
            print("User is idle for more than 120 seconds.")
            is_idle = True
        else:
            if is_idle:
                print("User is active again.")
                is_idle = False
        
        time.sleep(5)  # Check every 5 seconds
if __name__ == "__main__":
    main()
