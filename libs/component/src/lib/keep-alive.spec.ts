// @vitest-environment jsdom
import {
  craftComputed,
  craftEffect,
  craftException,
  craftNodeDirective,
  craftService,
  craftSignal,
  CraftSyncTemplateFlush,
  DestroyRef,
  query,
  runInCraftContext,
  settled,
  withProviders,
  type CraftExceptionResult,
} from '@craft-ts/core';
import {
  ɵcaptureCraftReplayTarget,
  ɵcurrentReserve,
  ɵinject as inject,
  ɵinjectAppSnapshotRegistry,
  ɵresolveCraftReplayTarget,
} from '@craft-ts/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  asyncStateNode,
  button,
  catchNode,
  craftComponent,
  deferNode,
  div,
  forNode,
  hydrateCraft,
  ifNode,
  p,
  pendingNode,
  portalNode,
  provideCraftRootComponent,
  provideForScheduler,
  renderCraft,
  section,
  span,
  type CraftNodeChildren,
} from '../index';
import { slotted } from './async-slot.fixture';
import { renderCraftComponent } from './testing';

const KEEP = { keepAlive: true } as const;

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

/** A condition as the named form of `ifNode` takes it. */
const reading = (value: () => boolean) =>
  function* () {
    return value();
  };

let names = 0;
const unique = (name: string) => `${name}${++names}`;

type View = {
  readonly element: HTMLElement;
  readonly flush: () => Promise<void>;
  readonly destroy: () => void;
};

/** The testing renderer, without the dependency proof these views do not need. */
const render = renderCraftComponent as unknown as (
  component: unknown,
) => Promise<
  View & {
    readonly injector: Parameters<typeof runInCraftContext>[0];
  }
>;

const find = (id: string) => document.getElementById(id);

/** Every DOM write under `node`, attached to the document or not. */
function watchDom(node: Node) {
  const observer = new MutationObserver(() => undefined);
  observer.observe(node, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
  });
  return () => observer.takeRecords();
}

/** Two branches that log their effects, their bindings and their destruction. */
function branches() {
  const log: string[] = [];
  const on = craftSignal(true);
  const x = craftSignal(0);
  const y = craftSignal(0);
  const side = (tag: 'T' | 'F') =>
    craftComponent(unique(`Side${tag}`), function* () {
      inject(DestroyRef).onDestroy(() => log.push(`destroy ${tag}`));
      yield* craftEffect('watchX', () => {
        log.push(`${tag} effect x=${x()}`);
      });
      yield* craftEffect('watchY', () => {
        log.push(`${tag} effect y=${y()}`);
      });
      return div({ id: tag }, [
        span(() => {
          log.push(`${tag} text x=${x()}`);
          return String(x());
        }),
        span(() => {
          log.push(`${tag} text y=${y()}`);
          return String(y());
        }),
      ]);
    });
  return { log, on, x, y, True: side('T'), False: side('F') };
}

