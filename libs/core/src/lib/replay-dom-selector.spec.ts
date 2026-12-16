// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { ɵstableReplaySelector } from './replay-dom-selector';

describe('replay DOM selector', () => {
  it('records valid selectors for the document roots', () => {
    expect(ɵstableReplaySelector(document.body)).toBe('body');
    expect(ɵstableReplaySelector(document.documentElement)).toBe('html');
  });

  it('records a deep element by a path that matches it, even cut short', () => {
    // Eight levels under body, no name or id: the path keeps the last six.
    document.body.innerHTML =
      '<craft-root><div><main><section><div><div><div><button>Un</button><button>Deux</button></div></div></div></section></main></div></craft-root>';
    const target = document.querySelectorAll('button')[1]!;
    const selector = ɵstableReplaySelector(target);
    expect(document.querySelector(selector)).toBe(target);
    document.body.innerHTML = '';
  });
});
