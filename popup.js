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

// 최근에 광고가 멈췄을 때 어떻게 넘겼는지 보여 줍니다.
chrome.storage.local.get('lastStuck').then(({ lastStuck }) => {
  if (!lastStuck) return;
  const last = document.getElementById('last');
  const how = lastStuck.how === 'click' ? '실제 클릭으로 해제' : `영상을 다시 불러와 해제 (${lastStuck.error})`;
  last.textContent = `최근 멈춤 ${new Date(lastStuck.at).toLocaleString('ko-KR')}: ${how}`;
  last.hidden = false;
});