describe('keepAlive on ifNode', () => {
  async function mountBranches(options: typeof KEEP | undefined) {
    const world = branches();
    const { on, True, False } = world;
    const Root = craftComponent(unique('Root'), () =>
      div(
        ifNode(
          'on',
          reading(on),
          () => True({}),
          () => False({}),
          options,
        ),
      ),
    );
    const view = await render(Root);
    document.body.append(view.element);
    return { ...world, view };
  }

  it('takes the branch it leaves out of the document and brings the same nodes back', async () => {
    const { on, view } = await mountBranches(KEEP);
    const whenTrue = find('T');

    on.set(false);
    expect(whenTrue?.isConnected).toBe(false);
    expect(whenTrue?.textContent).toBe('00');
    const whenFalse = find('F');
    expect(whenFalse).not.toBeNull();

    on.set(true);
    expect(find('T')).toBe(whenTrue);
    expect(whenFalse?.isConnected).toBe(false);

    on.set(false);
    expect(find('F')).toBe(whenFalse);
    view.destroy();
  });

  it('runs nothing and writes nothing in a held branch', async () => {
    const { on, x, y, log, view } = await mountBranches(KEEP);
    const whenTrue = find('T') as HTMLElement;
    on.set(false);
    const written = watchDom(whenTrue);
    log.length = 0;

    x.set(1);
    x.set(2);
    y.set(1);
    await view.flush();

    expect(log.filter((line) => line.startsWith('T'))).toEqual([]);
    expect(whenTrue.textContent).toBe('00');
    expect(written()).toEqual([]);
    view.destroy();
  });

  it('runs on return only what a change reached, in creation order', async () => {
    const { on, x, log, view } = await mountBranches(KEEP);
    on.set(false);
    x.set(1);
    x.set(2);
    log.length = 0;

    on.set(true);

    expect(log).toEqual(['T effect x=2', 'T text x=2']);
    expect(find('T')?.textContent).toBe('20');
    log.length = 0;
    x.set(3);
    expect(log).toEqual(['T effect x=3', 'T text x=3']);
    view.destroy();
  });

  it('destroys a held branch with its parent, not before', async () => {
    const { on, x, log, view } = await mountBranches(KEEP);
    on.set(false);
    on.set(true);
    on.set(false);
    expect(log.filter((line) => line.startsWith('destroy'))).toEqual([]);

    view.destroy();

    expect(log.filter((line) => line.startsWith('destroy')).sort()).toEqual([
      'destroy F',
      'destroy T',
    ]);
    log.length = 0;
    x.set(9);
    expect(log).toEqual([]);
  });

  it('keeps nothing without the option', async () => {
    const { on, log, view } = await mountBranches(undefined);
    const whenTrue = find('T');
    on.set(false);
    expect(log).toContain('destroy T');
    on.set(true);
    expect(find('T')).not.toBe(whenTrue);
    view.destroy();
  });

  it('opens no reserve without the option', async () => {
    const reserves: unknown[] = [];
    const on = craftSignal(true);
    const Probe = craftComponent(unique('Probe'), function* () {
      reserves.push(ɵcurrentReserve());
      yield* craftEffect('probe', () => {
        reserves.push(ɵcurrentReserve());
      });
      return span('probe');
    });
    const Root = craftComponent(unique('Root'), () =>
      div([
        ifNode('on', reading(on), () => Probe({})),
        forNode([1], { track: (value) => value }, () => Probe({})),
      ]),
    );

    const view = await render(Root);

    expect(reserves).toEqual([undefined, undefined, undefined, undefined]);
    view.destroy();
  });

  it('follows an option that the parent turns on and off', async () => {
    const on = craftSignal(true);
    const keep = craftSignal(false);
    const Root = craftComponent(unique('Root'), () =>
      div(
        ifNode('on', reading(on), () => span({ id: 'T' }, 'T'), {
          keepAlive: keep(),
        }),
      ),
    );
    const view = await render(Root);
    document.body.append(view.element);
    const roundTrip = () => {
      const before = find('T');
      on.set(false);
      on.set(true);
      return find('T') === before;
    };
    expect(roundTrip()).toBe(false);
    keep.set(true);
    await view.flush();
    expect(roundTrip()).toBe(true);
    keep.set(false);
    await view.flush();
    expect(roundTrip()).toBe(false);
    view.destroy();
  });

  it('accepts the option without a false branch', async () => {
    const on = craftSignal(true);
    const Root = craftComponent(unique('Root'), () =>
      div(ifNode('on', reading(on), () => span({ id: 'only' }, 'only'), KEEP)),
    );
    const view = await render(Root);
    document.body.append(view.element);
    const only = find('only');

    on.set(false);
    expect(view.element.textContent).toBe('');
    on.set(true);
    expect(find('only')).toBe(only);
    view.destroy();
  });

  it('follows the parent template while a branch is held, and drops a branch that is gone', async () => {
    const on = craftSignal(true);
    const label = craftSignal('a');
    const withFalse = craftSignal(true);
    const log: string[] = [];
    const False = craftComponent(unique('Gone'), () => {
      inject(DestroyRef).onDestroy(() => log.push('destroy F'));
      return span({ id: 'F' }, 'F');
    });
    const Root = craftComponent(unique('Root'), () => {
      const current = label();
      return div(
        ifNode(
          'on',
          reading(on),
          () => span({ id: 'T' }, `T${current}`),
          withFalse() ? () => False({}) : undefined,
          KEEP,
        ),
      );
    });
    const view = await render(Root);
    document.body.append(view.element);
    const whenTrue = find('T');

    on.set(false);
    label.set('b');
    await view.flush();
    expect(whenTrue?.textContent).toBe('Ta');
    on.set(true);
    expect(find('T')).toBe(whenTrue);
    expect(whenTrue?.textContent).toBe('Tb');

    // Removed while held.
    withFalse.set(false);
    await view.flush();
    expect(log).toEqual(['destroy F']);
    on.set(false);
    expect(view.element.textContent).toBe('');

    // Given back while the false side is the shown one.
    withFalse.set(true);
    await view.flush();
    expect(view.element.textContent).toBe('F');
    // Removed while shown: the other branch must still be placed correctly.
    withFalse.set(false);
    await view.flush();
    expect(log).toEqual(['destroy F', 'destroy F']);
    expect(view.element.textContent).toBe('');
    on.set(true);
    expect(view.element.textContent).toBe('Tb');
    view.destroy();
  });

  it('keeps a held child held when its parent wakes, and freezes it with its parent', async () => {
    const log: string[] = [];
    const outer = craftSignal(true);
    const inner = craftSignal(true);
    const x = craftSignal(0);
    const rows = craftSignal([1]);
    const Root = craftComponent(unique('Root'), () =>
      div(
        ifNode(
          'outer',
          reading(outer),
          () =>
            div({ id: 'box' }, [
              ifNode(
                'inner',
                reading(inner),
                () =>
                  span({ id: 'inner' }, () => {
                    log.push(`inner ${x()}`);
                    return String(x());
                  }),
                KEEP,
              ),
              forNode(
                () => rows(),
                { track: (value) => value, keepAlive: true },
                () =>
                  span({ id: 'row' }, () => {
                    log.push(`row ${x()}`);
                    return String(x());
                  }),
              ),
            ]),
          KEEP,
        ),
      ),
    );
    const view = await render(Root);
    document.body.append(view.element);
    const child = find('inner');
    const row = find('row');

    // The parent is held: its children, a list included, are held with it.
    outer.set(false);
    log.length = 0;
    x.set(1);
    rows.set([]);
    inner.set(false);
    expect(log).toEqual([]);
    expect(row?.parentElement?.id).toBe('box');

    // The parent wakes: the child and the row left while it was held.
    outer.set(true);
    expect(log).toEqual([]);
    expect(child?.isConnected).toBe(false);
    expect(row?.isConnected).toBe(false);

    // A child held on its own stays held through the parent's round trip.
    outer.set(false);
    outer.set(true);
    x.set(2);
    expect(log).toEqual([]);

    inner.set(true);
    rows.set([1]);
    expect(find('inner')).toBe(child);
    expect(find('row')).toBe(row);
    expect(log).toEqual(['inner 2', 'row 2']);
    view.destroy();
  });

  it('takes the portal content of a held branch out, and puts it back', async () => {
    const on = craftSignal(true);
    const x = craftSignal(0);
    const Root = craftComponent(unique('Root'), () =>
      div(
        ifNode(
          'on',
          reading(on),
          () =>
            div([
              portalNode(
                'body',
                span({ id: 'pop' }, () => String(x())),
              ),
            ]),
          KEEP,
        ),
      ),
    );
    const view = await render(Root);
    document.body.append(view.element);
    const pop = find('pop');
    expect(pop?.parentElement).toBe(document.body);

    on.set(false);
    expect(pop?.isConnected).toBe(false);
    x.set(1);
    expect(pop?.textContent).toBe('0');

    on.set(true);
    expect(find('pop')).toBe(pop);
    expect(pop?.parentElement).toBe(document.body);
    expect(pop?.textContent).toBe('1');

    on.set(false);
    view.destroy();
    expect(find('pop')).toBeNull();
    expect(pop?.parentNode).toBeNull();
  });

  it('releases the boundary around a held branch, and takes it back on return', async () => {
    vi.useFakeTimers();
    const on = craftSignal(true);
    const { PendingKept, providePendingKept } = craftService(
      { name: 'pendingKept', providedIn: 'toProvide' },
      function* () {
        const users = yield* query('users', {
          params: () => true as const,
          loader: async (): Promise<string> => {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            return 'Ada';
          },
        });
        yield* craftComputed('userName', function* () {
          return String(yield* settled(users));
        });
      },
    );
    const Root = craftComponent(unique('Root'), function* () {
      const { users, userName } = yield* PendingKept();
      return section([
        slotted(asyncStateNode(users, { loading: () => p('loading ') })),
        div([
          span('outside '),
          ifNode(
            'on',
            reading(on),
            () => span(userName),
            () => span('other'),
            KEEP,
          ),
        ]).pipe(pendingNode()),
      ]);
    }).pipe(withProviders(() => [providePendingKept()]));
    const view = await render(Root);
    expect(view.element.textContent).not.toContain('outside');

    on.set(false);
    await view.flush();
    expect(view.element.textContent).toContain('outside other');

    on.set(true);
    await view.flush();
    expect(view.element.textContent).not.toContain('outside');

    on.set(false);
    await view.flush();
    await vi.runAllTimersAsync();
    await view.flush();
    on.set(true);
    await view.flush();
    expect(view.element.textContent).toBe('outside Ada');
    view.destroy();
  });

  it('withdraws the fallback of a held branch, and shows it again on return', async () => {
    const on = craftSignal(true);
    const failing = craftSignal(true);
    const { FailingKept, provideFailingKept } = craftService(
      { name: 'failingKept', providedIn: 'toProvide' },
      function* () {
        const user = yield* query('user', {
          params: (): true | CraftExceptionResult<{ _tag: 'MISSING' }> =>
            failing() ? craftException({ _tag: 'MISSING' }) : true,
          loader: async (): Promise<string> => 'Ada',
        });
        yield* craftComputed('userName', function* () {
          return String(yield* settled(user));
        });
      },
    );
    const Root = craftComponent(unique('Root'), function* () {
      const { user, userName } = yield* FailingKept();
      return section([
        slotted(
          asyncStateNode(user, {
            loading: () => p('loading '),
            reloading: () => p('loading '),
          }),
        ),
        div(
          ifNode(
            'on',
            reading(on),
            () => span(userName),
            () => span('other'),
            KEEP,
          ),
        ).pipe(catchNode.exhaustive({ MISSING: () => p('fallback') })),
      ]);
    }).pipe(withProviders(() => [provideFailingKept()]));
    const view = await render(Root);
    await view.flush();
    expect(view.element.textContent).toContain('fallback');

    on.set(false);
    await view.flush();
    expect(view.element.textContent).toBe('other');

    on.set(true);
    await view.flush();
    expect(view.element.textContent).toContain('fallback');

    on.set(false);
    failing.set(false);
    await view.flush();
    on.set(true);
    await view.flush();
    expect(view.element.textContent).toBe('Ada');
    view.destroy();
  });

  it('releases the boundary for a held row, and takes it back with it', async () => {
    const rows = craftSignal(['a', 'b']);
    const { RowsKept, provideRowsKept } = craftService(
      { name: 'rowsKept', providedIn: 'toProvide' },
      function* () {
        const user = yield* query('user', {
          params: (): true | CraftExceptionResult<{ _tag: 'MISSING' }> =>
            craftException({ _tag: 'MISSING' }),
          loader: async (): Promise<string> => 'Ada',
        });
        yield* craftComputed('userName', function* () {
          return String(yield* settled(user));
        });
      },
    );
    const Root = craftComponent(unique('Root'), function* () {
      const { user, userName } = yield* RowsKept();
      return section([
        slotted(
          asyncStateNode(user, {
            loading: () => p('loading '),
            reloading: () => p('loading '),
          }),
        ),
        div(
          forNode(
            () => rows(),
            { track: (value) => value, keepAlive: true },
            (value) =>
              value().next().value === 'b'
                ? // Declared by the row: the portal content reports through it.
                  div(portalNode('body', span(userName)))
                : span({ id: 'ok' }, 'ok'),
          ),
        ).pipe(catchNode.exhaustive({ MISSING: () => p('fallback') })),
      ]);
    }).pipe(withProviders(() => [provideRowsKept()]));
    const view = await render(Root);
    await view.flush();
    expect(view.element.textContent).toContain('fallback');

    rows.set(['a']);
    await view.flush();
    expect(view.element.textContent).toBe('ok');

    rows.set(['a', 'b']);
    await view.flush();
    expect(view.element.textContent).toContain('fallback');
    view.destroy();
  });

  it('keeps a branch whose condition reloads', async () => {
    vi.useFakeTimers();
    const page = craftSignal(1);
    const log: string[] = [];
    const { ReloadKept, provideReloadKept } = craftService(
      { name: 'reloadKept', providedIn: 'toProvide' },
      function* () {
        yield* query('users', {
          params: () => page(),
          loader: async ({ params }) => {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            return params > 0;
          },
        });
      },
    );
    const Shown = craftComponent(unique('Shown'), () => {
      inject(DestroyRef).onDestroy(() => log.push('destroy'));
      return span({ id: 'shown' }, 'shown');
    });
    const Root = craftComponent(unique('Root'), function* () {
      const { users } = yield* ReloadKept();
      return div([
        slotted(
          asyncStateNode(users, {
            loading: () => p('loading'),
            reloading: () => p('loading'),
          }),
        ),
        ifNode('ready', users.settledValue, () => Shown({}), KEEP),
      ]);
    }).pipe(withProviders(() => [provideReloadKept()]));
    const view = await render(Root);
    await vi.runAllTimersAsync();
    await view.flush();
    document.body.append(view.element);
    const shown = find('shown');

    page.set(2);
    await view.flush();
    await vi.runAllTimersAsync();
    await view.flush();

    expect(log).toEqual([]);
    expect(find('shown')).toBe(shown);
    view.destroy();
    expect(log).toEqual(['destroy']);
  });

  it('forgets a branch whose first render threw', async () => {
    const on = craftSignal(true);
    let failures = 1;
    const Root = craftComponent(unique('Root'), () =>
      div(
        ifNode(
          'on',
          reading(on),
          () => span({ id: 'T' }, 'T'),
          () => {
            if (failures-- > 0) throw new Error('broken branch');
            return span({ id: 'F' }, 'F');
          },
          KEEP,
        ),
      ),
    );
    const view = await render(Root);
    document.body.append(view.element);
    const whenTrue = find('T');

    expect(() => on.set(false)).toThrow('broken branch');
    on.set(true);
    expect(find('T')).toBe(whenTrue);
    on.set(false);
    expect(view.element.textContent).toBe('F');
    view.destroy();
  });

  it('leaves nothing subscribed to the view around it once a row is destroyed', async () => {
    const on = craftSignal(true);
    const rows = craftSignal([0]);
    const portals = craftSignal(true);
    let around: ReturnType<typeof ɵcurrentReserve>;
    const Probe = craftComponent(unique('Probe'), () => {
      around = ɵcurrentReserve();
      return span('probe');
    });
    const Root = craftComponent(unique('Root'), () =>
      div(
        ifNode(
          'on',
          reading(on),
          () =>
            div([
              Probe({}),
              forNode(
                () => rows(),
                { track: (value) => value, keepAlive: { max: 1 } },
                () => span('row'),
              ),
              ifNode('portals', reading(portals), () =>
                div([portalNode('body', span('pop'))]),
              ),
            ]),
          KEEP,
        ),
      ).pipe(catchNode.exhaustive({})),
    );
    const view = await render(Root);
    const subscribed = () => around?.listeners?.size ?? 0;
    rows.set([1]);
    const before = subscribed();

    for (let row = 2; row < 8; row += 1) rows.set([row]);
    expect(subscribed()).toBe(before);
    portals.set(false);
    expect(subscribed()).toBeLessThan(before);
    view.destroy();
    expect(subscribed()).toBe(0);
  });

  it('renders the fallback outside the view that raised it', async () => {
    const on = craftSignal(true);
    const x = craftSignal(0);
    const { SharedFailure, provideSharedFailure } = craftService(
      { name: 'sharedFailure', providedIn: 'toProvide' },
      function* () {
        const user = yield* query('user', {
          params: (): true | CraftExceptionResult<{ _tag: 'MISSING' }> =>
            craftException({ _tag: 'MISSING' }),
          loader: async (): Promise<string> => 'Ada',
        });
        yield* craftComputed('userName', function* () {
          return String(yield* settled(user));
        });
      },
    );
    const Root = craftComponent(unique('Root'), function* () {
      const { user, userName } = yield* SharedFailure();
      return section([
        slotted(
          asyncStateNode(user, {
            loading: () => p('loading '),
            reloading: () => p('loading '),
          }),
        ),
        div([
          span(userName),
          ifNode('on', reading(on), () => span(userName), KEEP),
        ]).pipe(
          catchNode.exhaustive({
            MISSING: () => p({ id: 'fallback' }, () => `fallback ${x()}`),
          }),
        ),
      ]);
    }).pipe(withProviders(() => [provideSharedFailure()]));
    const view = await render(Root);
    document.body.append(view.element);
    await view.flush();

    // The branch reported last, from inside its reserve. It is held, and the
    // other reporter keeps the fallback up.
    on.set(false);
    x.set(1);
    await view.flush();
    expect(find('fallback')?.textContent).toBe('fallback 1');
    view.destroy();
  });

  it('holds a branch whose condition goes back to idle', async () => {
    vi.useFakeTimers();
    const page = craftSignal(1);
    const log: string[] = [];
    const { IdleKept, provideIdleKept } = craftService(
      { name: 'idleKept', providedIn: 'toProvide' },
      function* () {
        yield* query('users', {
          params: () => (page() > 0 ? page() : undefined),
          loader: async () => true,
        });
      },
    );
    const Shown = craftComponent(unique('Shown'), () => {
      inject(DestroyRef).onDestroy(() => log.push('destroy'));
      return span({ id: 'shown' }, 'shown');
    });
    const Root = craftComponent(unique('Root'), function* () {
      const { users } = yield* IdleKept();
      return div([
        slotted(
          asyncStateNode(users, {
            loading: () => p('loading'),
            reloading: () => p('loading'),
            idle: () => p('idle'),
          }),
        ),
        ifNode('ready', users.settledValue, () => Shown({}), KEEP),
      ]);
    }).pipe(withProviders(() => [provideIdleKept()]));
    const view = await render(Root);
    await vi.runAllTimersAsync();
    await view.flush();
    document.body.append(view.element);
    const shown = find('shown');
    expect(shown).not.toBeNull();

    page.set(0);
    await vi.runAllTimersAsync();
    await view.flush();
    expect(shown?.isConnected).toBe(false);

    page.set(2);
    await view.flush();
    await vi.runAllTimersAsync();
    await view.flush();

    expect(log).toEqual([]);
    expect(find('shown')).toBe(shown);
    view.destroy();
    expect(log).toEqual(['destroy']);
  });

  it('writes what a deferred block loaded only once its view is back', async () => {
    const on = craftSignal(true);
    let load: (value: string) => void = () => undefined;
    const loaded = new Promise<string>((resolve) => (load = resolve));
    const Root = craftComponent(unique('Root'), () =>
      div(
        ifNode(
          'on',
          reading(on),
          () =>
            div({ id: 'box' }, [
              deferNode(() => loaded, {
                trigger: 'immediate',
                loading: () => span('loading'),
                resolve: (value: string) => span(value),
              }),
            ]),
          KEEP,
        ),
      ),
    );
    const view = await render(Root);
    document.body.append(view.element);
    const box = find('box') as HTMLElement;
    expect(box.textContent).toBe('loading');

    on.set(false);
    const written = watchDom(box);
    load('done');
    await view.flush();
    expect(written()).toEqual([]);
    expect(box.textContent).toBe('loading');

    on.set(true);
    expect(box.textContent).toBe('done');
    view.destroy();
  });

  it('starts no deferred block inside a held view', async () => {
    vi.useFakeTimers();
    const on = craftSignal(true);
    const Root = craftComponent(unique('Root'), () =>
      div(
        ifNode(
          'on',
          reading(on),
          () =>
            div({ id: 'box' }, [
              deferNode(async (): Promise<string> => 'done', {
                trigger: 'idle',
                placeholder: () => span('placeholder'),
                loading: () => span('loading'),
                resolve: (value: string) => span(value),
              }),
            ]),
          KEEP,
        ),
      ),
    );
    const view = await render(Root);
    document.body.append(view.element);
    const box = find('box') as HTMLElement;
    on.set(false);
    const written = watchDom(box);

    await vi.runAllTimersAsync();
    await view.flush();

    expect(written()).toEqual([]);
    on.set(true);
    expect(box.textContent).toBe('done');
    view.destroy();
  });

  it('does not redraw a held component on a view-transition commit', async () => {
    const on = craftSignal(true);
    let label = 'a';
    let commit: () => void = () => undefined;
    const Composed = craftComponent(unique('Composed'), () =>
      span({ id: 'composed' }, label),
    ).pipe(catchNode.exhaustive({}));
    const Root = craftComponent(unique('Root'), function* () {
      commit = yield* CraftSyncTemplateFlush();
      return div(ifNode('on', reading(on), () => Composed({}), KEEP));
    });
    const view = await render(Root);
    document.body.append(view.element);
    const composed = find('composed');

    on.set(false);
    label = 'b';
    commit();
    commit();
    expect(composed?.textContent).toBe('a');

    on.set(true);
    expect(composed?.textContent).toBe('b');
    view.destroy();
  });

  it('keeps the effects of a held view listed, and its replay target unresolved', async () => {
    const on = craftSignal(true);
    const rows = craftSignal([1]);
    let registry: ReturnType<typeof ɵinjectAppSnapshotRegistry> | undefined;
    const Row = craftComponent(unique('Row'), function* () {
      yield* craftEffect('rowEffect', () => undefined);
      return button({ id: 'go' }, 'go');
    });
    const Root = craftComponent(unique('Root'), function* () {
      registry = ɵinjectAppSnapshotRegistry();
      return div([
        ifNode(
          'on',
          reading(on),
          () =>
            div(
              forNode(
                () => rows(),
                { track: (value) => value, keepAlive: { max: 1 } },
                () => Row({}),
              ),
            ),
          KEEP,
        ),
      ]);
    });
    const view = await render(Root);
    document.body.append(view.element);
    const listed = () => registry?.activeEffects().length ?? 0;
    const mounted = listed();
    const go = find('go') as HTMLElement;
    const target = ɵcaptureCraftReplayTarget(go);
    if (!target) throw new Error('no replay target');

    on.set(false);
    expect(listed()).toBe(mounted);
    expect(ɵresolveCraftReplayTarget(target).status).toBe('missing');

    on.set(true);
    expect(ɵresolveCraftReplayTarget(target)).toEqual({
      status: 'resolved',
      element: go,
    });

    rows.set([]);
    expect(listed()).toBe(mounted);
    rows.set([2]);
    rows.set([]);
    // Row 1 was evicted, row 2 is held: one row's effects, as at the start.
    expect(listed()).toBe(mounted);
    view.destroy();
    expect(listed()).toBe(0);
  });

  describe('a component that reads back what it wrote while it mounts', () => {
    /** Mounts `Panel` by a write, in a view made with the option. */
    async function mountByWrite(Panel: () => CraftNodeChildren) {
      const on = craftSignal(false);
      const Root = craftComponent(unique('Root'), () =>
        div(ifNode('on', reading(on), () => Panel(), KEEP)),
      );
      const view = await render(Root);
      try {
        on.set(true);
        return view.element.textContent;
      } finally {
        view.destroy();
      }
    }

    // The known limit the guide describes. The effects of such a view wait for
    // the end of the write that mounts it: the body reads `double` before
    // `sync` ran, and the write is stopped as a cycle. The same component is
    // stopped in the rows of a `forNode` without the option.
    it.fails('sees the value its effect keeps in step', async () => {
      const Panel = craftComponent(unique('Panel'), function* () {
        const source = craftSignal(0);
        const double = craftSignal(0);
        yield* craftEffect('sync', () => {
          double.set(source() * 2);
        });
        source.set(4);
        return span(`double is ${double()}`);
      });

      expect(await mountByWrite(() => Panel({}))).toBe('double is 8');
    });

    it('sees a derived value', async () => {
      const Panel = craftComponent(unique('Panel'), function* () {
        const source = craftSignal(0);
        const double = yield* craftComputed('double', function* () {
          return source() * 2;
        });
        source.set(4);
        return span(`double is ${yield* double()}`);
      });

      expect(await mountByWrite(() => Panel({}))).toBe('double is 8');
    });

    it('sees the value in a binding', async () => {
      const Panel = craftComponent(unique('Panel'), function* () {
        const source = craftSignal(0);
        const double = craftSignal(0);
        yield* craftEffect('sync', () => {
          double.set(source() * 2);
        });
        source.set(4);
        return span(() => `double is ${double()}`);
      });

      expect(await mountByWrite(() => Panel({}))).toBe('double is 8');
    });
  });
});

