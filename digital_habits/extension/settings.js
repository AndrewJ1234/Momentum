const toggle = document.getElementById('toggle-incognito');
const notice = document.getElementById('incognito-notice');
const toast  = document.getElementById('toast');

function showToast() {
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2000);
}

function updateNotice(checked) {
  notice.classList.toggle('visible', checked);
}

chrome.storage.local.get({ trackIncognito: false }, ({ trackIncognito }) => {
  toggle.checked = trackIncognito;
  updateNotice(trackIncognito);
});

toggle.addEventListener('change', () => {
  const value = toggle.checked;
  chrome.storage.local.set({ trackIncognito: value });
  updateNotice(value);
  showToast();
});
