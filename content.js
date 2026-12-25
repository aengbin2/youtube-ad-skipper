(() => {
  'use strict';

  // 유튜브 화면 구조가 바뀌면 주로 이 값들을 고치면 됩니다.
  const PLAYER_SELECTOR = '#movie_player';
  const AD_CLASSES = ['ad-showing', 'ad-interrupting'];
  const SKIP_SELECTOR = [
    '.ytp-skip-ad-button',
    '.ytp-ad-skip-button-modern',
    '.ytp-ad-skip-button',
    '.ytp-ad-skip-button-container button',
    'button[id^="skip-button"]',
  ].join(',');
  // 위 이름으로 찾지 못하면 버튼 글자로 찾습니다.
  const SKIP_TEXT = /^(광고 ?)?건너뛰기$|^skip( ads?)?$/i;

  const FAST_RATE = 16; // 크롬이 허용하는 최고 배속
  const CHECK_MS = 300;
  const STUCK_MS = 150; // 광고가 끝났는데 버튼이 이만큼 남아 있으면 멈춘 것으로 봅니다.
  const JUMP_WAIT_MS = 800; // 끝으로 이동한 뒤 이만큼 지나도 그대로면 이동이 통하지 않은 것으로 봅니다.
  const CLICK_TIMEOUT_MS = 1500; // 이 시간 안에 버튼을 누르지 못하면 포기합니다.
  const CLICK_RESULT_MS = 500; // 클릭한 뒤 광고가 넘어가는지 지켜보는 시간
  const RELOAD_GAP_MS = 3000; // 영상을 연달아 다시 불러오지 않도록 두는 간격
  const DEFAULTS = { enabled: true, mute: true, skip: true, unstick: true, speed: true };

  let settings = { ...DEFAULTS };
  let player = null;
  let jumpedSrc = ''; // 이미 끝으로 이동해 본 광고
  let stuck = null; // { ended, since }
  let clicking = false;
  let reloadedAt = 0;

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
    isAd()
      ? [...player.querySelectorAll(SKIP_SELECTOR)].find(isVisible) ||
        [...player.querySelectorAll('button')].find((el) => SKIP_TEXT.test(el.textContent.trim()) && isVisible(el))
      : undefined;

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

  // 디버거로 버튼을 실제로 누릅니다. 누르는 동안 브라우저에 "디버깅" 알림이 뜹니다.
  // 성공하면 null, 실패하면 이유를 돌려줍니다.
  async function realClick() {
    try {
      const deadline = Date.now() + CLICK_TIMEOUT_MS;
      const { error } = await Promise.race([
        chrome.runtime.sendMessage({ type: 'skip-click', deadline }),
        wait(CLICK_TIMEOUT_MS).then(() => ({ error: '응답이 늦음' })),
      ]);
      if (error) return error;
    } catch (error) {
      return error.message;
    }
    await wait(CLICK_RESULT_MS);
    return findSkipButton() ? '눌러도 넘어가지 않음' : null;
  }

  // 이동으로 넘어가지 않는 광고를 처리합니다. 실제로 눌러 보고, 안 되면 영상을 다시 불러옵니다.
  async function forceSkip() {
    clicking = true;
    try {
      const error = settings.unstick ? await realClick() : '실제 클릭 꺼짐';
      let how = 'click';
      if (error) {
        if (!findSkipButton() || Date.now() - reloadedAt < RELOAD_GAP_MS) return;
        reloadedAt = Date.now();
        how = 'reload';
        document.dispatchEvent(new Event('yt-ad-skipper-reload')); // page.js가 받습니다.
      }
      await chrome.storage.local.set({ lastStuck: { at: Date.now(), how, error } });
    } catch {
      // 확장 프로그램이 새로고침된 뒤의 옛 탭에서는 기록할 수 없습니다.
    } finally {
      clicking = false;
      stuck = null;
    }
  }

  function skipAd(video) {
    if (clicking) return;
    if (!findSkipButton()) {
      stuck = null;
      jumpedSrc = '';
      return;
    }
    // 유튜브는 프로그램이 만든 클릭을 무시하므로, 버튼이 보이면 광고 끝으로 이동합니다.
    const ended = !Number.isFinite(video.duration) || video.currentTime >= video.duration;
    if (!ended && jumpedSrc !== video.currentSrc) {
      jumpedSrc = video.currentSrc;
      video.currentTime = video.duration;
      stuck = null;
      return;
    }
    // 광고가 끝났는데 버튼만 남아 멈추거나, 이동이 통하지 않는 경우입니다.
    const limit = ended ? STUCK_MS : JUMP_WAIT_MS;
    if (!stuck || stuck.ended !== ended) {
      stuck = { ended, since: Date.now() };
      setTimeout(check, limit);
    }
    if (Date.now() - stuck.since >= limit) forceSkip();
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
    stuck = null;
    jumpedSrc = '';
    if (!isAd()) normal = { muted: video.muted, rate: video.playbackRate };
  }

  // 광고 시작/종료는 즉시 감지하고, 건너뛰기 버튼은 주기적으로 확인합니다.
  const observer = new MutationObserver(check);

  // 누르기 직전에 background.js가 버튼에 초점을 맞추게 합니다.
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type !== 'skip-focus') return;
    const target = findSkipButton();
    target?.focus({ preventScroll: true });
    sendResponse({ focused: !!target && document.activeElement === target });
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