interface Item {
  readonly id: string;
  readonly label?: string;
}

/** A keyed list of rows that have a state of their own. */
async function mountList(
  keepAlive: boolean | { readonly max: number } | undefined,
  items: readonly Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
) {
  const log: string[] = [];
  const x = craftSignal(0);
  const list = craftSignal(items);
  const version = craftSignal(1);
  let creating = '';
  const Row = craftComponent(unique('Row'), function* () {
    const key = creating;
    const clicks = craftSignal(0);
    inject(DestroyRef).onDestroy(() => log.push(`destroy ${key}`));
    return button(
      { id: key, click: () => clicks.update((count) => count + 1) },
      () => {
        log.push(`run ${key}`);
        return `${key}${clicks()}:${x()}`;
      },
    );
  });
  const Root = craftComponent(unique('Root'), () => {
    const template = version();
    return div(
      forNode(
        () => list(),
        {
          track: (item) => item.id,
          empty: () => span('none'),
          keepAlive,
        },
        (item, index) => [
          (() => {
            const read = item().next().value;
            creating =
              typeof read === 'object' && read && 'id' in read
                ? String(read.id)
                : '';
            return Row({});
          })(),
          span(function* () {
            return `/${(yield* item()).label ?? ''}@${yield* index()}v${template} `;
          }),
        ],
      ),
    );
  });
  const view = await render(Root);
  document.body.append(view.element);
  return {
    log,
    x,
    list,
    version,
    view,
    row: (id: string) => find(id),
    text: () => view.element.textContent,
    destroyed: () => log.filter((line) => line.startsWith('destroy')),
  };
}

