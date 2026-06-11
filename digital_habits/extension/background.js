const API_URL                    = 'http://127.0.0.1:8000';
const FLUSH_ALARM                = 'momentum-flush';
const GOAL_CHECK_ALARM           = 'momentum-goal-check';
const PEAK_HOUR_ALARM            = 'momentum-peak-hour';
const FLUSH_INTERVAL_MINUTES     = 1;  // TODO: set to 60 before shipping
const GOAL_CHECK_INTERVAL_MINUTES = 1;  // TODO: set to 5 before shipping
const MAX_BATCH_SIZE             = 500;
const tabContextMap              = {};
const HEARTBEAT_ALARM = 'momentum-heartbeat';
const HEARTBEAT_INTERVAL = 1; // every 1 minute

const SENSITIVE_DOMAINS = new Set([
  'chase.com', 'bankofamerica.com', 'wellsfargo.com', 'citibank.com',
  'usbank.com', 'capitalone.com', 'discover.com', 'ally.com',
  'schwab.com', 'fidelity.com', 'vanguard.com', 'tdameritrade.com',
  'paypal.com', 'venmo.com', 'zelle.com', 'cashapp.com', 'wise.com',
  'coinbase.com', 'binance.com', 'kraken.com',
  'mychart.com', 'epic.com', 'healthgrades.com',
  'irs.gov', 'ssa.gov', 'turbotax.com', 'hrblock.com',
  'mail.google.com', 'outlook.live.com', 'protonmail.com',
  '1password.com', 'lastpass.com', 'bitwarden.com', 'dashlane.com',
]);

function getToken() {
  return new Promise(resolve => {
    chrome.storage.local.get('momentum_token', ({ momentum_token }) => {
      resolve(momentum_token || null);
    });
  });
}

function setToken(token) {
  chrome.storage.local.set({ momentum_token: token });
}

function extractDomain(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

function isSensitive(url) {
  const domain = extractDomain(url);
  if (!domain) return true;
  for (const blocked of SENSITIVE_DOMAINS) {
    if (domain === blocked || domain.endsWith('.' + blocked)) return true;
  }
  return false;
}

let blockedDomains = new Set();

async function refreshGoalStatus() {
  const token = await getToken();
  if (!token) return;
  try {
    const res = await fetch(`${API_URL}/goal-status`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!res.ok) return;
    const data = await res.json();
    blockedDomains = new Set(data.breached_domains.map(d => d.domain));
    if (blockedDomains.size > 0) {
      console.log('[Momentum] Blocked domains:', [...blockedDomains]);
    }
  } catch (err) {
    console.warn('[Momentum] Goal status check failed:', err.message);
  }
}

function isDomainBlocked(url) {
  const domain = extractDomain(url);
  if (!domain) return false;
  for (const blocked of blockedDomains) {
    if (domain === blocked || domain.endsWith('.' + blocked)) return true;
  }
  return false;
}

// Intercept navigations to blocked domains and redirect to blocked.html
chrome.webNavigation.onBeforeNavigate.addListener(async (details) => {
  if (details.frameId !== 0) return; // main frame only

  // Check for active 5-min override
  const key = `override_${extractDomain(details.url)}`;
  const session = await chrome.storage.session.get(key);
  if (session[key] && Date.now() < session[key]) return; // still within override window

  if (isDomainBlocked(details.url)) {
    const domain = extractDomain(details.url);
    chrome.tabs.update(details.tabId, {
      url: chrome.runtime.getURL(`blocked.html?domain=${encodeURIComponent(domain)}`)
    });
  }
});

async function checkPeakHourPrompt() {
  const token = await getToken();
  if (!token) return;

  const currentHour = new Date().getHours();

  // Only prompt during waking hours (7am–11pm)
  if (currentHour < 7 || currentHour >= 23) return;

  // Don't show the overlay more than once per hour, even if the user hasn't rated yet
  const { lastPromptedHour } = await chrome.storage.session.get('lastPromptedHour');
  if (lastPromptedHour === currentHour) return;

  try {
    const res = await fetch(`${API_URL}/peak-hours/prompt`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!res.ok) return;
    const data = await res.json();
    if (!data.should_prompt) return;

    // Mark this hour as prompted before showing — prevents re-trigger if overlay fails
    await chrome.storage.session.set({ lastPromptedHour: currentHour });
    chrome.storage.local.set({ pendingPeakHour: data.hour });
    showRatingOverlay();
  } catch (err) {
    console.warn('[Momentum] Peak hour prompt check failed:', err.message);
  }
}

async function showRatingOverlay() {
  const windows = await chrome.windows.getAll({ populate: true, windowTypes: ['normal'] });

  let target = null;
  for (const win of windows) {
    if (!win.focused) continue;
    target = win.tabs?.find(t => t.active && t.url && !t.url.startsWith('chrome://') && !t.url.startsWith('chrome-extension://')) ?? null;
    if (target) break;
  }
  if (!target) {
    for (const win of windows) {
      target = win.tabs?.find(t => t.active && t.url && !t.url.startsWith('chrome://') && !t.url.startsWith('chrome-extension://')) ?? null;
      if (target) break;
    }
  }
  if (!target) return;

  const ratingUrl = chrome.runtime.getURL('rating.html');
  chrome.tabs.sendMessage(target.id, { action: 'show-rating', ratingUrl })
    .catch(() => {
      // Pass the URL in as a global first — rating-inject.js can't call
      // chrome.runtime.getURL() itself because the page context may be stale
      // (e.g. extension reloaded while tab was open).
      chrome.scripting.executeScript({
        target: { tabId: target.id },
        func: (url) => { window.__momentumRatingUrl = url; },
        args: [ratingUrl],
      }).then(() => {
        chrome.scripting.executeScript({
          target: { tabId: target.id },
          files: ['rating-inject.js'],
        });
      }).catch(() => {});
    });
}


chrome.tabs.onActivated.addListener(() => {
  chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
    if (tabs[0]) captureTab(tabs[0]);
  });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete' || !tab.active) return;
  captureTab(tab);
});

