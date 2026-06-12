const params = new URLSearchParams(location.search);
const domain = params.get('domain') || 'this site';
const src = params.get('src'); // 'redirect' = kicked off a site already open; absent = DNR intercepted a new navigation
document.getElementById('domain-label').textContent = domain;

// Fetch goal status to show usage numbers
chrome.storage.local.get('momentum_token', async ({ momentum_token }) => {
  const token = momentum_token || 'dev-token-123';
  try {
    const res = await fetch('http://127.0.0.1:8000/goal-status', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json();
    const goal = data.breached_domains.find(d => d.domain === domain);
    if (goal) {
      document.getElementById('usage-text').textContent =
        `${Math.round(goal.used_minutes)} / ${goal.limit_minutes} min`;
      const pct = Math.min(100, Math.round((goal.used_minutes / goal.limit_minutes) * 100));
      document.getElementById('progress-fill').style.width = pct + '%';
    }
  } catch {}
});

function goBack() {
  if (src !== 'redirect' && history.length > 1) {
    // Came from another page via DNR intercept — history.back() goes there directly.
    history.back();
  } else {
    // No back history or was kicked off an active tab — go to Google as a safe fallback.
    window.location.href = 'https://www.google.com';
  }
}

function override() {
  // Tell the background to remove the DNR rule for this domain for 5 minutes,
  // then navigate there. We wait for the response so the rule is gone before
  // Chrome evaluates the new navigation request.
  chrome.runtime.sendMessage({ action: 'set-override', domain }, () => {
    window.location.href = `https://${domain}`;
  });
}

document.querySelector('.btn-back').addEventListener('click', goBack);
document.querySelector('.btn-override').addEventListener('click', override);
