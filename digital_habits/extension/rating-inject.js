// rating-inject.js — injected on demand when notification is clicked; auto-shows overlay

(function showRating() {
  if (document.getElementById('momentum-rating-overlay')) return;

  const overlay = document.createElement('div');
  overlay.id = 'momentum-rating-overlay';
  overlay.style.cssText = `
    position: fixed;
    inset: 0;
    z-index: 2147483647;
    background: rgba(0, 0, 0, 0.5);
    backdrop-filter: blur(4px);
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    transition: opacity 0.2s ease;
  `;

  const frame = document.createElement('iframe');
  frame.src = chrome.runtime.getURL('rating.html');
  frame.style.cssText = `
    width: 420px;
    height: 340px;
    border: none;
    border-radius: 16px;
    box-shadow: 0 24px 80px rgba(0, 0, 0, 0.6);
    transform: scale(0.95) translateY(10px);
    transition: transform 0.25s cubic-bezier(0.16, 1, 0.3, 1);
  `;

  overlay.appendChild(frame);
  document.body.appendChild(overlay);

  // Animate in
  requestAnimationFrame(() => {
    overlay.style.opacity = '1';
    frame.style.transform = 'scale(1) translateY(0)';
  });

  // Click backdrop to close
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeRating();
  });

  // Listen for close message from rating.html
  window.addEventListener('message', (e) => {
    if (e.data === 'momentum-rating-close') closeRating();
  });

  function closeRating() {
    overlay.style.opacity = '0';
    frame.style.transform = 'scale(0.95) translateY(10px)';
    setTimeout(() => overlay.remove(), 200);
  }
}());