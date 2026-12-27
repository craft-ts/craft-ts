// @vitest-environment jsdom
import {
  craftAppConfig,
  craftSignal,
  state,
  withProviders,
} from '@craft-ts/core';
import {
  ɵcaptureCraftReplayTarget,
  ɵresolveCraftReplayTarget,
} from '@craft-ts/core/internal';
import {
  craftDevToolsHook,
  provideCraftDevToolsHook,
} from '@craft-ts/core/devtools';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bootstrapCraft,
  craftComponent,
  forNode,
  hydrateCraft,
  provideCraftRootComponent,
  renderCraft,
  table,
  tbody,
  td,
  tr,
  type Input,
} from '../index';
import { callProps, craftGenericComponent } from './generic-component';

interface User {
  readonly id: string;
  readonly name: string;
}

const Table = craftGenericComponent(
  'UserTable',
  function* <T extends { readonly id: string }>(inputs: {
    readonly rows: Input<readonly T[]>;
    readonly label: Input<(row: T) => string>;
  }) {
    const selected = yield* state('selected', '');
    return table(
      tbody(
        forNode(inputs.rows, { track: (row) => row.id }, (row) =>
          tr(
            td({ class: selected }, function* () {
              return (yield* inputs.label())(yield* row());
            }),
          ),
        ),
      ),
    );
  },
  callProps,
);

const rows = craftSignal<readonly User[]>([]);
const App = craftComponent('UserTableApp', () =>
  Table({
    rows: function* () {
      return rows();
    },
    label: function* () {
      return (row: User) => row.name;
    },
  }),
);

const users: readonly User[] = [
  { id: 'a', name: 'Ada' },
  { id: 'b', name: 'Bob' },
];
const cells = (host: ParentNode) =>
  [...host.querySelectorAll('td')].map((cell) => cell.textContent);

describe('a generic component at run time', () => {
  let destroy: (() => void) | undefined;

  afterEach(() => {
    destroy?.();
    destroy = undefined;
    document.body.replaceChildren();
  });

  const mount = () => {
    const host = document.createElement('craft-root');
    document.body.append(host);
    const app = bootstrapCraft({
      mode: 'development',
      config: craftAppConfig().pipe(
        withProviders(() => [
          provideCraftDevToolsHook(),
          provideCraftRootComponent(App),
        ]),
      ),
    });
    destroy = () => {
      app.destroy();
      host.remove();
    };
    return host;
  };

  it('renders on the server and hydrates the same rows', async () => {
    rows.set(users);
    const config = { providers: [provideCraftRootComponent(App)] };
    const { html } = await renderCraft({ config });
    const host = new DOMParser()
      .parseFromString(html, 'text/html')
      .querySelector<HTMLElement>('craft-root');
    if (!host) throw new Error('the server render has no craft-root');
    expect(cells(host)).toEqual(['Ada', 'Bob']);
    document.body.append(document.adoptNode(host));
    const serverCell = host.querySelector('td');

    const app = hydrateCraft({ config, host });
    destroy = () => app.destroy();

    expect(app.mismatches).toEqual([]);
    expect(host.querySelector('td')).toBe(serverCell);
    rows.set([...users, { id: 'c', name: 'Cy' }]);
    await vi.waitFor(() => expect(cells(host)).toEqual(['Ada', 'Bob', 'Cy']));
  });

  it('gives its name to the devtools as the owner of its primitives', () => {
    rows.set(users);
    mount();

    const selected = craftDevToolsHook()
      ?.inspect()
      .primitives.find((primitive) => primitive.name === 'selected');

    expect(selected?.hostTags).toContainEqual(
      expect.stringMatching(/^component:UserTable#\d+$/),
    );
  });

  it('gives a replay the same address for a cell in another run', () => {
    rows.set(users);
    const recorded = mount().querySelectorAll('td')[1]!;
    const target = ɵcaptureCraftReplayTarget(recorded);
    expect(target).toBeDefined();
    destroy?.();

    const replayed = mount().querySelectorAll('td')[1]!;

    expect(replayed).not.toBe(recorded);
    expect(ɵresolveCraftReplayTarget(target!)).toEqual({
      status: 'resolved',
      element: replayed,
    });
  });
});
