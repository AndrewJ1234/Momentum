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

// Convert a domain string to a stable positive integer for use as a declarativeNetRequest
// rule ID. IDs must be unique; collision risk across a handful of goals is negligible.
function stableId(domain) {
  let h = 0;
  for (let i = 0; i < domain.length; i++) {
    h = Math.imul(31, h) + domain.charCodeAt(i) | 0;
  }
  return (Math.abs(h) % 900000) + 1; // 1–900000
}

// Sync declarativeNetRequest dynamic rules with the current blockedDomains set.
// Domains with an active 5-min override are excluded so they remain accessible.
// declarativeNetRequest rules survive service-worker restarts, fixing the race
// where Chrome suspends the SW and blockedDomains (in-memory Set) resets to empty.
async function updateBlockingRules() {
  const domains = [...blockedDomains];

  // Check for active overrides in session storage
  const overrideKeys = domains.map(d => `override_${d}`);
  const overrides = overrideKeys.length > 0
    ? await chrome.storage.session.get(overrideKeys)
    : {};
  const now = Date.now();
  const toBlock = domains.filter(d => {
    const exp = overrides[`override_${d}`];
    return !(exp && now < exp); // include domain if no active override
  });

  // Atomically replace all existing dynamic rules
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing.map(r => r.id);
  const addRules = toBlock.map(domain => ({
    id: stableId(domain),
    priority: 1,
    action: {
      type: 'redirect',
      redirect: {
        url: chrome.runtime.getURL(`blocked.html?domain=${encodeURIComponent(domain)}`),
      },
    },
    condition: {
      urlFilter: `||${domain}`,  // matches domain and all subdomains
      resourceTypes: ['main_frame'],
    },
  }));

  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
  console.log('[Momentum] DNR rules updated. Blocking:', toBlock);
}

// After the block list changes, redirect any already-open tabs that are on a blocked
// domain (handles the case where the limit is hit while the user is already on the site).
async function redirectBlockedTabs() {
  if (blockedDomains.size === 0) return;
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });

  const overrideKeys = [...blockedDomains].map(d => `override_${d}`);
  const overrides = await chrome.storage.session.get(overrideKeys);
  const now = Date.now();

  for (const tab of tabs) {
    if (!tab.url || !tab.id) continue;
    if (!isDomainBlocked(tab.url)) continue;
    const domain = extractDomain(tab.url);
    const exp = overrides[`override_${domain}`];
    if (exp && now < exp) continue; // override still active — leave the tab alone
    chrome.tabs.update(tab.id, {
      url: chrome.runtime.getURL(`blocked.html?domain=${encodeURIComponent(domain)}&src=redirect`),
    });
  }
}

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
    // Sync persistent DNR rules and redirect any open tabs immediately
    await updateBlockingRules();
    await redirectBlockedTabs();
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

// Intercept navigations to blocked domains and redirect to blocked.html.
// This acts as a belt-and-suspenders fallback; declarativeNetRequest is the primary blocker.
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

// Schedule the peak-hour alarm to fire at a random minute within the next clock hour.
// Called at startup and after every firing so each hour gets a fresh random offset.
function scheduleNextPeakHourAlarm() {
  const now = new Date();
  const minutesUntilNextHour = 60 - now.getMinutes();
  // Fire somewhere between 5 and 55 minutes into the next clock hour
  const randomOffset = 5 + Math.floor(Math.random() * 50);
  const delayInMinutes = minutesUntilNextHour + randomOffset;
  chrome.alarms.clear(PEAK_HOUR_ALARM, () => {
    chrome.alarms.create(PEAK_HOUR_ALARM, { delayInMinutes });
  });
}

function setupAlarms() {
  chrome.alarms.create(FLUSH_ALARM,      { periodInMinutes: FLUSH_INTERVAL_MINUTES });
  chrome.alarms.create(GOAL_CHECK_ALARM, { periodInMinutes: GOAL_CHECK_INTERVAL_MINUTES });
  chrome.alarms.create(HEARTBEAT_ALARM,  { periodInMinutes: HEARTBEAT_INTERVAL });
  scheduleNextPeakHourAlarm();
  chrome.alarms.create(REMINDER_CHECK_ALARM, { periodInMinutes: 1 });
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
  restoreReminderEnforcement();
  restoreLeetcodeTracking();
});

chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name === FLUSH_ALARM)      flushToAPI();
  if (alarm.name === GOAL_CHECK_ALARM) refreshGoalStatus();
  if (alarm.name === HEARTBEAT_ALARM)  handleHeartbeat();
  if (alarm.name === REMINDER_CHECK_ALARM) checkReminders();
  if (alarm.name === PEAK_HOUR_ALARM) {
    checkPeakHourPrompt();
    scheduleNextPeakHourAlarm();
  }
  // Snoozed reminder — re-fire and restart enforcement after 30-minute delay
  if (alarm.name.startsWith('snooze_')) {
    const data = await chrome.storage.local.get(alarm.name);
    const item = data[alarm.name];
    if (item) {
      showReminderNotification(item);
      showReminderOverlay(item);
      startReminderEnforcement(item);  // restart enforcement after snooze
      chrome.storage.local.remove(alarm.name);
    }
  }
  // Enforcement alarm — re-show notification + overlay every N minutes until done
  if (alarm.name.startsWith('enforce_reminder_')) {
    const logId = alarm.name.slice('enforce_reminder_'.length);
    const data  = await chrome.storage.local.get(`active_reminder_${logId}`);
    const item  = data[`active_reminder_${logId}`];
    if (item) {
      showReminderNotification({ ...item, _enforced: true });
      showReminderOverlay({ ...item, _enforced: true });
    }
  }
  // Leetcode time-tracking tick — accumulate active time and auto-complete on threshold
  if (alarm.name.startsWith('lc_track_')) {
    const logId = alarm.name.slice('lc_track_'.length);
    tickLeetcodeTracking(logId);
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'test-show-rating') showRatingOverlay();
  if (msg.action === 'test-flush')       flushToAPI();
  if (msg.action === 'set-override') {
    // blocked.html requests a 5-min override: set session storage then remove the DNR rule
    const { domain } = msg;
    const key = `override_${domain}`;
    (async () => {
      await chrome.storage.session.set({ [key]: Date.now() + 5 * 60 * 1000 });
      await updateBlockingRules(); // re-evaluates — excluded domain won't get a rule
      sendResponse({ ok: true });
    })();
    return true; // keep channel open for async sendResponse
  }
});

// ── Reminders ────────────────────────────────────────────────────────────────

const REMINDER_CHECK_ALARM      = 'momentum-reminder-check';
const REMINDER_ENFORCE_INTERVAL = 5; // re-notify every N minutes until marked done
// Map notificationId → pending log data so button clicks can act on it
const pendingNotifications = {};

async function checkReminders() {
  const token = await getToken();
  if (!token) return;
  try {
    const res = await fetch(`${API_URL}/reminders/pending`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!res.ok) return;
    const items = await res.json();
    for (const item of items) {
      showReminderNotification(item);
      showReminderOverlay(item);       // peak-hours-style in-tab overlay
      startReminderEnforcement(item);  // keep re-notifying until done
    }
  } catch (err) {
    console.warn('[Momentum] Reminder check failed:', err.message);
  }
}

// ── Overlay (peak-hours style) ───────────────────────────────────────────────

async function showReminderOverlay(item) {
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

  const reminderUrl = chrome.runtime.getURL('reminder.html');
  chrome.scripting.executeScript({
    target: { tabId: target.id },
    func: (url, itemData) => {
      window.__momentumReminderUrl  = url;
      window.__momentumReminderItem = itemData;
    },
    args: [reminderUrl, item],
  }).then(() => {
    chrome.scripting.executeScript({
      target: { tabId: target.id },
      files: ['reminder-inject.js'],
    });
  }).catch(() => {});
}

// ── Enforcement loop ─────────────────────────────────────────────────────────

function startReminderEnforcement(item) {
  const key = `active_reminder_${item.log_id}`;
  chrome.storage.local.set({ [key]: item });
  const alarmName = `enforce_reminder_${item.log_id}`;
  chrome.alarms.get(alarmName, existing => {
    if (!existing) {
      chrome.alarms.create(alarmName, { periodInMinutes: REMINDER_ENFORCE_INTERVAL });
    }
  });
}

