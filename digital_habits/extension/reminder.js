// reminder.js — runs inside the reminder.html iframe overlay

const API_URL = 'http://127.0.0.1:8000';

let currentItem = null;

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

async function getToken() {
  const { momentum_token } = await chrome.storage.local.get('momentum_token');
  return momentum_token || null;
}

function render(item) {
  currentItem = item;

  const isLeetcode = item.type === 'leetcode';
  document.getElementById('icon').className = 'icon' + (isLeetcode ? ' leetcode' : '');
  document.getElementById('icon').textContent = isLeetcode ? '🧠' : '⏰';
  document.getElementById('name').textContent = item.name;
  document.getElementById('message').textContent = isLeetcode
    ? (item.problem_title || 'A new problem is ready for you')
    : (item.message || item.name);

  // Show enforce badge if this is a re-notification
  if (item._enforced) {
    document.getElementById('enforce-badge').classList.add('visible');
  }

  // Set up open button(s)
  const openRow = document.getElementById('open-row');
  const openBtn = document.getElementById('open-btn');
  const primaryUrl = isLeetcode ? item.problem_url : item.url;

  if (primaryUrl) {
    openRow.style.display = 'flex';
    openBtn.textContent = isLeetcode ? 'Open Problem' : 'Open Link';
    openBtn.addEventListener('click', async () => {
      chrome.runtime.sendMessage({ action: 'reminder-open', logId: item.log_id, url: primaryUrl });
      // Keep overlay open — user still needs to mark done
    });
  }

  // Sheet URL for leetcode (second open button)
  if (isLeetcode && item.sheet_url) {
    const sheetBtn = document.createElement('button');
    sheetBtn.className = 'btn btn-open';
    sheetBtn.style.background = '#8b5cf6';
    sheetBtn.style.borderColor = '#8b5cf6';
    sheetBtn.textContent = 'Open Sheet';
    sheetBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ action: 'reminder-open-sheet', logId: item.log_id, url: item.sheet_url });
    });
    openRow.style.display = 'flex';
    openRow.appendChild(sheetBtn);
  }

  document.getElementById('done-btn').addEventListener('click', async () => {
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
