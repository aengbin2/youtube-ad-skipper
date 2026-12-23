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
  const DEFAULTS = { enabled: true, mute: true, skip: true, speed: true };

  let settings = { ...DEFAULTS };
  let player = null;

  // 본 영상에서 마지막으로 확인한 소리/속도 상태
  let normal = null; // { muted, rate }
  // 광고 중에 우리가 바꾼 내용. 바꾼 것만 되돌립니다.
  let changed = null; // { video, muted, rate }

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

  function jumpToEnd(video) {
    if (Number.isFinite(video.duration) && video.currentTime < video.duration) {
      video.currentTime = video.duration;
    }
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

    // 유튜브는 프로그램이 만든 클릭을 무시하므로, 버튼이 보이면 광고 끝으로 이동합니다.
    if (settings.skip && findSkipButton()) jumpToEnd(video);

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
    if (!isAd()) normal = { muted: video.muted, rate: video.playbackRate };
  }

  // 광고 시작/종료는 즉시 감지하고, 건너뛰기 버튼은 주기적으로 확인합니다.
  const observer = new MutationObserver(check);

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
