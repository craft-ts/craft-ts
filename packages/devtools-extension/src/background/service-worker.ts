import { createRouter } from './router';

const router = createRouter({
  wake: (tabId) => {
    // No content script on that tab (a `chrome://` page): nothing to wake.
    chrome.tabs
      .sendMessage(tabId, { type: 'connect' }, { frameId: 0 })
      .catch(() => undefined);
  },
});
chrome.runtime.onConnect.addListener((port) => router.onConnect(port));
