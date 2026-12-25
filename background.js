// 유튜브가 받아들이는 실제 Enter 키를 크롬 디버거로 보냅니다.
// 누르는 동안만 연결하고 바로 해제합니다.

// 버튼에 초점을 맞추고 Enter를 보냅니다. 버튼 위치가 밀리거나 가려져도 눌립니다.
async function pressSkipButton(tabId, deadline) {
  const target = { tabId };
  await chrome.debugger.attach(target, '1.3');
  try {
    const { focused } = await chrome.tabs.sendMessage(tabId, { type: 'skip-focus' }, { frameId: 0 });
    if (!focused) throw new Error('버튼에 초점을 맞추지 못함');
    if (Date.now() > deadline) throw new Error('응답이 늦음');
    const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
    const send = (params) => chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', { ...key, ...params });
    await send({ type: 'keyDown', text: '\r' });
    await send({ type: 'keyUp' });
  } finally {
    await chrome.debugger.detach(target).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type !== 'skip-click' || !sender.tab) return;
  // 다른 확장 프로그램이 페이지에 창을 넣어 두면 크롬이 연결을 거부합니다.
  pressSkipButton(sender.tab.id, message.deadline).then(
    () => sendResponse({ error: null }),
    (error) => sendResponse({ error: error.message }),
  );
  return true; // 비동기로 응답합니다.
});
