// 유튜브가 받아들이는 실제 마우스 클릭을 크롬 디버거로 보냅니다.
// 클릭하는 동안만 연결하고 바로 해제합니다.

const LAYOUT_WAIT_MS = 150; // "디버깅" 알림이 뜨면서 화면이 밀리기 시작할 시간을 줍니다.
const POLL_MS = 60;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 버튼이 같은 자리에 두 번 연속 보이면 그 위치를 돌려줍니다. 광고가 끝났으면 null입니다.
async function waitForButton(tabId, deadline) {
  let last = null;
  while (Date.now() < deadline) {
    const { found, point } = await chrome.tabs.sendMessage(tabId, { type: 'skip-point' }, { frameId: 0 });
    if (!found) return null;
    if (point && last && point.x === last.x && point.y === last.y) return point;
    last = point;
    await wait(POLL_MS);
  }
  return null;
}

// 버튼에 초점을 맞추고 Enter를 보냅니다. 버튼 위치가 밀리거나 가려져도 눌립니다.
async function pressEnter(target) {
  const { focused } = await chrome.tabs.sendMessage(target.tabId, { type: 'skip-focus' }, { frameId: 0 });
  if (!focused) return false;
  const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
  const send = (params) => chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', { ...key, ...params });
  await send({ type: 'keyDown', text: '\r' });
  await send({ type: 'keyUp' });
  return true;
}

async function clickSkipButton(tabId, deadline, useMouse) {
  const target = { tabId };
  await chrome.debugger.attach(target, '1.3');
  try {
    if (!useMouse && (await pressEnter(target))) return true;

    await wait(LAYOUT_WAIT_MS);
    const point = await waitForButton(tabId, deadline);
    if (!point) return false;

    const mouse = (type, extra) =>
      chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', { type, ...point, ...extra });
    await mouse('mousePressed', { button: 'left', buttons: 1, clickCount: 1 });
    await mouse('mouseReleased', { button: 'left', buttons: 0, clickCount: 1 });
    return true;
  } finally {
    await chrome.debugger.detach(target).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type !== 'skip-click' || !sender.tab) return;
  clickSkipButton(sender.tab.id, message.deadline, message.useMouse).then(sendResponse, (error) => {
    console.warn('건너뛰기 클릭 실패:', error.message);
    sendResponse(false);
  });
  return true; // 비동기로 응답합니다.
});
