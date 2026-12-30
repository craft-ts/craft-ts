// @vitest-environment jsdom
/** An observation option the browser refuses is a defect of the program. */
import type { EmptyComponentDependencies } from '@craft-ts/core';
import {
  craftComponent,
  div,
  provideCraftRootComponent,
  startCraft,
  type CraftComponent,
} from '@craft-ts/component';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { elementVisibility, reachEnd } from '../../element';
import { provideCraftBrowser } from '../../index';
import { createFakeElementBrowser } from './fake-element-browser';

const apps: { destroy(): void }[] = [];
const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

const refusedMargin = new SyntaxError(
  'rootMargin must be in pixels or percent',
);
const refusedShare = new RangeError('threshold must be between 0 and 1');

/** Refuses the options the way browsers do. */
class Observer {
  constructor(
    _callback: unknown,
    options: { rootMargin?: string; threshold?: number | number[] },
  ) {
    if (options.rootMargin === '1em') throw refusedMargin;
    if ([options.threshold ?? 0].flat().some((share) => share > 1))
      throw refusedShare;
  }
  observe = vi.fn();
  disconnect = vi.fn();
}

/** What the microtask of the observation throws, which reaches nobody. */
async function uncaughtWhile(run: () => void): Promise<unknown[]> {
  const uncaught: unknown[] = [];
  const collect = (error: unknown) => uncaught.push(error);
  const previous = process.listeners('uncaughtException');
  process.removeAllListeners('uncaughtException');
  process.on('uncaughtException', collect);
  const onError = (event: ErrorEvent) => {
    event.preventDefault();
    uncaught.push(event.error);
  };
  window.addEventListener('error', onError);
  try {
    run();
    await tick();
  } finally {
    process.off('uncaughtException', collect);
    for (const listener of previous) process.on('uncaughtException', listener);
    window.removeEventListener('error', onError);
  }
  return uncaught;
}

function start(root: CraftComponent<object, EmptyComponentDependencies>) {
  document.body.innerHTML = '<craft-root></craft-root>';
  const environment = {
    ...createFakeElementBrowser().environment,
    IntersectionObserver: Observer,
  };
  apps.push(
    startCraft({
      config: {
        providers: [
          provideCraftRootComponent(root),
          ...provideCraftBrowser({ environment }),
        ],
      },
    }),
  );
}

afterEach(() => {
  for (const app of apps.splice(0)) app.destroy();
});

const Selector = craftComponent('BadSelector', () =>
  div('seen').pipe(
    elementVisibility({
      rootSelector: '[[',
      onElementVisibility: () => undefined,
    }),
  ),
);
const Margin = craftComponent('BadMargin', () =>
  div('seen').pipe(
    elementVisibility({
      rootMargin: '1em',
      threshold: 0.5,
      onElementVisibility: () => undefined,
    }),
  ),
);
const Threshold = craftComponent('BadThreshold', () =>
  div('seen').pipe(
    elementVisibility({
      rootMargin: '1px',
      threshold: [0, 50],
      onElementVisibility: () => undefined,
    }),
  ),
);
const EndSelector = craftComponent('BadEndSelector', () =>
  div('seen').pipe(
    reachEnd({ rootSelector: '[[', onReachEnd: () => undefined }),
  ),
);
const EndMargin = craftComponent('BadEndMargin', () =>
  div('seen').pipe(
    reachEnd({ rootMargin: '1em', onReachEnd: () => undefined }),
  ),
);

describe('an invalid observation option', () => {
  it.each([
    ['elementVisibility', 'rootSelector: "[["', Selector],
    ['elementVisibility', 'rootMargin: "1em"', Margin],
    ['elementVisibility', 'threshold: [0, 50]', Threshold],
    ['reachEnd', 'rootSelector: "[["', EndSelector],
    ['reachEnd', 'rootMargin: "1em"', EndMargin],
  ])('%s names %s and keeps the cause', async (directive, option, root) => {
    const errors = await uncaughtWhile(() => start(root));

    expect(errors).toEqual([
      new Error(`Craft: ${directive} received an invalid ${option}.`),
    ]);
    expect(errors[0]).toHaveProperty(
      'cause',
      option.startsWith('rootSelector')
        ? expect.objectContaining({ name: 'SyntaxError' })
        : option.startsWith('rootMargin')
          ? refusedMargin
          : refusedShare,
    );
  });
});
