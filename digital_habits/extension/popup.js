document.getElementById('open-settings').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('settings.html') });
  window.close();
});

document.getElementById('test-rating').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ action: 'test-show-rating' });
  window.close();
});

document.getElementById('test-flush').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ action: 'test-flush' });
  window.close();
});
