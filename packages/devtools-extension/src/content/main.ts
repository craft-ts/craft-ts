import { CONTENT_PORT } from '../shared/protocol';
import { startRelay } from './relay';

// The isolated world: no access to the page's globals, only to its messages.
const relay = startRelay(window, () =>
  chrome.runtime.connect({ name: CONTENT_PORT }),
);
// Only this extension can reach `runtime.onMessage` of its content script.
chrome.runtime.onMessage.addListener((message) => relay.receive(message));
