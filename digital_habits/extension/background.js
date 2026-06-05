const API_URL = 'https://api.yourapp.com/sessions/batch';
const FLUSH_ALARM = 'momentum-flush';
const FLUSH_INTERVAL_MINUTES = 60; // flush once per hour
const MAX_BATCH_SIZE = 500;        // safety cap so storage doesn't balloon

const tabContextMap = {};

chrome.runtime.onInstalled.addListener(() => {
    // Create a repeating alarm to flush buffered data to the API
    chrome.alarms.create(FLUSH_ALARM, { periodInMinutes: FLUSH_INTERVAL_MINUTES });
    console.log('[Momentum] Installed. Flush alarm set for every', FLUSH_INTERVAL_MINUTES, 'min.');
});

chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === FLUSH_ALARM) flushToAPI();
});


// User switches to a different tab
chrome.tabs.onActivated.addListener(() => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]) captureTab(tabs[0]);
    });
});

// URL changes within the same tab (SPA navigation, redirects, etc.)
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status !== 'complete' || !tab.active) return;
    captureTab(tab);
});

function captureTab(tab) {
    const { url, title } = tab;
    if (!url || url.startsWith('chrome://') || url.startsWith('chrome-extension://')) return;

    const entry = {
        url,
        title,
        timestamp: new Date().toISOString(),
        pageContext: tabContextMap[tab.id] || null, // optional context from content scripts
    };

    chrome.storage.local.get({ browsingData: [] }, (result) => {
        const browsingData = result.browsingData;

        // Cap buffer size to avoid unbounded storage growth
        if (browsingData.length >= MAX_BATCH_SIZE) {
            console.warn('[Momentum] Buffer full — triggering early flush.');
            flushToAPI();
            return;
        }

        browsingData.push(entry);
        chrome.storage.local.set({ browsingData });
    });
}

async function flushToAPI() {
    const { browsingData } = await chrome.storage.local.get({ browsingData: [] });

    if (browsingData.length === 0) {
        console.log('[Momentum] Nothing to flush.');
        return;
    }

    const token = await getToken();
    if (!token) {
        console.warn('[Momentum] No bearer token — skipping flush. Call setToken() to configure.');
        return;
    }

    try {
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`,
            },
            body: JSON.stringify({ events: browsingData }),
        });

        if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);

        // Clear only after confirmed success
        await chrome.storage.local.set({ browsingData: [] });
        console.log(`[Momentum] Flushed ${browsingData.length} events.`);

    } catch (err) {
        // Leave data in storage — it will retry on the next alarm
        console.error('[Momentum] Flush failed, will retry next cycle:', err.message);
    }
}

function getToken() {
    return new Promise((resolve) => {
        chrome.storage.sync.get('bearerToken', ({ bearerToken }) => {
            resolve(bearerToken || null);
        });
    });
}

// Call this from a settings page or one-time setup script
function setToken(token) {
    return chrome.storage.sync.set({ bearerToken: token });
}