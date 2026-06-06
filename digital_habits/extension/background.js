const API_URL                    = 'http://127.0.0.1:8000';
const FLUSH_ALARM                = 'momentum-flush';
const GOAL_CHECK_ALARM           = 'momentum-goal-check';
const PEAK_HOUR_ALARM            = 'momentum-peak-hour';
const FLUSH_INTERVAL_MINUTES     = 60;
const GOAL_CHECK_INTERVAL_MINUTES = 5;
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
  try {
    const res = await fetch(`${API_URL}/peak-hours/prompt`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!res.ok) return;
    const data = await res.json();

    if (data.should_prompt) {
      chrome.notifications.create('peak-hour-prompt', {
        type: 'basic',
        iconUrl: 'icons/icon48.png',
        title: '⚡ Momentum — How focused are you?',
        message: data.question,
        buttons: data.options.map(o => ({ title: o.label })),
        requireInteraction: true,
      });
      chrome.storage.session.set({ pendingPeakHour: data.hour });
    }
  } catch (err) {
    console.warn('[Momentum] Peak hour prompt check failed:', err.message);
  }
}

// Handle notification button clicks — submit the rating
chrome.notifications.onButtonClicked.addListener(async (notifId, btnIndex) => {
  if (notifId !== 'peak-hour-prompt') return;
  chrome.notifications.clear(notifId);

  const { pendingPeakHour } = await chrome.storage.session.get('pendingPeakHour');
  if (pendingPeakHour == null) return;

  const token = await getToken();
  if (!token) return;

  await fetch(`${API_URL}/peak-hours`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ hour: pendingPeakHour, rating: btnIndex }),
  });

  chrome.storage.session.remove('pendingPeakHour');
  console.log(`[Momentum] Rated hour ${pendingPeakHour}: ${btnIndex}`);
});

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

  try {
    const response = await fetch(`${API_URL}/sessions/batch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify({ events: browsingData }),
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);

    await chrome.storage.local.set({ browsingData: [] });
    console.log(`[Momentum] Flushed ${browsingData.length} events.`);
  } catch (err) {
    console.error('[Momentum] Flush failed, will retry next cycle:', err.message);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(FLUSH_ALARM,      { periodInMinutes: FLUSH_INTERVAL_MINUTES });
  chrome.alarms.create(GOAL_CHECK_ALARM, { periodInMinutes: GOAL_CHECK_INTERVAL_MINUTES });
  chrome.alarms.create(PEAK_HOUR_ALARM,  { periodInMinutes: 60 });
  chrome.alarms.create(HEARTBEAT_ALARM,  { periodInMinutes: HEARTBEAT_INTERVAL });

  console.log('[Momentum] Installed. Alarms set.');

  // Run immediately on install so we don't wait for the first alarm tick
  refreshGoalStatus();
  checkPeakHourPrompt();
});

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === FLUSH_ALARM)      flushToAPI();
  if (alarm.name === GOAL_CHECK_ALARM) refreshGoalStatus();
  if (alarm.name === PEAK_HOUR_ALARM)  checkPeakHourPrompt();
  if (alarm.name === HEARTBEAT_ALARM)  handleHeartbeat(); 
});