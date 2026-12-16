/**
 * `lib.dom` is on for the whole workspace, so every browser global type-checks as
 * a bare identifier. A mistyped or unbound variable named like one of them
 * compiles, then throws `ReferenceError` under SSR, the terminal, text and test
 * hosts, and silently reads `window.*` in a browser.
 *
 * Listed: globals `lib.dom` declares whose name is a plausible local variable.
 * `globalThis.x` and `window.x` stay allowed: they say the access is meant.
 *
 * Not listed: `window`, `document`, `location` and `history`, which the libs read
 * on purpose today; and names Node also has (`fetch`, `navigator`, `crypto`).
 */
const boundaries = {
  'BrowserWindow (@craft-ts/core)': [
    'alert',
    'confirm',
    'prompt',
    'innerWidth',
    'innerHeight',
    'outerWidth',
    'outerHeight',
    'screenX',
    'screenY',
    'screenLeft',
    'screenTop',
    'scroll',
    'scrollX',
    'scrollY',
    'scrollTo',
    'scrollBy',
    'screen',
    'open',
    'close',
    'closed',
    'focus',
    'blur',
    'stop',
    'print',
  ],
  'BrowserLocation.origin (@craft-ts/core)': ['origin'],
  'BrowserHistory.length (@craft-ts/core)': ['length'],
};

const others = [
  'name',
  'event',
  'status',
  'top',
  'self',
  'parent',
  'frames',
  'frameElement',
  'opener',
  'external',
  'orientation',
  'menubar',
  'toolbar',
  'statusbar',
  'locationbar',
  'personalbar',
  'scrollbars',
  'moveTo',
  'moveBy',
  'resizeTo',
  'resizeBy',
  'postMessage',
  'dispatchEvent',
  'reportError',
  'navigation',
  'scheduler',
  'caches',
];

const typo = (name) =>
  `\`${name}\` is the browser global here, not a local variable: it throws outside a browser. Declare or rename the variable you meant`;

const restrictedDomGlobals = [
  ...others.map((name) => ({
    name,
    message: `${typo(name)}; a deliberate browser read is spelled \`window.${name}\` inside a browser-only boundary.`,
  })),
  ...Object.entries(boundaries).flatMap(([boundary, names]) =>
    names.map((name) => ({
      name,
      message: `${typo(name)}, or go through the injected boundary: ${boundary}.`,
    })),
  ),
];

module.exports = {
  name: 'craft-ts/no-dom-globals',
  files: ['**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
  rules: {
    'no-restricted-globals': ['error', ...restrictedDomGlobals],
  },
};
