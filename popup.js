const DEFAULTS = { enabled: true, mute: true, skip: true, unstick: true, speed: true };
const options = document.getElementById('options');

chrome.storage.local.get(DEFAULTS).then((saved) => {
  options.disabled = !saved.enabled;
  for (const key of Object.keys(DEFAULTS)) {
    const box = document.getElementById(key);
    box.checked = saved[key];
    box.addEventListener('change', () => {
      chrome.storage.local.set({ [key]: box.checked });
      if (key === 'enabled') options.disabled = !box.checked;
    });
  }
});