function captureTab(tab) {
  const { url, title } = tab;
  if (!url || url.startsWith('chrome://') || url.startsWith('chrome-extension://')) return;

  // Skip sensitive domains — nothing stored, nothing sent
  if (isSensitive(url)) {
    console.log('[Momentum] Skipping sensitive URL:', extractDomain(url));
    return;
  }

  const entry = {
    url,
    title,
    timestamp: new Date().toLocaleString('sv-SE', { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }).replace(' ', 'T'),
    pageContext: tabContextMap[tab.id] || null,
  };

  chrome.storage.local.get({ browsingData: [] }, result => {
    const browsingData = result.browsingData;
    if (browsingData.length >= MAX_BATCH_SIZE) {
      console.warn('[Momentum] Buffer full — triggering early flush.');
      flushToAPI();
      return;
    }
    browsingData.push(entry);
    chrome.storage.local.set({ browsingData });
  });
}

async function handleHeartbeat() {
  chrome.idle.queryState(60, (state) => {
    if (state !== 'active') return;
    chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
      if (tabs[0]) captureTab(tabs[0]);
    });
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

  // Compute duration_seconds for each event.
  // Duration = time until next event's timestamp. Last event uses now, capped at 5 min.
  const now = Date.now();
  const events = browsingData.map((event, i) => {
    const start = new Date(event.timestamp).getTime();
    const end = i + 1 < browsingData.length
      ? new Date(browsingData[i + 1].timestamp).getTime()
      : Math.min(now, start + 5 * 60 * 1000); // last event: cap at 5 min
    const duration_seconds = Math.min(Math.max(0, (end - start) / 1000), 1800);
    return { ...event, duration_seconds };
  });

  try {
    const response = await fetch(`${API_URL}/sessions/batch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify({ events }),
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);

    await chrome.storage.local.set({ browsingData: [] });
    console.log(`[Momentum] Flushed ${events.length} events.`);
  } catch (err) {
    console.error('[Momentum] Flush failed, will retry next cycle:', err.message);
  }
}

function setupAlarms() {
  chrome.alarms.create(FLUSH_ALARM,      { periodInMinutes: FLUSH_INTERVAL_MINUTES });
  chrome.alarms.create(GOAL_CHECK_ALARM, { periodInMinutes: GOAL_CHECK_INTERVAL_MINUTES });
  chrome.alarms.create(PEAK_HOUR_ALARM,  { periodInMinutes: 60 });
  chrome.alarms.create(HEARTBEAT_ALARM,  { periodInMinutes: HEARTBEAT_INTERVAL });
}

chrome.runtime.onInstalled.addListener(() => {
  setupAlarms();

  // Dev token — replace before shipping
  chrome.storage.local.set({ momentum_token: 'dev-token-123' });

  console.log('[Momentum] Installed. Alarms set.');

  refreshGoalStatus();
  checkPeakHourPrompt();
});

// Alarms don't persist across browser restarts — recreate them on startup
chrome.runtime.onStartup.addListener(() => {
  setupAlarms();
  refreshGoalStatus();
});

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === FLUSH_ALARM)      flushToAPI();
  if (alarm.name === GOAL_CHECK_ALARM) refreshGoalStatus();
  if (alarm.name === PEAK_HOUR_ALARM)  checkPeakHourPrompt();
  if (alarm.name === HEARTBEAT_ALARM)  handleHeartbeat();
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.action === 'test-show-rating') showRatingOverlay();
  if (msg.action === 'test-flush')       flushToAPI();
});