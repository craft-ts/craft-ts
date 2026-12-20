import {
  button,
  craftComponent,
  div,
  li,
  p,
  asyncStateNode,
  pendingNode,
  section,
  span,
  ul,
  heading,
} from '@craft-ts/component';
import {
  withProviders,
  craftService,
  craftComputed,
  craftSleep,
  query,
} from '@craft-ts/core';
import { pendingDemo } from './component-demos.style';
import { buttonUi } from '@craft-ts/ui/style';

interface DemoUser {
  readonly id: number;
  readonly name: string;
  readonly team: string;
}

const USERS: readonly DemoUser[] = [
  { id: 1, name: 'Ada Lovelace', team: 'Analytics' },
  { id: 2, name: 'Grace Hopper', team: 'Compilers' },
  { id: 3, name: 'Katherine Johnson', team: 'Trajectories' },
];

/**
 * `settledValue` + `asyncStateNode` — type-safe suspension.
 *
 * The template never sees `undefined`: `settledState()` hands back a resolved
 * value, and the loading state belongs to the `asyncStateNode`. Removing the
 * node below is a **compile error**, not an `undefined` leaking into the
 * render.
 */
export const { PendingNodeDemoView, providePendingNodeDemoView } = craftService(
  { name: 'pendingNodeDemoView', providedIn: 'toProvide' },
  function* () {
    const users = yield* query(
      'usersComponentPendingNodeDemo',
      {
        method: (_: undefined) => undefined,
        // `preservePreviousValue: false` clears the value on every reload, so the
        // boundary shows again on each click. Without it a reload keeps the
        // previous value and does not suspend at all (stale-while-revalidate).
        preservePreviousValue: () => false,
        loader: function* () {
          yield* craftSleep(900);
          return { items: USERS };
        },
      },
      function* ({ settledState }) {
        yield* craftComputed('teams', function* () {
          const list = yield* settledState();
          return [...new Set(list.items.map((user) => user.team))]
            .sort()
            .join(' · ');
        });
        yield* craftComputed('total', function* () {
          const list = yield* settledState();
          return `${list.items.length} people`;
        });
      },
    );

    yield* users.call(undefined); // trigger first call
  },
);

export const pendingNodeDemo = craftComponent('pendingNodeDemo', () =>
  section({ class: pendingDemo.page }, [
    heading('settledValue + pendingNode'),
    p(
      'The template reads an always-resolved value; the asyncStateNode owns the loading state.',
    ),
    button(
      'reload',
      {
        type: 'button',
        class: buttonUi.root,
        'data-variant': 'secondary',
        // A new call, not a reload: with `preservePreviousValue: false` it
        // clears the value, so the boundary shows again.
        click: function* () {
          yield* PendingNodeDemoView.usersComponentPendingNodeDemo.call(
            undefined,
          );
        },
      },
      'Reload',
    ),
    div({ class: pendingDemo.statusSlot }, [
      asyncStateNode(PendingNodeDemoView.usersComponentPendingNodeDemo, {
        idle: () => [], // The service calls users immediately on initialization.
        reloading: () => p('Refreshing teams…'),
        loading: () => p({ class: pendingDemo.skeleton }, 'Loading teams…'),
      }),
    ]),
    div([
      ul({ class: pendingDemo.list }, [
        li([
          'Teams: ',
          span(PendingNodeDemoView.usersComponentPendingNodeDemo.teams),
        ]),
        li(
          { class: pendingDemo.count },
          PendingNodeDemoView.usersComponentPendingNodeDemo.total,
        ),
      ]),
    ]).pipe(
      // One boundary detaches both computeds while users loads. The node above
      // answers every state. Remove it and `craftComponent(...)` refuses to
      // compile, naming the "users" source.
      pendingNode(),
    ),
  ]),
).pipe(withProviders(() => [providePendingNodeDemoView()]));

export default pendingNodeDemo;
