'use strict';
/* Bấm biểu tượng tiện ích → mở tab Bộ công cụ PDF; nếu tab đã mở thì chuyển tới tab đó */
const APP_URL = chrome.runtime.getURL('app.html');

async function openApp() {
  try {
    const ctxs = await chrome.runtime.getContexts({ contextTypes: ['TAB'] });
    const hit = ctxs.find((c) => c.documentUrl && c.documentUrl.startsWith(APP_URL) && c.tabId >= 0);
    if (hit) {
      const tab = await chrome.tabs.update(hit.tabId, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
      return;
    }
  } catch (e) { /* Chrome cũ chưa có getContexts → mở tab mới */ }
  await chrome.tabs.create({ url: APP_URL });
}

chrome.action.onClicked.addListener(openApp);
