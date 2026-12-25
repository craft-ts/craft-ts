// @vitest-environment jsdom
import { renderCraftComponent } from '@craft-ts/component/testing';
import { provideAsyncTimings } from '@craft-ts/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSnippetHarness } from '../../snippet-harness';
import { ui } from './async-state-node.style';

useSnippetHarness();

// #region idle
import {
  asyncStateNode,
  button,
  craftComponent,
  div,
  forNode,
  li,
  p,
  pendingNode,
  span,
  ul,
} from '@craft-ts/component';
import { asyncProcess, CraftHttpClient, query } from '@craft-ts/core';

const Search = craftComponent('Search', function* () {
  const search = yield* asyncProcess('search', {
    method: (term: string) => term, // idle until someone searches
    loader: function* ({ params: q }) {
      return yield* CraftHttpClient.get(({ response }) => ({
        url: `/api/users?q=${q}`,
        success: response<{ id: string; name: string }[]>(),
        exceptions: [],
      }));
    },
  });

  return div([
    button(
      'search-ada',
      {
        type: 'button',
        click: function* () {
          yield* search.method('ada');
        },
      },
      'Search Ada',
    ),
    div({ class: ui.status }, [
      asyncStateNode(search, {
        loading: () => p('Loading…'),
        reloading: () => p('Refreshing…'),
        idle: () => p('No search yet'),
        exception: { HttpError: () => p('The search failed') },
      }),
    ]),
    ul([
      forNode(
        search.settledValue,
        { track: (user) => user.id, empty: () => li('No users') },
        (user) =>
          li(function* () {
            return (yield* user()).name;
          }),
      ),
    ]),
  ]);
});
// #endregion idle

// #region mutation
import { insertReactOnMutation, mutation } from '@craft-ts/core';

const Users = craftComponent('Users', function* () {
  const save = yield* mutation('save', {
    method: (name: string) => name,
    loader: function* ({ params: name }) {
      return yield* CraftHttpClient.post(({ response }) => ({
        url: '/api/users',
        payload: { name },
        success: response<{ name: string }>(),
        exceptions: [],
      }));
    },
  });
  const users = yield* query(
    'users',
    {
      params: () => true,
      loader: function* () {
        return yield* CraftHttpClient.get(({ response }) => ({
          url: '/api/users/current',
          success: response<{ name: string }>(),
          exceptions: [],
        }));
      },
    },
    insertReactOnMutation(save, {
      update: ({ mutationValue }) => mutationValue,
    }),
  );

  return div([
    button(
      'save',
      {
        type: 'button',
        click: function* () {
          yield* save.mutate('Grace');
        },
      },
      'Save',
    ),
    div({ class: ui.status }, [
      asyncStateNode(save, {
        loading: () => p('Saving…'),
        exception: { HttpError: () => p('Not saved') },
      }),
      asyncStateNode(users, {
        loading: () => p('Fetching…'),
        reloading: () => p('Refreshing…'),
        exception: { HttpError: () => p('Not loaded') },
      }),
    ]),
    span(function* () {
      return (yield* users.settledValue()).name;
    }).pipe(pendingNode()),
  ]);
});
// #endregion mutation

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const options = { providers: [provideAsyncTimings({ after: 0, minimum: 0 })] };
const settle = () => new Promise((resolve) => setTimeout(resolve, 100));

describe('guide/components/async-state-node.md', () => {
  it('says it is idle until someone searches', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json([{ id: '1', name: 'Ada' }]),
    );
    const { element } = await renderCraftComponent(Search, options);
    await settle();
    expect(element.textContent).toBe('Search AdaNo search yet');

    element.querySelector('button')!.click();
    await settle();
    expect(element.textContent).toBe('Search AdaAda');
  });

  it('shows the write of a mutation the query reacts to', async () => {
    vi.stubGlobal('fetch', async (_url: unknown, init?: RequestInit) =>
      Response.json({ name: init?.method === 'POST' ? 'Grace' : 'Ada' }),
    );
    const { element } = await renderCraftComponent(Users, options);
    await settle();
    expect(element.textContent).toBe('SaveAda');

    element.querySelector('button')!.click();
    await settle();
    expect(element.textContent).toBe('SaveGrace');
  });
});
