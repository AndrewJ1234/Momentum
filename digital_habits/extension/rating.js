const API_URL = 'http://127.0.0.1:8000';

const RATINGS = [
  { value: 0, emoji: '😴', label: 'Exhausted',  color: '#94a3b8' },
  { value: 1, emoji: '😔', label: 'Low energy', color: '#94a3b8' },
  { value: 2, emoji: '🙂', label: 'Okay',       color: '#fbbf24' },
  { value: 3, emoji: '💪', label: 'Focused',    color: '#34d399' },
  { value: 4, emoji: '⚡', label: 'Peak',       color: '#6366f1' },
];

let selected    = null;
let pendingHour = null;
let token       = null;

async function init() {
  const local = await chrome.storage.local.get(['momentum_token', 'pendingPeakHour']);
  token       = local.momentum_token || null;
  pendingHour = local.pendingPeakHour ?? null;

  const now   = new Date();
  const label = now.toLocaleTimeString([], { hour: 'numeric', hour12: true });
  document.getElementById('hour-label').textContent =
    `${label} · ${now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}`;

  const container = document.getElementById('ratings');
  RATINGS.forEach(r => {
    const btn = document.createElement('button');
    btn.className = 'rating-btn';
    btn.style.setProperty('--btn-color', r.color);
    btn.style.setProperty('--hover-color', r.color + '0d');
    btn.innerHTML = `<span class="emoji">${r.emoji}</span><span class="label">${r.label}</span>`;
    btn.onclick = () => select(r.value, btn);
    container.appendChild(btn);
  });
}

function select(value, btn) {
  selected = value;
  document.querySelectorAll('.rating-btn').forEach(b => b.classList.remove('selected'));
  btn.classList.add('selected');
  document.getElementById('submit-btn').classList.add('active');
}

async function submit() {
  if (selected === null) return;

  const hour = pendingHour ?? new Date().getHours();

  try {
    const res = await fetch(`${API_URL}/peak-hours`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ hour, rating: selected }),
    });

    if (!res.ok) throw new Error('API error');

    await chrome.storage.local.remove('pendingPeakHour');
    showSuccess();
  } catch {
    const err = document.getElementById('error-msg');
    err.style.display = 'block';
    err.textContent = 'Could not reach Momentum API. Is it running?';
  }
}

function closeRating() {
  // If inside iframe overlay, tell the parent page to close us
  if (window.parent !== window) {
    window.parent.postMessage('momentum-rating-close', '*');
  } else {
    window.close();
  }
}

function skip() {
  chrome.storage.local.remove('pendingPeakHour');
  closeRating();
}

function showSuccess() {
  const r = RATINGS[selected];
  document.getElementById('form').style.display = 'none';
  const s = document.getElementById('success');
  s.style.display = 'flex';
  document.getElementById('success-emoji').textContent = r.emoji;
  document.getElementById('success-label').textContent = `${r.label} — logged`;
  setTimeout(() => closeRating(), 1800);
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('submit-btn').addEventListener('click', submit);
  document.getElementById('skip-btn').addEventListener('click', skip);
  init();
});