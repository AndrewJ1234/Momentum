// reminder.js — runs inside the reminder.html iframe overlay

function closeOverlay() {
  if (window.parent !== window) {
    window.parent.postMessage('momentum-reminder-close', '*');
  }
}

function showSuccess() {
  document.getElementById('form').style.display = 'none';
  const s = document.getElementById('success');
  s.style.display = 'flex';
  setTimeout(() => closeOverlay(), 1800);
}

function render(item) {
  const isLeetcode    = item.type === 'leetcode';
  const isTracked     = item._minutes_done !== undefined;
  const thresholdMin  = item._threshold_min ?? (isLeetcode ? 20 : null);
  const minutesDone   = item._minutes_done  ?? 0;
  const minutesLeft   = item._minutes_left  ?? thresholdMin;
  const domain        = item._track_domain  ?? (isLeetcode ? 'leetcode.com' : null);
  const hasTimeGoal   = !!(thresholdMin && domain);

  // Header icon and title
  document.getElementById('icon').className  = 'icon' + (isLeetcode ? ' leetcode' : '');
  document.getElementById('icon').textContent = isLeetcode ? '🧠' : '⏰';
  document.getElementById('name').textContent = item.name;

  // Subtitle message
  let msg;
  if (isTracked) {
    msg = `${minutesDone} min logged on ${domain} — ${minutesLeft} more to go`;
  } else if (isLeetcode) {
    msg = item.problem_title || 'A new problem is ready for you';
  } else {
    msg = item.message || item.name;
  }
  document.getElementById('message').textContent = msg;

  // Enforce badge
  const badge = document.getElementById('enforce-badge');
  if (item._enforced || isTracked) {
    badge.classList.add('visible');
    if (isTracked) {
      badge.textContent = `⏱ ${minutesLeft} min of focus still needed`;
    }
  }

  // Progress bar (shown for any reminder with a time goal)
  if (hasTimeGoal) {
    const wrap  = document.getElementById('progress-wrap');
    const fill  = document.getElementById('progress-fill');
    const label = document.getElementById('progress-label');
    const title = document.getElementById('progress-title');
    if (wrap) {
      title.textContent = `Time on ${domain}`;
      wrap.style.display = 'block';
      const pct = Math.min(100, Math.round((minutesDone / thresholdMin) * 100));
      fill.style.width  = pct + '%';
      label.textContent = `${minutesDone} / ${thresholdMin} min`;
    }
  }

  // Open button — primary URL
  const openRow   = document.getElementById('open-row');
  const openBtn   = document.getElementById('open-btn');
  const primaryUrl = isLeetcode ? item.problem_url : item.url;

  if (primaryUrl) {
    openRow.style.display = 'flex';
    openBtn.textContent   = isLeetcode ? 'Open Problem' : 'Open Link';
    openBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({
        action: 'reminder-open',
        logId:  item.log_id,
        url:    primaryUrl,
        item,
      });
      if (hasTimeGoal) {
        badge.classList.add('visible');
        badge.textContent    = `⏱ Tracking your time on ${domain}…`;
        openBtn.textContent  = 'Opened ✓';
        openBtn.disabled     = true;
        openBtn.style.opacity = '0.5';
      }
    });
  }

  // Sheet button (LeetCode only)
  if (isLeetcode && item.sheet_url) {
    const sheetBtn        = document.createElement('button');
    sheetBtn.className    = 'btn btn-open';
    sheetBtn.style.cssText = 'background:#8b5cf6;border-color:#8b5cf6;flex:1';
    sheetBtn.textContent  = 'Open Sheet';
    sheetBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ action: 'reminder-open-sheet', logId: item.log_id, url: item.sheet_url });
    });
    openRow.style.display = 'flex';
    openRow.appendChild(sheetBtn);
  }

  document.getElementById('done-btn').addEventListener('click', () => {
    chrome.runtime.sendMessage({ action: 'reminder-done', logId: item.log_id });
    showSuccess();
  });

  document.getElementById('snooze-btn').addEventListener('click', () => {
    chrome.runtime.sendMessage({ action: 'reminder-snooze', logId: item.log_id, item });
    closeOverlay();
  });
}

// Receive item data from the inject script via postMessage
window.addEventListener('message', (e) => {
  if (e.data?.type === 'momentum-reminder-data') {
    render(e.data.item);
  }
});
