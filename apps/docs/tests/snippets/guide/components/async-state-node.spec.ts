// @vitest-environment jsdom
import { expect, it } from 'vitest';
// The snippet drives the search from outside, as a store would.
// eslint-disable-next-line craft-ts/no-direct-craft-reactivity
import {
  craftException,
  craftSignal,
  provideAsyncTimings,
  query,
} from '@craft-ts/core';
import { renderCraftComponent } from '@craft-ts/component/testing';
import { asyncSlot, craftStyles, unit } from '@craft-ts/style';

import {
  asyncStateNode,
  craftComponent,
  div,
  forNode,
  header,
  li,
  p,
  ul,
} from '@craft-ts/component';

/** A loader that answers only when the test lets it. */
const waiting: Array<() => void> = [];
const answered = () => new Promise<void>((resolve) => waiting.push(resolve));
const release = () => waiting.splice(0).forEach((resolve) => resolve());

const search = craftSignal('Ada');
const loadUsers = async (name: string) => {
  await answered();
  return name === 'down'
    ? craftException({ _tag: 'USERS_DOWN' })
    : [{ id: 1, name }];
};

// #region async-state-node
const ui = craftStyles('users', {
  // The room the feedback takes, paid by the container.
  status: [asyncSlot.reserved({ block: unit.rem(1.5) })],
});

const Users = craftComponent('users', function* () {
  const users = yield* query('users', {
    params: () => search(),
    loader: async ({ params }) => loadUsers(params),
  });

  return div([
    header({ class: ui.status }, [
      asyncStateNode(users, {
        loading: () => p('Loading…'),
        reloading: () => p('Refreshing…'),
        exception: { USERS_DOWN: () => p('The service is down') },
      }),
    ]),
    ul([
      forNode(
        users.settledValue,
        { track: (u) => u.id, empty: () => li('No results') },
        (u) =>
          li(function* () {
            return (yield* u()).name;
          }),
      ),
    ]),
  ]);
});
// #endregion async-state-node

it('answers loading, then reloading with the previous value kept, then the exception', async () => {
  search.set('Ada');
  const { element, flush, destroy } = await renderCraftComponent(Users, {
    // The test shows the indicator at once instead of after the smart delay.
    providers: [provideAsyncTimings({ after: 0, minimum: 0 })],
  });
  try {
    // First load: the indicator, and an empty list.
    expect(element.textContent).toBe('Loading…');
    release();
    await flush();
    expect(element.textContent).toBe('Ada');

    // A new search refetches while the previous value stays visible.
    search.set('Grace');
    await flush();
    expect(element.textContent).toBe('Refreshing…Ada');
    release();
    await flush();
    expect(element.textContent).toBe('Grace');

    // The exception is answered by its code, where the node stands.
    search.set('down');
    await flush();
    release();
    await flush();
    expect(element.textContent).toContain('The service is down');
  } finally {
    destroy();
  }
});
