(() => {
  'use strict';

  // 유튜브 화면 구조가 바뀌면 주로 이 세 값을 고치면 됩니다.
  const PLAYER_SELECTOR = '#movie_player';
  const AD_CLASSES = ['ad-showing', 'ad-interrupting'];
  const SKIP_SELECTOR = [
    '.ytp-skip-ad-button',
    '.ytp-ad-skip-button-modern',
    '.ytp-ad-skip-button',
    '.ytp-ad-skip-button-container button',
  ].join(',');

  const FAST_RATE = 16; // 크롬이 허용하는 최고 배속
  const CHECK_MS = 300;
  const STUCK_MS = 150; // 광고가 끝났는데 버튼이 이만큼 남아 있으면 멈춘 것으로 봅니다.
  const CLICK_TIMEOUT_MS = 4000; // 이 시간 안에 버튼을 누르지 못하면 포기하고 다시 시도합니다.
  const CLICK_RESULT_MS = 500; // 클릭한 뒤 광고가 넘어가는지 지켜보는 시간
  const DEFAULTS = { enabled: true, mute: true, skip: true, unstick: true, speed: true };

  let settings = { ...DEFAULTS };
  let player = null;
  let stuckSince = 0;
  let clicking = false;
  let useMouse = false; // Enter가 통하지 않으면 다음에는 마우스로 누릅니다.

  // 본 영상에서 마지막으로 확인한 소리/속도 상태
  let normal = null; // { muted, rate }
  // 광고 중에 우리가 바꾼 내용. 바꾼 것만 되돌립니다.
  let changed = null; // { video, muted, rate }

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const isAd = () => !!player && AD_CLASSES.some((name) => player.classList.contains(name));

  const isVisible = (el) => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };

  const findSkipButton = () =>
    isAd() ? [...player.querySelectorAll(SKIP_SELECTOR)].find(isVisible) : undefined;

  function speedUp(video) {
    if (video.playbackRate === FAST_RATE) return;
    if (changed.rate === null) changed.rate = normal ? normal.rate : video.playbackRate;
    video.playbackRate = FAST_RATE;
  }

  function restoreRate() {
    const { video, rate } = changed;
    // 유튜브가 이미 속도를 되돌렸다면 건드리지 않습니다.
    if (rate !== null && video.playbackRate === FAST_RATE) video.playbackRate = rate;
    changed.rate = null;
  }

  function restore() {
    if (!changed) return;
    if (changed.muted) changed.video.muted = false;
    restoreRate();
    changed = null;
  }

  // 디버거로 실제 클릭을 보냅니다. 클릭하는 동안 브라우저에 "디버깅" 알림이 뜹니다.
  async function realClick() {
    clicking = true;
    try {
      const deadline = Date.now() + CLICK_TIMEOUT_MS;
      const clicked = await Promise.race([
        chrome.runtime.sendMessage({ type: 'skip-click', deadline, useMouse }).catch(() => false),
        wait(CLICK_TIMEOUT_MS + CLICK_RESULT_MS).then(() => false),
      ]);
      if (clicked) await wait(CLICK_RESULT_MS);
      useMouse = !useMouse && !!findSkipButton();
    } finally {
      clicking = false;
      stuckSince = 0;
    }
  }

  function skipAd(video) {
    if (!findSkipButton()) {
      stuckSince = 0;
      return;
    }
    // 유튜브는 프로그램이 만든 클릭을 무시하므로, 버튼이 보이면 광고 끝으로 이동합니다.
    if (Number.isFinite(video.duration) && video.currentTime < video.duration) {
      video.currentTime = video.duration;
      stuckSince = 0;
      return;
    }
    // 광고는 끝났는데 버튼만 남아 멈추는 경우가 있습니다. 이때는 실제 클릭으로 풉니다.
    if (!settings.unstick || clicking) return;
    if (!stuckSince) {
      stuckSince = Date.now();
      setTimeout(check, STUCK_MS);
    }
    if (Date.now() - stuckSince >= STUCK_MS) realClick();
  }

  function handleAd(video) {
    if (changed && changed.video !== video) restore();
    if (!changed) changed = { video, muted: false, rate: null };

    if (settings.mute) {
      if (!video.muted) {
        video.muted = true;
        // 원래 음소거로 보던 영상이면 광고 뒤에도 음소거를 유지합니다.
        changed.muted = !(normal && normal.muted);
      }
    } else if (changed.muted) {
      video.muted = false;
      changed.muted = false;
    }

    if (settings.skip) skipAd(video);

    if (settings.speed) {
      speedUp(video);
    } else {
      restoreRate();
    }
  }

  function check() {
    const found = document.querySelector(PLAYER_SELECTOR);
    if (found !== player) {
      observer.disconnect();
      restore();
      player = found;
      normal = null;
      if (player) observer.observe(player, { attributes: true, attributeFilter: ['class'] });
    }
    if (!player) return;

    const video = player.querySelector('video.html5-main-video') || player.querySelector('video');
    if (!video) return;

    if (settings.enabled && isAd()) {
      handleAd(video);
      return;
    }
    restore();
    stuckSince = 0;
    if (!isAd()) normal = { muted: video.muted, rate: video.playbackRate };
  }

  // 광고 시작/종료는 즉시 감지하고, 건너뛰기 버튼은 주기적으로 확인합니다.
  const observer = new MutationObserver(check);

  // 누르기 직전에 background.js가 버튼에 초점을 맞추게 하거나 현재 위치를 물어봅니다.
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'skip-focus') {
      const target = findSkipButton();
      target?.focus({ preventScroll: true });
      sendResponse({ focused: !!target && document.activeElement === target });
      return;
    }
    if (message.type !== 'skip-point') return;
    const button = findSkipButton();
    let point = null;
    if (button) {
      const box = button.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      // 버튼이 화면 밖에 있거나 가려져 있으면 다른 것을 누르지 않도록 포기합니다.
      if (button.contains(document.elementFromPoint(x, y))) point = { x, y };
    }
    sendResponse({ found: !!button, point });
  });

  chrome.storage.onChanged.addListener((changes) => {
    for (const [key, { newValue }] of Object.entries(changes)) {
      if (key in DEFAULTS) settings[key] = newValue ?? DEFAULTS[key];
    }
    check();
  });

  chrome.storage.local.get(DEFAULTS).then((saved) => {
    settings = saved;
    check();
    setInterval(check, CHECK_MS);
  });
})();
