// @vitest-environment jsdom
import { craftComputed } from '@craft-ts/core';
import {
  craftComponent,
  p,
  provideCraftRootComponent,
  renderCraft,
  startCraft,
} from '@craft-ts/component';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  preferredReducedMotion,
  provideCraftBrowser,
  windowSize,
} from '../index';
import { createFakeBrowser } from '../testing';

const MOTION = '(prefers-reduced-motion: reduce)';
const server = { server: { width: 1280, height: 800 } };

let computations = 0;
const Size = craftComponent('Size', function* () {
  const size = yield* windowSize('size', server);
  const label = yield* craftComputed('label', function* () {
    computations += 1;
    const { width, height } = yield* size();
    return `${width}x${height}`;
  });
  const reduced = yield* preferredReducedMotion('reduced', { server: false });
  return p(function* () {
    return `${yield* label()} ${yield* reduced()}`;
  });
});

const apps: { destroy(): void }[] = [];
const text = () => document.querySelector('craft-root')?.textContent;
const config = (browser: ReturnType<typeof createFakeBrowser>) => ({
  providers: [
    provideCraftRootComponent(Size),
    ...provideCraftBrowser({ environment: browser.environment }),
  ],
});

function start(browser: ReturnType<typeof createFakeBrowser>) {
  const app = startCraft({ config: config(browser) });
  apps.push(app);
  return app;
}

beforeEach(() => {
  computations = 0;
  document.head.replaceChildren();
  document.body.innerHTML = '<craft-root></craft-root>';
});

afterEach(() => {
  for (const app of apps.splice(0)) app.destroy();
  vi.restoreAllMocks();
});

describe('windowSize and preferredReducedMotion', () => {
  it('follows the window, and computes nothing for an unchanged size', async () => {
    const browser = createFakeBrowser({
      windowSize: { width: 390, height: 844 },
      media: { [MOTION]: true },
    });
    start(browser);
    expect(text()).toBe('390x844 true');
    expect(computations).toBe(1);

    browser.resize({ width: 390, height: 844 });
    browser.resize({ width: 844, height: 390 });
    await vi.waitFor(() => expect(text()).toBe('844x390 true'));
    expect(computations).toBe(2);

    browser.setMedia(MOTION, false);
    await vi.waitFor(() => expect(text()).toBe('844x390 false'));
  });

  it('keeps one listener per event and removes it with the application', () => {
    const browser = createFakeBrowser({ windowSize: { width: 1, height: 1 } });
    const app = start(browser);
    expect(browser.windowListenerCount('resize')).toBe(1);
    expect(browser.windowListenerCount('orientationchange')).toBe(1);

    app.destroy();
    expect(browser.windowListenerCount('resize')).toBe(0);
    expect(browser.windowListenerCount('orientationchange')).toBe(0);
  });

  it('keeps the server value when the browser gives no size', () => {
    start(createFakeBrowser());
    expect(text()).toBe('1280x800 false');
  });

  it('renders the server values, resumes without mismatch, then shows the real ones', async () => {
    const browser = createFakeBrowser({
      windowSize: { width: 390, height: 844 },
    });
    const appConfig = config(browser);
    const rendered = await renderCraft({ config: appConfig });
    expect(rendered.rootHtml).toContain('1280x800');
    expect(browser.windowListenerCount('resize')).toBe(0);

    document.body.innerHTML = rendered.html;
    const host = document.querySelector('craft-root')!;
    const serverParagraph = host.querySelector('p');
    const app = startCraft({ config: appConfig, host });
    apps.push(app);

    expect(host.textContent).toBe('1280x800 false');
    await vi.waitFor(() => expect(host.textContent).toBe('390x844 false'));
    expect(app).toMatchObject({ mismatches: [] });
    expect(host.querySelector('p')).toBe(serverParagraph);
  });
});
