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

// Active session: tracks the currently-open tab with wall-clock timing.
// Heartbeat updates lastSeenMs; flush snapshots the accrued duration.
// Persisted to storage so it survives service-worker restarts.
let currentSession = null; // { url, title, pageContext, startMs, lastSeenMs }
let peakHourPromptLock = false; // prevents concurrent checkPeakHourPrompt races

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
  // Prevent two concurrent calls (e.g. alarm + idle.onStateChanged firing together)
  // from both passing the lastPromptedHour guard before either sets it.
  if (peakHourPromptLock) return;
  peakHourPromptLock = true;
  try {
    await _checkPeakHourPrompt();
  } finally {
    peakHourPromptLock = false;
  }
}

async function _checkPeakHourPrompt() {
  const token = await getToken();
  if (!token) return;

  const currentHour = new Date().getHours();

  // Only prompt during waking hours (7am–11pm)
  if (currentHour < 7 || currentHour >= 23) return;

  // Only prompt when the user is actually at the machine. Without this, a brief
  // overnight wake (Power Nap, a missed alarm firing at 7am) would prompt for a
  // dead hour the user never saw. Gating on 'active' means the prompt lands when
  // they're really here — e.g. opening the laptop at 11am triggers an 11am prompt.
  const idleState = await new Promise(r => chrome.idle.queryState(60, r));
  if (idleState !== 'active') return;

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

  // Only inject into the currently focused window — never fall back to a
  // background window, which causes the overlay to appear in every open window
  // as focus shifts between them.
  let target = null;
  for (const win of windows) {
    if (!win.focused) continue;
    target = win.tabs?.find(t => t.active && t.url && !t.url.startsWith('chrome://') && !t.url.startsWith('chrome-extension://')) ?? null;
    if (target) break;
  }
  if (!target) return; // no focused window — skip; idle listener will retry when user returns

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

// Push a completed session into the browsingData queue.
async function pushCompletedSession(session) {
  const duration_seconds = (session.lastSeenMs - session.startMs) / 1000;
  if (duration_seconds < 2) return;
  const entry = {
    url:          session.url,
    title:        session.title,
    pageContext:  session.pageContext,
    timestamp:    new Date(session.startMs)
                    .toLocaleString('sv-SE', { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
                    .replace(' ', 'T'),
    duration_seconds: Math.min(duration_seconds, 7200), // cap at 2 hours
  };
  const { browsingData } = await chrome.storage.local.get({ browsingData: [] });
  browsingData.push(entry);
  await chrome.storage.local.set({ browsingData });
}

async function isIncognitoBlocked(tab) {
  if (!tab.incognito) return false;
  const { trackIncognito } = await chrome.storage.local.get({ trackIncognito: false });
  return !trackIncognito;
}

async function captureTab(tab) {
  const { url, title } = tab;
  if (!url || url.startsWith('chrome://') || url.startsWith('chrome-extension://')) return;

  // Respect incognito tracking preference
  if (await isIncognitoBlocked(tab)) {
    if (currentSession) {
      await pushCompletedSession(currentSession);
      currentSession = null;
      await chrome.storage.local.remove('activeSession');
    }
    return;
  }

  // Skip sensitive domains — nothing stored, nothing sent
  if (isSensitive(url)) {
    console.log('[Momentum] Skipping sensitive URL:', extractDomain(url));
    return;
  }

  const now = Date.now();

  if (currentSession) {
    if (currentSession.url !== url) {
      // Navigated away — finalize the old session
      await pushCompletedSession(currentSession);
      currentSession = null;
    } else {
      // Still on the same page — just extend the session
      currentSession.lastSeenMs = now;
      await chrome.storage.local.set({ activeSession: currentSession });
      return;
    }
  }

  currentSession = {
    url,
    title,
    pageContext:  tabContextMap[tab.id] || null,
    startMs:      now,
    lastSeenMs:   now,
  };
  await chrome.storage.local.set({ activeSession: currentSession });
}

async function handleHeartbeat() {
  // Restore session after a service-worker restart (in-memory currentSession is null).
  if (!currentSession) {
    const { activeSession } = await chrome.storage.local.get('activeSession');
    if (activeSession) currentSession = activeSession;
  }

  // Use a 1-hour threshold so passive content (Netflix, YouTube) is counted normally.
  // The session only closes if the computer has genuinely been away for 1+ hour
  // (screen lock, sleep, truly walked away).
  const idleState = await new Promise(r => chrome.idle.queryState(3600, r));
  if (idleState !== 'active') {
    if (currentSession) {
      await pushCompletedSession(currentSession);
      currentSession = null;
      await chrome.storage.local.remove('activeSession');
    }
    return;
  }

  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab  = tabs[0];
  if (!tab?.url) return;

  const now = Date.now();

  if (currentSession && currentSession.url === tab.url) {
    // Respect incognito preference even mid-session
    if (await isIncognitoBlocked(tab)) {
      await pushCompletedSession(currentSession);
      currentSession = null;
      await chrome.storage.local.remove('activeSession');
      return;
    }
    // Still on the same tab — extend the session clock
    currentSession.lastSeenMs = now;
    await chrome.storage.local.set({ activeSession: currentSession });
  } else {
    // Tab has changed since the last heartbeat
    await captureTab(tab);
  }
}

async function flushToAPI() {
  // Restore session after a service-worker restart so we don't miss the running session.
  if (!currentSession) {
    const { activeSession } = await chrome.storage.local.get('activeSession');
    if (activeSession) currentSession = activeSession;
  }

  const { browsingData } = await chrome.storage.local.get({ browsingData: [] });

  // Snapshot the running session's accrued time into this flush batch.
  // Reset its startMs so the next flush won't double-count the same interval.
  const events = [...browsingData];
  if (currentSession) {
    const duration_seconds = (currentSession.lastSeenMs - currentSession.startMs) / 1000;
    if (duration_seconds >= 2) {
      events.push({
        url:          currentSession.url,
        title:        currentSession.title,
        pageContext:  currentSession.pageContext,
        timestamp:    new Date(currentSession.startMs)
                        .toLocaleString('sv-SE', { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
                        .replace(' ', 'T'),
        duration_seconds: Math.min(duration_seconds, 7200),
      });
      currentSession.startMs = currentSession.lastSeenMs;
      await chrome.storage.local.set({ activeSession: currentSession });
    }
  }

  if (events.length === 0) {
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
  // Build an explicit target time: next clock hour + 5-55 random minutes.
  // Using date math avoids the previous bug where minutesUntilNextHour + randomOffset
  // could exceed 60 and push the alarm into the hour after next, skipping a check.
  const target = new Date(now);
  target.setHours(target.getHours() + 1, 5 + Math.floor(Math.random() * 51), 0, 0);
  const delayInMinutes = Math.ceil((target - now) / 60000);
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

async function restoreActiveSession() {
  const { activeSession } = await chrome.storage.local.get('activeSession');
  if (activeSession) {
    currentSession = activeSession;
    console.log('[Momentum] Restored active session:', currentSession.url);
  }
}

// Alarms don't persist across browser restarts — recreate them on startup
chrome.runtime.onStartup.addListener(() => {
  setupAlarms();
  refreshGoalStatus();
  restoreReminderEnforcement();
  restorePageTracking();
  restoreActiveSession();
});

// When the user returns to an active state (opens the laptop, comes back from
// idle/lock), check right away so the peak-hour prompt reflects the hour they're
// actually present for, instead of waiting on the hourly alarm or firing for a
// stale overnight hour.
chrome.idle.setDetectionInterval(60);
chrome.idle.onStateChanged.addListener(state => {
  if (state === 'active') checkPeakHourPrompt();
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
  // Snoozed reminder — re-fire after 30-minute delay and resume appropriate tracking
  if (alarm.name.startsWith('snooze_')) {
    const data = await chrome.storage.local.get(alarm.name);
    const item = data[alarm.name];
    if (item) {
      // If a page-tracking session was in progress, resume it (preserves accumulated time)
      const sessionKey  = `page_session_${item.log_id}`;
      const sessionData = await chrome.storage.local.get(sessionKey);
      const session     = sessionData[sessionKey];

      if (session) {
        // Resume tick alarm and show notification with current progress
        chrome.alarms.create(`page_track_${item.log_id}`, { periodInMinutes: 1 });
        session.last_on_site = Date.now(); // optimistic reset
        await chrome.storage.local.set({ [sessionKey]: session });

        const minutesDone = Math.round(session.accumulated_ms / 60_000);
        const minutesLeft = Math.ceil((session.threshold_ms - session.accumulated_ms) / 60_000);
        const display = {
          ...item,
          _enforced:      true,
          _track_domain:  session.domain,
          _threshold_min: session.threshold_min,
          _minutes_done:  minutesDone,
          _minutes_left:  minutesLeft,
        };
        showReminderNotification(display);
        showReminderOverlay(display);
      } else {
        // No active tracking session — use standard enforcement
        const display = withTrackingMeta(item);
        showReminderNotification(display);
        showReminderOverlay(display);
        startReminderEnforcement(item);
      }
      chrome.storage.local.remove(alarm.name);
    }
  }
  // Enforcement alarm — re-show notification + overlay every N minutes until done
  if (alarm.name.startsWith('enforce_reminder_')) {
    const logId = alarm.name.slice('enforce_reminder_'.length);
    const data  = await chrome.storage.local.get(`active_reminder_${logId}`);
    const item  = data[`active_reminder_${logId}`];
    if (item) {
      const display = withTrackingMeta({ ...item, _enforced: true });
      showReminderNotification(display);
      showReminderOverlay(display);
    }
  }
  // Page time-tracking tick — accumulate active time and auto-complete on threshold
  if (alarm.name.startsWith('page_track_')) {
    const logId = alarm.name.slice('page_track_'.length);
    tickPageTracking(logId);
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
const REMINDER_ENFORCE_INTERVAL = 5;    // periodic re-notify interval (minutes)
const PAGE_IDLE_TIMEOUT_MS      = 5 * 60 * 1000;  // 5 min off-site → re-notify
const PAGE_REFIRE_COOLDOWN_MS   = 10 * 60 * 1000; // min gap between re-notifications

// Map notificationId → pending log data so button clicks can act on it
const pendingNotifications = {};

// ── Page-tracking config ──────────────────────────────────────────────────────
//
// Returns { domain, thresholdMin } if this reminder should track time on a
// specific website, or null if it uses the simple enforcement loop instead.

function getTrackingConfig(item) {
  // LeetCode: always track leetcode.com for 20 active minutes
  if (item.type === 'leetcode' && item.problem_url) {
    return { domain: 'leetcode.com', thresholdMin: 20 };
  }
  // General reminders with an explicit time goal in their config
  const minTime = item.min_time_minutes;
  if (minTime > 0 && item.url) {
    const domain = extractDomain(item.url);
    if (domain) return { domain, thresholdMin: minTime };
  }
  return null;
}

// Enrich an item with its tracking metadata so the overlay can render the
// progress bar from the very first notification (at 0% before work begins).
function withTrackingMeta(item) {
  const config = getTrackingConfig(item);
  if (!config) return item;
  return {
    ...item,
    _threshold_min: config.thresholdMin,
    _track_domain:  config.domain,
  };
}

// ── Polling ───────────────────────────────────────────────────────────────────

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
      const display = withTrackingMeta(item); // adds _threshold_min, _track_domain
      showReminderNotification(display);
      showReminderOverlay(display);
      startReminderEnforcement(item); // enforcement uses original item (no meta)
    }
  } catch (err) {
    console.warn('[Momentum] Reminder check failed:', err.message);
  }
}

// ── Overlay (peak-hours style) ────────────────────────────────────────────────

async function showReminderOverlay(item) {
  const windows = await chrome.windows.getAll({ populate: true, windowTypes: ['normal'] });

  // Only inject into the currently focused window — no fallback to background windows.
  let target = null;
  for (const win of windows) {
    if (!win.focused) continue;
    target = win.tabs?.find(t => t.active && t.url && !t.url.startsWith('chrome://') && !t.url.startsWith('chrome-extension://')) ?? null;
    if (target) break;
  }
  if (!target) return; // no focused window — skip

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

// ── Enforcement loop (for reminders without a URL target) ─────────────────────

function startReminderEnforcement(item) {
  chrome.storage.local.set({ [`active_reminder_${item.log_id}`]: item });
  const alarmName = `enforce_reminder_${item.log_id}`;
  chrome.alarms.get(alarmName, existing => {
    if (!existing) chrome.alarms.create(alarmName, { periodInMinutes: REMINDER_ENFORCE_INTERVAL });
  });
}

async function restoreReminderEnforcement() {
  const all = await chrome.storage.local.get(null);
  for (const [key, item] of Object.entries(all)) {
    if (!key.startsWith('active_reminder_')) continue;
    const alarmName = `enforce_reminder_${item.log_id}`;
    chrome.alarms.get(alarmName, existing => {
      if (!existing) chrome.alarms.create(alarmName, { periodInMinutes: REMINDER_ENFORCE_INTERVAL });
    });
  }
}

// ── Completion ────────────────────────────────────────────────────────────────

async function completeReminder(logId) {
  await chrome.storage.local.remove([
    `active_reminder_${logId}`,
    `page_session_${logId}`,
  ]);
  chrome.alarms.clear(`enforce_reminder_${logId}`);
  chrome.alarms.clear(`page_track_${logId}`);

  chrome.notifications.clear(`reminder_${logId}`);
  delete pendingNotifications[`reminder_${logId}`];

  const token = await getToken();
  if (!token) return;
  fetch(`${API_URL}/reminders/log/${logId}/completed`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}` },
  }).catch(() => {});
}

// ── Snooze helpers ────────────────────────────────────────────────────────────

function snoozeReminder(logId, item) {
  // Pause both enforcement and page-tracking alarms; they resume after 30 min
  chrome.alarms.clear(`enforce_reminder_${logId}`);
  chrome.alarms.clear(`page_track_${logId}`);

  const notifId   = `reminder_${logId}`;
  const snoozeKey = `snooze_${notifId}`;
  chrome.storage.local.set({ [snoozeKey]: item });
  chrome.alarms.create(snoozeKey, { delayInMinutes: 30 });
  chrome.notifications.clear(notifId);
  delete pendingNotifications[notifId];
}

// ── Notification creation ─────────────────────────────────────────────────────

function showReminderNotification(item) {
  const notifId    = `reminder_${item.log_id}`;
  const pageTracked = item._minutes_done !== undefined;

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

  let title, message;

  if (pageTracked) {
    const domain = item._track_domain ?? 'the site';
    title   = `⏱ ${item.name}`;
    message = `${item._minutes_done} min done on ${domain} • ${item._minutes_left} more to go`;
  } else if (item.type === 'leetcode') {
    title   = `🧠 ${item.name}`;
    message = item.problem_title || 'A new problem is ready for you';
  } else {
    title   = item._enforced ? `⏰ Still pending — ${item.name}` : `⏰ ${item.name}`;
    message = item.message || item.name;
  }

  chrome.notifications.create(notifId, {
    type:     'basic',
    iconUrl:  'icons/icon48.png',
    title,
    message,
    buttons,
    requireInteraction: true,
  });
}

// ── Button and body-click handlers ────────────────────────────────────────────

chrome.notifications.onButtonClicked.addListener((notifId, buttonIndex) => {
  const stored = pendingNotifications[notifId];
  if (!stored) return;

  const { snoozeIndex, doneIndex, ...item } = stored;

  if (buttonIndex === doneIndex) {
    completeReminder(item.log_id);
    return;
  }

  if (buttonIndex === snoozeIndex) {
    snoozeReminder(item.log_id, item);
    return;
  }

  // Open URL — keep enforcement/tracking running, just dismiss notification
  let urlToOpen = null;
  if (item.type === 'leetcode') {
    if (buttonIndex === 0 && item.problem_url) {
      urlToOpen = item.problem_url;
      markReminderOpened(item.log_id);
      startPageTracking(item);
    } else if (buttonIndex === 1 && item.sheet_url) {
      urlToOpen = item.sheet_url;
    }
  } else {
    if (buttonIndex === 0 && item.url) {
      urlToOpen = item.url;
      markReminderOpened(item.log_id);
      startPageTracking(item); // no-op if no min_time_minutes configured
    }
  }

  if (urlToOpen) chrome.tabs.create({ url: urlToOpen });
  chrome.notifications.clear(notifId);
  delete pendingNotifications[notifId];
});

chrome.notifications.onClicked.addListener((notifId) => {
  const item = pendingNotifications[notifId];
  if (!item) return;
  const url = item.type === 'leetcode' ? item.problem_url : item.url;
  if (url) {
    chrome.tabs.create({ url });
    markReminderOpened(item.log_id);
    startPageTracking(item);
  }
  chrome.notifications.clear(notifId);
  delete pendingNotifications[notifId];
});

// ── Message handler (from reminder overlay iframe) ────────────────────────────

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.action === 'reminder-done') {
    completeReminder(msg.logId);
    return;
  }
  if (msg.action === 'reminder-snooze') {
    snoozeReminder(msg.logId, msg.item);
    return;
  }
  if (msg.action === 'reminder-open') {
    markReminderOpened(msg.logId);
    if (msg.url) chrome.tabs.create({ url: msg.url });
    if (msg.item) startPageTracking(msg.item); // starts tracking if configured
    return;
  }
  if (msg.action === 'reminder-open-sheet') {
    if (msg.url) chrome.tabs.create({ url: msg.url });
    return;
  }
});

// ── API helpers ───────────────────────────────────────────────────────────────

async function markReminderOpened(logId) {
  const token = await getToken();
  if (!token) return;
  fetch(`${API_URL}/reminders/log/${logId}/opened`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}` },
  }).catch(() => {});
}

// ── Page time-tracking engine ─────────────────────────────────────────────────
//
// Works for any URL-based reminder: LeetCode (preset 20 min) or any reminder
// with min_time_minutes set in its config. Accumulates active time on the
// configured domain and auto-completes once the threshold is met.

function isOnDomain(url, domain) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    return host === domain || host.endsWith('.' + domain);
  } catch { return false; }
}

async function startPageTracking(item) {
  const config = getTrackingConfig(item);
  if (!config) return; // reminder has no time-tracking goal

  const sessionKey = `page_session_${item.log_id}`;
  const existing   = await chrome.storage.local.get(sessionKey);
  if (existing[sessionKey]) {
    // Session already running — just ensure the tick alarm is alive
    chrome.alarms.get(`page_track_${item.log_id}`, a => {
      if (!a) chrome.alarms.create(`page_track_${item.log_id}`, { periodInMinutes: 1 });
    });
    return;
  }

  // Switch from periodic enforcement to active time tracking
  chrome.alarms.clear(`enforce_reminder_${item.log_id}`);

  await chrome.storage.local.set({
    [sessionKey]: {
      log_id:        item.log_id,
      item,
      domain:        config.domain,
      threshold_ms:  config.thresholdMin * 60_000,
      threshold_min: config.thresholdMin,
      accumulated_ms: 0,
      last_on_site:  Date.now(), // optimistic — assume they navigate there immediately
      last_refired:  0,
    },
  });
  chrome.alarms.create(`page_track_${item.log_id}`, { periodInMinutes: 1 });
  console.log(`[Momentum] Page tracking started — domain: ${config.domain}, goal: ${config.thresholdMin} min`);
}

async function tickPageTracking(logId) {
  const sessionKey = `page_session_${logId}`;
  const data       = await chrome.storage.local.get(sessionKey);
  const session    = data[sessionKey];
  if (!session) return;

  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab  = tabs[0];
  const onSite = tab?.url ? isOnDomain(tab.url, session.domain) : false;
  const now    = Date.now();

  if (onSite) {
    const idleState = await new Promise(r => chrome.idle.queryState(60, r));
    if (idleState === 'active') {
      session.accumulated_ms += 60_000;
      session.last_on_site    = now;
    }
  }

  // Threshold met — auto-complete
  if (session.accumulated_ms >= session.threshold_ms) {
    await chrome.storage.local.remove(sessionKey);
    chrome.alarms.clear(`page_track_${logId}`);
    completeReminder(logId);
    console.log(`[Momentum] Page tracking complete — ${Math.round(session.threshold_ms / 60_000)} min logged on ${session.domain}`);
    return;
  }

  await chrome.storage.local.set({ [sessionKey]: session });

  // Re-notify if the user has been off the site past the idle timeout
  // and has not been re-notified in the last 10 minutes
  const offSiteMs       = now - session.last_on_site;
  const timeSinceRefire = now - (session.last_refired ?? 0);
  if (!onSite && offSiteMs > PAGE_IDLE_TIMEOUT_MS && timeSinceRefire > PAGE_REFIRE_COOLDOWN_MS) {
    session.last_refired = now;
    await chrome.storage.local.set({ [sessionKey]: session });

    const minutesDone = Math.round(session.accumulated_ms / 60_000);
    const minutesLeft = Math.ceil((session.threshold_ms - session.accumulated_ms) / 60_000);
    const reFireItem  = {
      ...session.item,
      _enforced:      true,
      _track_domain:  session.domain,
      _threshold_min: session.threshold_min,
      _minutes_done:  minutesDone,
      _minutes_left:  minutesLeft,
    };
    showReminderNotification(reFireItem);
    showReminderOverlay(reFireItem);
    console.log(`[Momentum] Off ${session.domain} — re-firing. ${minutesDone} min done, ${minutesLeft} left.`);
  }
}

async function restorePageTracking() {
  const all = await chrome.storage.local.get(null);
  for (const [key, session] of Object.entries(all)) {
    if (!key.startsWith('page_session_')) continue;
    const alarmName = `page_track_${session.log_id}`;
    chrome.alarms.get(alarmName, existing => {
      if (!existing) chrome.alarms.create(alarmName, { periodInMinutes: 1 });
    });
    console.log(`[Momentum] Restored page tracking for ${session.domain} — reminder: ${session.log_id}`);
  }
}
