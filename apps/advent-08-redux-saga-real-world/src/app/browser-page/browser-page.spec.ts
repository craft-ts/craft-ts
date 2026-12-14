// @vitest-environment jsdom
import {
  craftComponent,
  headingRoot,
  mountCraftComponent,
} from '@craft-ts/component';
import {
  CraftInjector,
  provideCraftRouter,
  provideCraftSecurityPolicy,
} from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserPage } from './browser-page';
import { AVATAR_ORIGINS } from '../avatar-origins';
import { PAGE_SIZE } from './github';

/** What the fake GitHub knows. A path it does not know is a 404. */
const repoJson = (owner: string, name: string, description: string | null) => ({
  full_name: `${owner}/${name}`,
  name,
  description,
  owner: {
    login: owner,
    avatar_url: `https://avatars.githubusercontent.com/${owner}`,
  },
});
const stub = (login: string) => ({
  login,
  avatar_url: `https://avatars.githubusercontent.com/${login}`,
});
const profile = (login: string, name: string) => ({ ...stub(login), name });

const filler = (count: number, offset = 0) =>
  Array.from({ length: count }, (_, index) =>
    repoJson('org', `lib-${offset + index}`, `Library ${offset + index}`),
  );

const SERVER: Readonly<Record<string, unknown>> = {
  'users/gaearon': profile('gaearon', 'Dan Abramov'),
  'users/gaearon/starred?page=1': [
    repoJson('facebook', 'react', 'A UI library'),
    ...filler(PAGE_SIZE - 1),
  ],
  'users/gaearon/starred?page=2': filler(3, PAGE_SIZE),
  'repos/facebook/react/contributors?page=1': [
    stub('acdlite'),
    stub('gaearon'),
    ...Array.from({ length: PAGE_SIZE - 2 }, (_, index) =>
      stub(`dev-${index}`),
    ),
  ],
  'users/acdlite': profile('acdlite', 'Andrew Clark'),
  'users/acdlite/starred?page=1': [repoJson('acdlite', 'recompose', 'HOCs')],
  'users/nobody-here/starred?page=1': [],
  'users/lonely': profile('lonely', 'Lonely'),
  'users/lonely/starred?page=1': [],
};

let element: HTMLElement;
let mounted: { destroy(): void } | undefined;
/** Every path the page asked for, in order. */
let requests: string[];
let offline: boolean;
/** The signal of every request to a place that never answers (`slow`). */
let hung: AbortSignal[];