async function completeReminder(logId) {
  // Remove persistent tracking, enforcement alarm, and any LC tracking session
  await chrome.storage.local.remove([`active_reminder_${logId}`, `lc_session_${logId}`]);
  chrome.alarms.clear(`enforce_reminder_${logId}`);
  chrome.alarms.clear(`lc_track_${logId}`);

  // Dismiss Chrome notification if still visible
  const notifId = `reminder_${logId}`;
  chrome.notifications.clear(notifId);
  delete pendingNotifications[notifId];

  // Tell API the reminder is completed
  const token = await getToken();
  if (!token) return;
  fetch(`${API_URL}/reminders/log/${logId}/completed`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}` }
  }).catch(() => {});
}

// Re-create enforcement alarms after service-worker restart
async function restoreReminderEnforcement() {
  const all = await chrome.storage.local.get(null);
  for (const [key, item] of Object.entries(all)) {
    if (!key.startsWith('active_reminder_')) continue;
    const alarmName = `enforce_reminder_${item.log_id}`;
    chrome.alarms.get(alarmName, existing => {
      if (!existing) {
        chrome.alarms.create(alarmName, { periodInMinutes: REMINDER_ENFORCE_INTERVAL });
      }
    });
    console.log('[Momentum] Restored enforcement for reminder:', item.log_id);
  }
}

// ── Notification creation ────────────────────────────────────────────────────

function showReminderNotification(item) {
  const notifId  = `reminder_${item.log_id}`;
  const enforced = item._enforced;

  const buttons = [];
  if (item.type === 'leetcode') {
    if (item.problem_url) buttons.push({ title: 'Open Problem' });
    if (item.sheet_url)   buttons.push({ title: 'Open Sheet' });
  } else {
    if (item.url) buttons.push({ title: 'Open Link' });
  }
  const snoozeIndex = buttons.length;
  buttons.push({ title: 'Snooze 30m' });
  const doneIndex = buttons.length;
  buttons.push({ title: '✅ Mark Done' });

  pendingNotifications[notifId] = { ...item, snoozeIndex, doneIndex };

  const lcTracked = item._lc_minutes_done !== undefined;
  const title = item.type === 'leetcode'
    ? (lcTracked ? `🧠 Back to it — ${item.name}` : `🧠 ${item.name}`)
    : enforced ? `⏰ Still pending — ${item.name}` : `⏰ ${item.name}`;
  const message = item.type === 'leetcode'
    ? lcTracked
        ? `${item._lc_minutes_done} min done • ${item._lc_minutes_left} more min needed on LeetCode`
        : (item.problem_title || 'A new problem is ready for you')
    : (item.message || item.name);

  chrome.notifications.create(notifId, {
    type:     'basic',
    iconUrl:  'icons/icon48.png',
    title,
    message,
    buttons,
    requireInteraction: true,
  });
}

// ── Button and click handlers ────────────────────────────────────────────────

chrome.notifications.onButtonClicked.addListener((notifId, buttonIndex) => {
  const stored = pendingNotifications[notifId];
  if (!stored) return;

  const { snoozeIndex, doneIndex, ...item } = stored;

  // Mark Done: stop enforcement loop
  if (buttonIndex === doneIndex) {
    completeReminder(item.log_id);
    return;
  }

  // Snooze: pause enforcement for 30 minutes, then re-fire
  if (buttonIndex === snoozeIndex) {
    chrome.alarms.clear(`enforce_reminder_${item.log_id}`);
    const snoozeKey = `snooze_${notifId}`;
    chrome.storage.local.set({ [snoozeKey]: item });
    chrome.alarms.create(snoozeKey, { delayInMinutes: 30 });
    chrome.notifications.clear(notifId);
    delete pendingNotifications[notifId];
    return;
  }

  // Open URL buttons — open link but keep enforcement running
  let urlToOpen = null;
  if (item.type === 'leetcode') {
    if (buttonIndex === 0 && item.problem_url) {
      urlToOpen = item.problem_url;
      markReminderOpened(item.log_id);
      startLeetcodeTracking(item); // switch to active time tracking
    } else if (buttonIndex === 1 && item.sheet_url) {
      urlToOpen = item.sheet_url;
    }
  } else {
    if (buttonIndex === 0 && item.url) {
      urlToOpen = item.url;
      markReminderOpened(item.log_id);
    }
  }

  if (urlToOpen) chrome.tabs.create({ url: urlToOpen });
  // Dismiss the notification but keep enforcement/LC tracking running
  chrome.notifications.clear(notifId);
  delete pendingNotifications[notifId];
});

chrome.notifications.onClicked.addListener((notifId) => {
  const item = pendingNotifications[notifId];
  if (!item) return;
  // Clicking body opens primary URL and shows overlay for easy Done action
  const url = item.type === 'leetcode' ? item.problem_url : item.url;
  if (url) {
    chrome.tabs.create({ url });
    markReminderOpened(item.log_id);
  }
  chrome.notifications.clear(notifId);
  delete pendingNotifications[notifId];
});

// ── Message handler (from overlay iframe) ───────────────────────────────────

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'reminder-done') {
    completeReminder(msg.logId);
    return;
  }
  if (msg.action === 'reminder-snooze') {
    const { logId, item } = msg;
    chrome.alarms.clear(`enforce_reminder_${logId}`);
    const notifId   = `reminder_${logId}`;
    const snoozeKey = `snooze_${notifId}`;
    chrome.storage.local.set({ [snoozeKey]: item });
    chrome.alarms.create(snoozeKey, { delayInMinutes: 30 });
    chrome.notifications.clear(notifId);
    delete pendingNotifications[notifId];
    return;
  }
  if (msg.action === 'reminder-open') {
    markReminderOpened(msg.logId);
    if (msg.url) chrome.tabs.create({ url: msg.url });
    if (msg.isLeetcode && msg.item) startLeetcodeTracking(msg.item);
    return;
  }
  if (msg.action === 'reminder-open-sheet') {
    if (msg.url) chrome.tabs.create({ url: msg.url });
    return;
  }
});

// ── API helpers ──────────────────────────────────────────────────────────────

async function markReminderOpened(logId) {
  const token = await getToken();
  if (!token) return;
  fetch(`${API_URL}/reminders/log/${logId}/opened`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}` }
  }).catch(() => {});
}

