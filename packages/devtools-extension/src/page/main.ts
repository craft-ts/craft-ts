import { startPageAgent } from './page-agent';

// Runs in the page's world (`"world": "MAIN"`), once per document.
const flag = '__CRAFT_DEVTOOLS_AGENT__';
const page = window as unknown as Record<string, unknown>;
if (!page[flag]) {
  page[flag] = true;
  startPageAgent(window);
}