describe('keepAlive on forNode', () => {
  it('holds a row that leaves and brings the same instance back up to date', async () => {
    const { list, x, log, row, text, view, destroyed } = await mountList(true);
    const b = row('b') as HTMLElement;
    b.click();
    log.length = 0;

    list.set([{ id: 'a' }, { id: 'c' }]);
    const written = watchDom(b);
    x.set(1);

    expect(b.isConnected).toBe(false);
    expect(log).not.toContain('run b');
    expect(written()).toEqual([]);
    expect(destroyed()).toEqual([]);

    log.length = 0;
    list.set([{ id: 'c' }, { id: 'a' }, { id: 'b', label: 'new' }]);
    expect(row('b')).toBe(b);
    expect(log.filter((line) => line === 'run b')).toEqual(['run b']);
    expect(text()).toBe('c0:1/@0v1 a0:1/@1v1 b1:1/new@2v1 ');
    view.destroy();
  });

  it('runs nothing on return when nothing changed', async () => {
    const items = [{ id: 'a' }, { id: 'b' }];
    const { list, log, view } = await mountList(true, items);
    list.set([items[0]]);
    log.length = 0;
    list.set(items);
    expect(log).toEqual([]);
    view.destroy();
  });

  it('evicts the row held for the longest beyond its cap', async () => {
    const { list, row, view, destroyed } = await mountList({ max: 2 });
    const [a, b, c] = ['a', 'b', 'c'].map(row);

    list.set([{ id: 'c' }]);
    list.set([]);
    expect(destroyed()).toEqual(['destroy a']);

    list.set([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
    expect(row('a')).not.toBe(a);
    expect(row('b')).toBe(b);
    expect(row('c')).toBe(c);
    view.destroy();
  });

  it('does not evict a row that is coming back', async () => {
    const { list, row, view, destroyed } = await mountList({ max: 1 }, [
      { id: 'a' },
    ]);
    const a = row('a');
    list.set([{ id: 'b' }]);
    list.set([{ id: 'a' }]);
    expect(row('a')).toBe(a);
    expect(destroyed()).toEqual([]);
    view.destroy();
  });

  it('keeps a hundred rows by default', async () => {
    const items = Array.from({ length: 101 }, (_, at) => ({ id: `n${at}` }));
    const { list, view, destroyed } = await mountList(true, items);
    list.set([]);
    expect(destroyed()).toEqual(['destroy n0']);
    view.destroy();
  });

  it('keeps every row with an infinite cap, and none with a zero one', async () => {
    const items = Array.from({ length: 101 }, (_, at) => ({ id: `i${at}` }));
    const unbounded = await mountList({ max: Infinity }, items);
    unbounded.list.set([]);
    expect(unbounded.destroyed()).toEqual([]);
    unbounded.view.destroy();
    expect(unbounded.destroyed()).toHaveLength(101);
    document.body.replaceChildren();

    const none = await mountList({ max: 0 });
    none.list.set([]);
    expect(none.destroyed()).toHaveLength(3);
    none.view.destroy();
  });

  it('refuses a cap that is not a count', () => {
    for (const max of [-1, 1.5, Number.NaN]) {
      expect(() =>
        forNode([1], { track: (value) => value, keepAlive: { max } }, () =>
          span('row'),
        ),
      ).toThrow('keepAlive.max');
    }
  });

  it('holds the rows of an emptied list, and stays right when sorted', async () => {
    const { list, row, text, view, destroyed } = await mountList(true);
    const b = row('b');
    list.set([]);
    expect(text()).toBe('none');
    list.set([{ id: 'c' }, { id: 'b' }]);
    expect(row('b')).toBe(b);
    expect(text()).toBe('c0:0/@0v1 b0:0/@1v1 ');
    list.set([{ id: 'b' }, { id: 'a' }, { id: 'c' }]);
    expect(text()).toBe('b0:0/@0v1 a0:0/@1v1 c0:0/@2v1 ');
    expect(destroyed()).toEqual([]);
    view.destroy();
    expect(destroyed()).toHaveLength(3);
  });

  it('renders a held row with the template of its return', async () => {
    // The same item objects throughout: only the template changes.
    const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const { list, version, row, text, view } = await mountList(true, items);
    const b = row('b');
    list.set([items[0], items[2]]);
    version.set(2);
    await view.flush();
    list.set([items[0], items[1]]);
    expect(row('b')).toBe(b);
    expect(text()).toBe('a0:0/@0v2 b0:0/@1v2 ');

    // The same, when the template changes while the list is empty.
    list.set([]);
    version.set(3);
    await view.flush();
    list.set([items[1]]);
    expect(text()).toBe('b0:0/@0v3 ');
    view.destroy();
  });

  it('lets go of the rows beyond a cap that is lowered', async () => {
    const rows = craftSignal([1, 2, 3]);
    const max = craftSignal(3);
    const log: string[] = [];
    const Row = craftComponent(unique('Row'), () => {
      inject(DestroyRef).onDestroy(() => log.push('destroy'));
      return span('row');
    });
    const Root = craftComponent(unique('Root'), () =>
      div(
        forNode(
          () => rows(),
          { track: (value) => value, keepAlive: { max: max() } },
          () => Row({}),
        ),
      ),
    );
    const view = await render(Root);
    rows.set([]);
    expect(log).toEqual([]);
    max.set(1);
    await view.flush();
    expect(log).toHaveLength(2);
    max.set(0);
    await view.flush();
    expect(log).toHaveLength(3);
    view.destroy();
    expect(log).toHaveLength(3);
  });

  it('destroys the rows it held when the list itself goes', async () => {
    const { list, view, destroyed, x, log } = await mountList(true);
    list.set([{ id: 'a' }]);
    view.destroy();
    expect(destroyed().sort()).toEqual(['destroy a', 'destroy b', 'destroy c']);
    log.length = 0;
    x.set(5);
    expect(log).toEqual([]);
  });

  it('renders no scheduled row into a view held before its task ran', async () => {
    const tasks: (() => void)[] = [];
    const runTasks = () => tasks.splice(0).forEach((task) => task());
    const on = craftSignal(true);
    const rows = craftSignal(['a']);
    const Root = craftComponent(unique('Root'), () =>
      div(
        ifNode(
          'on',
          reading(on),
          () =>
            div({ id: 'box' }, [
              forNode(
                () => rows(),
                { track: (value) => value },
                (value) => span(value),
              ),
            ]),
          KEEP,
        ),
      ),
    ).pipe(
      withProviders(() => [
        provideForScheduler({
          schedule: (task) => {
            tasks.push(task);
            return {
              cancel: () => tasks.splice(tasks.indexOf(task), 1),
            };
          },
        }),
      ]),
    );
    const view = await render(Root);
    document.body.append(view.element);
    runTasks();
    const box = find('box') as HTMLElement;
    rows.set(['a', 'b']);
    on.set(false);
    const written = watchDom(box);

    runTasks();

    expect(written()).toEqual([]);
    expect(box.textContent).toBe('a');
    on.set(true);
    expect(box.textContent).toBe('ab');
    view.destroy();
  });

  it('gives no room in the reserve to a row that never rendered', async () => {
    const tasks: (() => void)[] = [];
    const runTasks = () => tasks.splice(0).forEach((task) => task());
    const rows = craftSignal(['a']);
    const Root = craftComponent(unique('Root'), () =>
      div(
        forNode(
          () => rows(),
          { track: (value) => value, keepAlive: { max: 1 } },
          () => span({ class: 'row' }, 'row'),
        ),
      ),
    ).pipe(
      withProviders(() => [
        provideForScheduler({
          schedule: (task) => {
            tasks.push(task);
            return { cancel: () => tasks.splice(tasks.indexOf(task), 1) };
          },
        }),
      ]),
    );
    const view = await render(Root);
    runTasks();
    const first = view.element.querySelector('.row');
    rows.set(['a', 'b']);
    rows.set([]);
    rows.set(['a']);
    runTasks();
    expect(view.element.querySelector('.row')).toBe(first);
    view.destroy();
  });

  it('holds the rows of a list whose source is not settled', async () => {
    vi.useFakeTimers();
    const page = craftSignal(1);
    const log: string[] = [];
    const { PagedKept, providePagedKept } = craftService(
      { name: 'pagedKept', providedIn: 'toProvide' },
      function* () {
        yield* query('users', {
          // No params: the query goes idle and its value is not settled.
          params: () => page() || undefined,
          loader: async () => {
            await new Promise((resolve) => setTimeout(resolve, 100));
            return ['a', 'b'];
          },
        });
      },
    );
    const Row = craftComponent(unique('Row'), () => {
      inject(DestroyRef).onDestroy(() => log.push('destroy'));
      return span({ class: 'row' }, 'row');
    });
    const Root = craftComponent(unique('Root'), function* () {
      const { users } = yield* PagedKept();
      return div([
        slotted(
          asyncStateNode(users, {
            loading: () => p('loading'),
            reloading: () => p('loading'),
            idle: () => p('idle'),
          }),
        ),
        forNode(
          users.settledValue,
          { track: (user) => user, keepAlive: true },
          () => Row({}),
        ),
      ]);
    }).pipe(withProviders(() => [providePagedKept()]));
    const view = await render(Root);
    const settle = async () => {
      await view.flush();
      await vi.runAllTimersAsync();
      await view.flush();
    };
    await settle();
    const rows = [...view.element.querySelectorAll('.row')];
    expect(rows).toHaveLength(2);

    page.set(0);
    await settle();
    expect(view.element.querySelectorAll('.row')).toHaveLength(0);
    expect(log).toEqual([]);

    page.set(2);
    await settle();
    const back = [...view.element.querySelectorAll('.row')];
    expect(back).toHaveLength(2);
    back.forEach((row, at) => expect(row).toBe(rows[at]));
    view.destroy();
    expect(log).toHaveLength(2);
  });

  it('renders held rows with the template given while the source was not settled', async () => {
    vi.useFakeTimers();
    const page = craftSignal(1);
    const label = craftSignal('v1');
    // The same item each time: only the template tells the two renders apart.
    const item = { id: 'a' };
    const { RelabelKept, provideRelabelKept } = craftService(
      { name: 'relabelKept', providedIn: 'toProvide' },
      function* () {
        yield* query('users', {
          params: () => page() || undefined,
          loader: async () => {
            await new Promise((resolve) => setTimeout(resolve, 100));
            return [item];
          },
        });
      },
    );
    const Root = craftComponent(unique('Root'), function* () {
      const { users } = yield* RelabelKept();
      const current = label();
      return div([
        slotted(
          asyncStateNode(users, {
            loading: () => p('loading'),
            reloading: () => p('loading'),
            idle: () => p('idle'),
          }),
        ),
        forNode(
          users.settledValue,
          { track: (user) => user.id, keepAlive: true },
          () => span({ class: 'row' }, current),
        ),
      ]);
    }).pipe(withProviders(() => [provideRelabelKept()]));
    const view = await render(Root);
    const settle = async () => {
      await view.flush();
      await vi.runAllTimersAsync();
      await view.flush();
    };
    const row = () => view.element.querySelector('.row');
    await settle();
    expect(row()?.textContent).toBe('v1');

    page.set(0);
    await settle();
    label.set('v2');
    await settle();
    page.set(2);
    await settle();

    expect(row()?.textContent).toBe('v2');
    view.destroy();
  });
});

// A kept view keeps its subscriptions while what guards it takes its own
// again: the guard is then behind it on the signal, and must still run first.
describe.each([false, true])(
  'what guards a view runs first (keepAlive: %s)',
  (keepAlive) => {
    type User = { name: string };

    function world() {
      const user = craftSignal<User | null>({ name: 'Ada' });
      const seen: (User | null)[] = [];
      const Watching = craftComponent(unique('Watching'), function* () {
        yield* craftEffect('watchUser', () => {
          seen.push(user());
        });
        return span('watching');
      });
      return { user, seen, Watching };
    }

    async function mount(root: unknown) {
      const view = await render(root);
      document.body.append(view.element);
      return view;
    }

    it('a binding of a branch does not read what the condition excludes', async () => {
      const { user } = world();
      const tab = craftSignal(true);
      const Root = craftComponent(unique('Root'), () =>
        div(
          ifNode(
            'on',
            reading(() => tab() && user() !== null),
            () => span(() => (user() as User).name),
            { keepAlive },
          ),
        ),
      );
      const view = await mount(Root);
      tab.set(false);
      tab.set(true);

      expect(() => user.set(null)).not.toThrow();
      expect(view.element.textContent).toBe('');
      view.destroy();
    });

    it('nor does an effect of a component in the branch', async () => {
      const { user, seen, Watching } = world();
      const tab = craftSignal(true);
      const Root = craftComponent(unique('Root'), () =>
        div(
          ifNode(
            'on',
            reading(() => tab() && user() !== null),
            () => Watching({}),
            { keepAlive },
          ),
        ),
      );
      const view = await mount(Root);
      tab.set(false);
      tab.set(true);
      user.set(null);

      expect(seen).not.toContain(null);
      view.destroy();
    });

    it('nor a row the source of the list is about to drop', async () => {
      const show = craftSignal(true);
      const data = craftSignal<Record<string, string>>({ a: 'A', b: 'B' });
      const Root = craftComponent(unique('Root'), () =>
        div(
          forNode(
            () => (show() ? Object.keys(data()) : []),
            { track: (key) => key, keepAlive },
            (key) =>
              span(function* () {
                return data()[yield* key()].toUpperCase();
              }),
          ),
        ),
      );
      const view = await mount(Root);
      show.set(false);
      show.set(true);

      expect(() => data.set({ a: 'A' })).not.toThrow();
      expect(view.element.textContent).toBe('A');
      view.destroy();
    });

    it('nor an effect under a plain ifNode nested in the view', async () => {
      const { user, seen, Watching } = world();
      const on = craftSignal(true);
      const other = craftSignal(1);
      const Root = craftComponent(unique('Root'), () =>
        div(
          ifNode(
            'on',
            reading(on),
            () =>
              div(
                ifNode(
                  'in',
                  reading(() => other() > 0 && user() !== null),
                  () => Watching({}),
                ),
              ),
            { keepAlive },
          ),
        ),
      );
      const view = await mount(Root);
      on.set(false);
      other.set(2);
      on.set(true);
      user.set(null);

      expect(seen).not.toContain(null);
      view.destroy();
    });

    // A component whose query reads what the guard around it excludes.
    function profiles() {
      const user = craftSignal<{ id: number } | null>({ id: 1 });
      const loaded: number[] = [];
      const Profile = craftComponent(unique('Profile'), function* () {
        yield* query('profile', {
          params: () => (user() as { id: number }).id,
          loader: async ({ params }) => {
            loaded.push(params);
            return params;
          },
        });
        return span('profile');
      });
      return { user, loaded, Profile };
    }

    it('nor the params of a query under a plain ifNode in the view', async () => {
      const { user, loaded, Profile } = profiles();
      const Root = craftComponent(unique('Root'), () =>
        div(
          ifNode(
            'on',
            reading(() => true),
            () =>
              div(
                ifNode(
                  'in',
                  reading(() => user() !== null),
                  () => Profile({}),
                ),
              ),
            { keepAlive },
          ),
        ),
      );
      const view = await mount(Root);
      await view.flush();

      expect(() => user.set(null)).not.toThrow();
      await view.flush();
      expect(loaded).toEqual([1]);
      view.destroy();
    });

    it('nor the params of a query of the branch that leaves', async () => {
      const { user, loaded, Profile } = profiles();
      const Root = craftComponent(unique('Root'), () =>
        div(
          ifNode(
            'on',
            reading(() => user() !== null),
            () => Profile({}),
            { keepAlive },
          ),
        ),
      );
      const view = await mount(Root);
      await view.flush();

      expect(() => user.set(null)).not.toThrow();
      user.set({ id: 2 });
      await view.flush();

      expect(loaded).toEqual([1, 2]);
      view.destroy();
    });

    it('nor the params of a query of a row whose key was deleted', async () => {
      const store = craftSignal<Record<string, { rev: number }>>({
        a: { rev: 1 },
        b: { rev: 1 },
      });
      const Row = craftComponent(
        unique('Row'),
        function* ({ rk }: { rk: () => Generator<never, string, unknown> }) {
          const key = yield* rk();
          yield* query('detail', {
            params: () => key + store()[key].rev,
            loader: async ({ params }) => params,
          });
          return span(key);
        },
      );
      const Root = craftComponent(unique('Root'), () =>
        div(
          forNode(
            () => Object.keys(store()),
            { track: (key) => key, keepAlive },
            (key) => Row({ rk: key }),
          ),
        ),
      );
      const view = await mount(Root);
      await view.flush();

      expect(() => store.set({ a: { rev: 1 } })).not.toThrow();
      expect(view.element.textContent).toBe('a');
      view.destroy();
    });

    // Without the option only the returning row is guarded: a row whose item
    // changes while shown renders again behind its own effects.
    it('nor one under a returning row whose item changed', async () => {
      const { user, seen, Watching } = world();
      const rows = craftSignal([{ id: 'a' }]);
      const Root = craftComponent(unique('Root'), () =>
        div(
          forNode(
            () => rows(),
            { track: (row) => row.id, keepAlive },
            () => div([user() === null ? span('none') : Watching({})]),
          ),
        ),
      );
      const view = await mount(Root);
      rows.set([]);
      rows.set([{ id: 'a' }]);
      user.set(null);

      expect(seen).not.toContain(null);
      expect(view.element.textContent).toBe('none');
      view.destroy();
    });
  },
);

describe('the data of a held view', () => {
  function tabs(identified: boolean) {
    const on = craftSignal(true);
    const page = craftSignal<number | null>(1);
    const loaded: number[] = [];
    const settle: (() => void)[] = [];
    const Pages = craftComponent(unique('Pages'), function* () {
      const config = {
        params: () => (page() as number).toString(),
        loader: ({ params }: { params: string }) => {
          loaded.push(Number(params));
          return new Promise<string>((resolve) =>
            settle.push(() => resolve(`page ${params}`)),
          );
        },
      };
      if (identified) {
        yield* query('pages', {
          ...config,
          identifier: (params: string) => params,
        });
      } else {
        const pages = yield* query('pages', config);
        return span(pages.status);
      }
      return span('pages');
    });
    const Root = craftComponent(unique('Root'), () =>
      div(
        ifNode(
          'on',
          reading(() => on() && page() !== null),
          () => Pages({}),
          KEEP,
        ),
      ),
    );
    return { on, page, loaded, settle, Root };
  }

  it.each([false, true])(
    'reads new params when it returns, not before (identified: %s)',
    async (identified) => {
      const { on, page, loaded, Root } = tabs(identified);
      const view = await render(Root);
      await view.flush();

      expect(() => page.set(null)).not.toThrow();
      page.set(2);
      await view.flush();
      expect(loaded).toEqual([1, 2]);

      on.set(false);
      page.set(3);
      await view.flush();
      expect(loaded).toEqual([1, 2]);

      on.set(true);
      await view.flush();
      expect(loaded).toEqual([1, 2, 3]);
      view.destroy();
    },
  );

  it('settles a load that was in flight when the view left', async () => {
    const { on, settle, Root } = tabs(false);
    const view = await render(Root);
    await view.flush();

    on.set(false);
    settle[0]?.();
    await view.flush();

    on.set(true);

    // Nothing is loaded again: the page that was asked for is there.
    expect(view.element.textContent).toBe('resolved');
    view.destroy();
  });
});

describe('keepAlive with server rendering', () => {
  function app(name: string, keep: boolean, first: boolean) {
    const on = craftSignal(first);
    const x = craftSignal(0);
    const rows = craftSignal([1, 2]);
    const options = keep ? KEEP : undefined;
    const App = craftComponent(name, () =>
      div([
        ifNode(
          'on',
          reading(on),
          () => span({ id: 'T' }, () => `T${x()}`),
          // Another tag, or patching alone would keep the node.
          () => p({ id: 'F' }, () => `F${x()}`),
          options,
        ),
        forNode(
          () => rows(),
          { track: (value) => value, keepAlive: keep },
          () => span({ class: 'row' }, 'r'),
        ),
      ]),
    );
    return {
      on,
      x,
      rows,
      config: { providers: [provideCraftRootComponent(App)] },
    };
  }

  it('renders the same HTML with and without the option', async () => {
    for (const first of [true, false]) {
      // Hydration keys carry the component name: the same one for both.
      const name = unique('Ssr');
      const kept = await renderCraft({
        config: app(name, true, first).config,
      });
      const plain = await renderCraft({
        config: app(name, false, first).config,
      });
      expect(kept.html).toBe(plain.html);
    }
  });

  it('hydrates, then holds the server nodes like any other', async () => {
    for (const first of [true, false]) {
      const { on, x, rows, config } = app(unique('Hydrated'), true, first);
      const { html } = await renderCraft({ config });
      const host = new DOMParser()
        .parseFromString(html, 'text/html')
        .querySelector('craft-root') as HTMLElement;
      document.body.append(document.adoptNode(host));
      const shownId = first ? '#T' : '#F';
      const server = host.querySelector(shownId) as HTMLElement;
      const row = host.querySelector('.row');

      const hydrated = hydrateCraft({ config, host });
      expect(hydrated.mismatches).toEqual([]);
      expect(host.querySelector(shownId)).toBe(server);

      on.set(!first);
      expect(host.textContent).toBe(`${first ? 'F' : 'T'}0rr`);
      x.set(1);
      on.set(first);
      expect(host.querySelector(shownId)).toBe(server);
      expect(server.textContent).toBe(`${first ? 'T' : 'F'}1`);
      rows.set([2]);
      rows.set([1, 2]);
      expect(host.querySelector('.row')).toBe(row);
      hydrated.destroy();
      host.remove();
    }
  });
});

describe('keepAlive and directives', () => {
  it('does not release a node directive of a held view', async () => {
    const released = vi.fn();
    const watched = craftNodeDirective('watched', [], () => released);
    const on = craftSignal(true);
    const Root = craftComponent(unique('Root'), () =>
      div(
        ifNode('on', reading(on), () => span('directive').pipe(watched), KEEP),
      ),
    );
    const view = await render(Root);
    on.set(false);
    expect(released).not.toHaveBeenCalled();
    view.destroy();
    expect(released).toHaveBeenCalledOnce();
  });
});
