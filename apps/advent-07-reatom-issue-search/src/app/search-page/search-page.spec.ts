// @vitest-environment jsdom
import {
  craftComponent,
  headingRoot,
  mountCraftComponent,
} from '@craft-ts/component';
import {
  CraftInjector,
  provideCraftRouter,
  provideCraftTemporalRuntime,
  VirtualCraftTemporalRuntime,
} from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEARCH_DEBOUNCE_MS } from './github';
import { SearchPage } from './search-page';

/** One call to `fetch`, answered when the test decides. */
interface Call {
  readonly url: URL;
  readonly signal: AbortSignal | undefined;
  answer(status: number, body: unknown): void;
}

let clock: VirtualCraftTemporalRuntime;
let element: HTMLElement;
let mounted: { destroy(): void } | undefined;
let calls: Call[];

const issue = (number: number, title: string) => ({
  id: number * 10,
  number,
  title,
  body: `Body of ${title}`,
  state: 'open',
  html_url: `https://github.com/reatom/reatom/issues/${number}`,
  user: { login: 'alice', id: 1, avatar_url: '', html_url: '' },
  labels: [{ id: 1, name: 'bug', color: 'd73a4a' }],
  comments: 2,
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-02T10:00:00Z',
  repository_url: 'https://api.github.com/repos/reatom/reatom',
});
const page = (total: number, ...titles: string[]) => ({
  total_count: total,
  incomplete_results: false,
  items: titles.map((title, index) => issue(index + 1, title)),
});

beforeEach(() => {
  CraftTestBed.resetTestingModule();
  // The filters live in the URL: each test starts from a blank one.
  window.history.replaceState(null, '', '/');
  clock = new VirtualCraftTemporalRuntime(0);
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (input: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          const signal = init?.signal ?? undefined;
          signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
          calls.push({
            url: new URL(input),
            signal,
            answer: (status, body) =>
              resolve(new Response(JSON.stringify(body), { status })),
          });
        }),
    ),
  );
  CraftTestBed.configureTestingModule({
    providers: [provideCraftRouter([]), provideCraftTemporalRuntime(clock)],
  });
  element = document.createElement('div');
  document.body.append(element);
});