beforeEach(() => {
  CraftTestBed.resetTestingModule();
  window.history.replaceState(null, '', '/');
  requests = [];
  offline = false;
  hung = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string, init?: RequestInit) => {
      const url = new URL(input);
      const path = `${url.pathname.slice(1)}${url.search ? `?page=${url.searchParams.get('page')}` : ''}`;
      requests.push(path);
      if (path.startsWith('users/slow')) {
        const signal = init?.signal;
        if (signal) hung.push(signal);
        return new Promise<Response>((_resolve, reject) => {
          signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        });
      }
      const body = SERVER[path];
      if (offline || body === undefined) {
        return Promise.resolve(
          new Response(JSON.stringify({ message: 'Not Found' }), {
            status: 404,
          }),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify(body), { status: 200 }),
      );
    }),
  );
  CraftTestBed.configureTestingModule({
    providers: [
      provideCraftRouter([]),
      provideCraftSecurityPolicy({
        dom: { allowedResourceOrigins: AVATAR_ORIGINS },
      }),
    ],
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
  for (let round = 0; round < 20; round += 1) {
    await Promise.resolve();
    CraftTestBed.tick();
  }
}

const Host = craftComponent('Host', () => headingRoot([BrowserPage()]));

async function openBrowser() {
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
const rowTitles = () =>
  [
    ...element.querySelectorAll<HTMLElement>(
      '[data-testid="row"] button[data-craft-name="openRow"]',
    ),
  ].map((node) => (node.textContent ?? '').trim());
const profileTitle = () => text('profile').replace(/\s+/g, ' ');

async function explore(target: string) {
  const field = query('#explore-target');
  const form = query('form');
  expect(field).toBeTruthy();
  if (field instanceof HTMLInputElement) field.value = target;
  form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await settle();
}

async function click(name: string) {
  const target = query(`button[data-craft-name="${name}"]`);
  expect(target).toBeTruthy();
  target?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await settle();
}

async function open(title: string) {
  const button = [
    ...element.querySelectorAll<HTMLButtonElement>(
      'button[data-craft-name="openRow"]',
    ),
  ].find((node) => (node.textContent ?? '').trim() === title);
  expect(button).toBeTruthy();
  button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await settle();
}

describe('BrowserPage', () => {
  it('asks for nothing until a place is typed', async () => {
    await openBrowser();
    expect(text('headline')).toBe('Type a username or repo full name above.');
    expect(requests).toEqual([]);
  });

  it('a user page costs two requests, sent side by side: the profile and the first page of starred repos', async () => {
    await openBrowser();
    await explore('gaearon');

    expect([...requests].sort()).toEqual([
      'users/gaearon',
      'users/gaearon/starred?page=1',
    ]);
    expect(profileTitle()).toContain('gaearon');
    expect(profileTitle()).toContain('(Dan Abramov)');
    expect(rowTitles()).toHaveLength(PAGE_SIZE);
    expect(rowTitles()[0]).toBe('react');
    expect(text('cache-tally')).toBe(
      '2 request(s) · 3 user(s) and 10 repo(s) cached',
    );
    expect(window.location.search).toContain('target=gaearon');
  });

  it('"Load More" asks for the next page and keeps the first; the last page hides the button', async () => {
    await openBrowser();
    await explore('gaearon');
    expect(query('button[data-craft-name="loadMore"]')).toBeTruthy();

    await click('loadMore');
    expect(requests.at(-1)).toBe('users/gaearon/starred?page=2');
    expect(rowTitles()).toHaveLength(PAGE_SIZE + 3);
    expect(rowTitles()[0]).toBe('react');
    expect(query('button[data-craft-name="loadMore"]')).toBeNull();
  });

  it('a repo listed by a user page is already cached: only its contributors are fetched', async () => {
    await openBrowser();
    await explore('gaearon');
    requests.length = 0;

    await open('react');
    expect(requests).toEqual(['repos/facebook/react/contributors?page=1']);
    expect(profileTitle()).toContain('react');
    expect(profileTitle()).toContain('A UI library');
    expect(text('cache-note')).toBe(
      'The page and its list are in the cache: nothing to fetch.',
    );
    // The contributors are stubs: a login, an avatar, no name.
    expect(rowTitles()).toContain('acdlite');
  });

  it('a user known only as a stub is fetched; a complete one never again', async () => {
    await openBrowser();
    await explore('gaearon');
    await open('react');
    requests.length = 0;

    await open('acdlite');
    expect([...requests].sort()).toEqual([
      'users/acdlite',
      'users/acdlite/starred?page=1',
    ]);
    expect(profileTitle()).toContain('(Andrew Clark)');

    // Back to gaearon: profile and first page are cached, nothing is asked.
    requests.length = 0;
    await explore('gaearon');
    expect(requests).toEqual([]);
    expect(text('cache-note')).toBe(
      'The page and its list are in the cache: nothing to fetch.',
    );
    expect(rowTitles()).toHaveLength(PAGE_SIZE);
  });

  it('leaving a page aborts its requests on the wire (a saga fork would run on)', async () => {
    await openBrowser();
    await explore('slow');
    expect(hung).toHaveLength(2);
    expect(hung.every((signal) => !signal.aborted)).toBe(true);

    await explore('lonely');
    expect(hung.every((signal) => signal.aborted)).toBe(true);
    expect(text('list-empty')).toBe('Nothing here!');
    expect(text('cache-tally')).toContain('2 request(s)');
  });

  it('an empty list says "Nothing here!"', async () => {
    await openBrowser();
    await explore('lonely');
    expect(text('list-empty')).toBe('Nothing here!');
  });

  it('a refusal shows the red banner and the page message; "Dismiss" clears the banner only', async () => {
    await openBrowser();
    await explore('ghost');

    expect(text('error')).toContain('Not Found');
    expect(text('headline')).toBe('Couldn’t load ghost’s profile: Not Found');
    expect(query('[data-testid="list"]')).toBeNull();

    await click('dismissError');
    expect(query('[data-testid="error"]')).toBeNull();
    expect(text('headline')).toBe('Couldn’t load ghost’s profile: Not Found');
  });

  it('an address that is no login is a 404 without a request', async () => {
    await openBrowser();
    await explore('a/b/c');
    expect(text('headline')).toBe('404 Not Found: “a/b/c”');
    expect(requests).toEqual([]);
  });
});
