document.getElementById('test-rating').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ action: 'test-show-rating' });
  window.close();
});

document.getElementById('test-flush').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ action: 'test-flush' });
  window.close();
});