afterEach(() => {
  mounted?.destroy();
  mounted = undefined;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function settle() {
  for (let round = 0; round < 10; round += 1) {
    await Promise.resolve();
    CraftTestBed.tick();
  }
}

async function wait(ms: number) {
  await clock.advanceBy(ms);
  await settle();
}

const Host = craftComponent('Host', () => headingRoot([SearchPage()]));

async function openSearch() {
  mounted = mountCraftComponent(
    Host,
    element,
    CraftTestBed.inject(CraftInjector),
  );
  await settle();
}

const query = (selector: string) =>
  element.querySelector<HTMLElement>(selector);
const text = (testId: string) =>
  (query(`[data-testid="${testId}"]`)?.textContent ?? '').trim();
const titles = () =>
  [
    ...element.querySelectorAll<HTMLElement>(
      '[data-testid="issue-card"] button[data-craft-name="openIssue"]',
    ),
  ].map((node) => (node.textContent ?? '').trim());
const outcomes = () =>
  [
    ...element.querySelectorAll<HTMLElement>(
      '[data-testid="journal"] [data-outcome]',
    ),
  ].map((node) => node.dataset['outcome']);

async function type(value: string) {
  const input = query('#issue-query');
  expect(input).toBeTruthy();
  if (input instanceof HTMLInputElement) {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  await settle();
}

async function click(name: string) {
  const target = query(`button[data-craft-name="${name}"]`);
  expect(target).toBeTruthy();
  target?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await settle();
}

describe('SearchPage', () => {
  it('asks for a query and calls nobody while it is empty', async () => {
    await openSearch();
    await wait(SEARCH_DEBOUNCE_MS * 2);
    expect(text('empty-query')).toBe(
      'Enter a search query to find GitHub issues',
    );
    expect(calls).toHaveLength(0);
    // The first run starts with the page, before the journal listens.
    expect(outcomes()).toEqual([]);
  });

  it('waits 250 ms after the last keystroke: earlier runs die in the pause', async () => {
    await openSearch();
    await type('r');
    await wait(100);
    await type('re');
    await wait(100);
    await type('rea');
    expect(text('loading')).toBe('Recherche…');
    await wait(SEARCH_DEBOUNCE_MS - 1);
    expect(calls).toHaveLength(0);
    await wait(1);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url.searchParams.get('q')).toBe('rea state:open');
    expect(outcomes()).toEqual([
      'running',
      'cancelledInPause',
      'cancelledInPause',
    ]);

    calls[0]?.answer(200, page(2, 'Reatom leak', 'Reatom docs'));
    await settle();
    expect(text('found')).toBe('Found 2 issues for "rea"');
    expect(titles()).toEqual(['Reatom leak', 'Reatom docs']);
    expect(text('loading')).toBe('');
    expect(outcomes()[0]).toBe('resolved');
  });

  it('aborts the request in flight when the filters change, and never shows its answer', async () => {
    await openSearch();
    await type('react');
    await wait(SEARCH_DEBOUNCE_MS);
    expect(calls).toHaveLength(1);
    const first = calls[0];
    expect(first?.signal?.aborted).toBe(false);

    await type('reatom');
    expect(first?.signal?.aborted).toBe(true);
    // The superseded server answers anyway: nobody listens.
    first?.answer(200, page(1, 'React (stale)'));
    await settle();
    expect(titles()).toEqual([]);

    await wait(SEARCH_DEBOUNCE_MS);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.url.searchParams.get('q')).toBe('reatom state:open');
    calls[1]?.answer(200, page(1, 'Reatom (fresh)'));
    await settle();

    expect(titles()).toEqual(['Reatom (fresh)']);
    expect(outcomes().slice(0, 2)).toEqual(['resolved', 'abortedInFlight']);
    expect(text('journal-tally')).toBe(
      '2 recherche(s) · 0 annulée(s) pendant la pause · 1 annulée(s) en vol',
    );
  });

  it('a filter change restarts the search like a keystroke', async () => {
    await openSearch();
    await type('leak');
    await wait(SEARCH_DEBOUNCE_MS);
    calls[0]?.answer(200, page(1, 'Leak'));
    await settle();

    const label = [
      ...element.querySelectorAll<HTMLInputElement>(
        'input[data-craft-name="issueLabel"]',
      ),
    ].find((input) => input.value === 'bug');
    label?.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    await wait(SEARCH_DEBOUNCE_MS);

    expect(calls).toHaveLength(2);
    expect(calls[1]?.url.searchParams.get('q')).toBe(
      'leak state:open label:"bug"',
    );
  });

  it('prints GitHub’s error and searches again on the next keystroke', async () => {
    await openSearch();
    await type('leak');
    await wait(SEARCH_DEBOUNCE_MS);
    calls[0]?.answer(403, { message: 'API rate limit exceeded' });
    await settle();
    expect(text('error')).toBe('Error: API rate limit exceeded');
    expect(outcomes()[0]).toBe('failed');

    await type('leaks');
    await wait(SEARCH_DEBOUNCE_MS);
    calls[1]?.answer(200, page(1, 'Leaks'));
    await settle();
    expect(text('error')).toBe('');
    expect(titles()).toEqual(['Leaks']);
  });

  it('pages through the results; a new page size goes back to page 1', async () => {
    await openSearch();
    await type('leak');
    await wait(SEARCH_DEBOUNCE_MS);
    calls[0]?.answer(200, page(25, 'A', 'B'));
    await settle();
    expect(text('range')).toBe('Showing 1-10 of 25 results');
    expect(text('page')).toBe('Page 1 / 3');

    await click('nextPage');
    await wait(SEARCH_DEBOUNCE_MS);
    expect(calls[1]?.url.searchParams.get('page')).toBe('2');
    calls[1]?.answer(200, page(25, 'C'));
    await settle();
    expect(text('range')).toBe('Showing 11-20 of 25 results');

    const perPage = query('#issue-per-page');
    if (perPage instanceof HTMLSelectElement) {
      perPage.value = '20';
      perPage.dispatchEvent(new Event('change', { bubbles: true }));
    }
    await settle();
    await wait(SEARCH_DEBOUNCE_MS);
    expect(calls[2]?.url.searchParams.get('page')).toBe('1');
    expect(calls[2]?.url.searchParams.get('per_page')).toBe('20');
  });

  it('opens an issue and comes back to the same results without searching again', async () => {
    await openSearch();
    await type('leak');
    await wait(SEARCH_DEBOUNCE_MS);
    calls[0]?.answer(200, page(2, 'First leak', 'Second leak'));
    await settle();

    const second = [
      ...element.querySelectorAll<HTMLElement>(
        'button[data-craft-name="openIssue"]',
      ),
    ][1];
    second?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    expect(
      query('[data-testid="issue-detail"] h2, [data-testid="issue-detail"] h3')
        ?.textContent,
    ).toBe('Second leak');
    expect(text('issue-facts')).toContain('Issue #2 · reatom/reatom');

    await click('backToSearch');
    await wait(SEARCH_DEBOUNCE_MS);
    expect(titles()).toEqual(['First leak', 'Second leak']);
    expect(calls).toHaveLength(1);
  });
});
