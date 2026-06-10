// Send page context to background on load
(function sendContext() {
  const title    = document.title || '';
  const metaDesc = document.querySelector('meta[name="description"]')?.content || '';
  const metaOG   = document.querySelector('meta[property="og:description"]')?.content || '';
  const headings = Array.from(document.querySelectorAll('h1, h2'))
    .slice(0, 5).map(h => h.innerText.trim()).filter(Boolean).join(' | ');

  const pageContext = [title, metaDesc || metaOG, headings]
    .filter(Boolean).join(' — ').slice(0, 500);

  chrome.runtime.sendMessage({ type: 'PAGE_CONTEXT', pageContext });
})();

// Rating overlay — triggered by background via sendMessage
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.action !== 'show-rating') return;
  if (document.getElementById('momentum-rating-overlay')) return;

  const overlay = document.createElement('div');
  overlay.id = 'momentum-rating-overlay';
  overlay.style.cssText = `
    position: fixed; inset: 0; z-index: 2147483647;
    background: rgba(0,0,0,0.5); backdrop-filter: blur(4px);
    display: flex; align-items: center; justify-content: center;
    opacity: 0; transition: opacity 0.2s ease;
  `;

  const frame = document.createElement('iframe');
  frame.src = msg.ratingUrl; // URL passed from background — avoids stale chrome.runtime issues
  frame.style.cssText = `
    width: 420px; height: 340px; border: none; border-radius: 16px;
    box-shadow: 0 24px 80px rgba(0,0,0,0.6);
    transform: scale(0.95) translateY(10px);
    transition: transform 0.25s cubic-bezier(0.16,1,0.3,1);
  `;

  overlay.appendChild(frame);
  document.body.appendChild(overlay);

  requestAnimationFrame(() => {
    overlay.style.opacity = '1';
    frame.style.transform = 'scale(1) translateY(0)';
  });

  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  window.addEventListener('message', (e) => { if (e.data === 'momentum-rating-close') close(); });

  function close() {
    overlay.style.opacity = '0';
    frame.style.transform = 'scale(0.95) translateY(10px)';
    setTimeout(() => overlay.remove(), 200);
  }
});