// ── LeetCode time tracking ────────────────────────────────────────────────────

const LC_THRESHOLD_MS    = 20 * 60 * 1000; // 20 active minutes on leetcode.com
const LC_IDLE_TIMEOUT_MS =  5 * 60 * 1000; // 5 min away from site triggers re-notification
const LC_TICK_MS         =      60 * 1000; // 1-minute tick

function isLeetcodeDomain(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    return host === 'leetcode.com' || host.endsWith('.leetcode.com');
  } catch { return false; }
}

async function startLeetcodeTracking(item) {
  const sessionKey = `lc_session_${item.log_id}`;
  const existing   = await chrome.storage.local.get(sessionKey);
  if (existing[sessionKey]) return; // already tracking this reminder

  // Stop the periodic enforcement alarm — LC tracking handles re-notification now
  chrome.alarms.clear(`enforce_reminder_${item.log_id}`);

  await chrome.storage.local.set({
    [sessionKey]: {
      log_id:         item.log_id,
      item,
      accumulated_ms: 0,
      last_on_lc:     Date.now(), // optimistic: assume they go there immediately
      last_refired:   0,          // timestamp of last re-notification so we don't spam
    }
  });
  chrome.alarms.create(`lc_track_${item.log_id}`, { periodInMinutes: 1 });
  console.log('[Momentum] LC tracking started for:', item.log_id);
}

async function tickLeetcodeTracking(logId) {
  const sessionKey = `lc_session_${logId}`;
  const data       = await chrome.storage.local.get(sessionKey);
  const session    = data[sessionKey];
  if (!session) return;

  // Check whether the active tab is on leetcode.com
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab  = tabs[0];
  const onLC = tab?.url ? isLeetcodeDomain(tab.url) : false;
  const now  = Date.now();

  if (onLC) {
    // Only count time when the user is actually active (not idle)
    const idleState = await new Promise(r => chrome.idle.queryState(60, r));
    if (idleState === 'active') {
      session.accumulated_ms += LC_TICK_MS;
      session.last_on_lc      = now;
    }
  }

  // Auto-complete once enough active time is logged
  if (session.accumulated_ms >= LC_THRESHOLD_MS) {
    await chrome.storage.local.remove(sessionKey);
    chrome.alarms.clear(`lc_track_${logId}`);
    completeReminder(logId);
    console.log('[Momentum] LC tracking: threshold met, auto-completing', logId);
    return;
  }

  // Persist updated session
  await chrome.storage.local.set({ [sessionKey]: session });

  // Re-notify if the user has been away from leetcode.com longer than the idle timeout
  // and we haven't already re-notified in the past 10 minutes (avoid notification storms)
  const offSiteMs         = now - session.last_on_lc;
  const timeSinceRefire   = now - (session.last_refired || 0);
  const shouldRefire      = !onLC && offSiteMs > LC_IDLE_TIMEOUT_MS && timeSinceRefire > 10 * 60 * 1000;

  if (shouldRefire) {
    session.last_refired = now;
    await chrome.storage.local.set({ [sessionKey]: session });

    const minutesDone = Math.round(session.accumulated_ms / 60000);
    const minutesLeft = Math.ceil((LC_THRESHOLD_MS - session.accumulated_ms) / 60000);
    const reFireItem  = {
      ...session.item,
      _enforced:        true,
      _lc_minutes_done: minutesDone,
      _lc_minutes_left: minutesLeft,
    };
    showReminderNotification(reFireItem);
    showReminderOverlay(reFireItem);
    console.log('[Momentum] LC: away too long — re-firing. Done:', minutesDone, 'min, left:', minutesLeft, 'min');
  }
}

// Re-create LC tracking alarms after service-worker restart
async function restoreLeetcodeTracking() {
  const all = await chrome.storage.local.get(null);
  for (const [key, session] of Object.entries(all)) {
    if (!key.startsWith('lc_session_')) continue;
    const alarmName = `lc_track_${session.log_id}`;
    chrome.alarms.get(alarmName, existing => {
      if (!existing) chrome.alarms.create(alarmName, { periodInMinutes: 1 });
    });
    console.log('[Momentum] Restored LC tracking for:', session.log_id);
  }
}
