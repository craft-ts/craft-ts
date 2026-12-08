import { PANEL_PORT } from '../shared/protocol';
import { connectPanel } from './connection';
import { startPanel } from './panel';

/**
 * The inspected tab: DevTools names it. Opened as a plain extension page
 * (`panel.html?tabId=12`, which the end-to-end test does), the query does.
 */
const tabId =
  globalThis.chrome?.devtools?.inspectedWindow?.tabId ??
  Number(new URLSearchParams(location.search).get('tabId'));

const root = document.getElementById('app');
if (root && Number.isInteger(tabId)) {
  startPanel(root, (handlers) =>
    connectPanel({
      tabId,
      connect: () => chrome.runtime.connect({ name: PANEL_PORT }),
      ...handlers,
    }),
  );
}
