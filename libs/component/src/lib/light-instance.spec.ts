// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createComponentRegister,
  craftExpose,
  craftService,
  craftSignal,
  DestroyRef,
  HOST_TAG_LIST,
  provideComponentRegister,
  provideCraftTargetWrapper,
  provideTemplateTrace,
} from '@craft-ts/core';
import {
  ɵinject as inject,
  ɵinjectAppSnapshotRegistry,
} from '@craft-ts/core/internal';
import {
  CraftInjector,
  HostElementRef,
  runInCraftContext,
} from './host-runtime';
import {
  craftComponent,
  craftDirective,
  div,
  forNode,
  li,
  span,
  ul,
} from '../index';
import { renderCraftComponent } from './testing';

afterEach(() => document.body.replaceChildren());

type NativeLike = CraftInjector & {
  ɵonDestroy(callback: () => void): void;
};

const instanceInjector = () =>
  (inject(CraftInjector) as CraftInjector).ɵparent as NativeLike;

const register = () =>
  [provideComponentRegister(createComponentRegister())] as never;

const tagsOf = (injector: CraftInjector) =>
  injector.get(HOST_TAG_LIST).join(' > ');

describe('cleanup order of component injectors', () => {
  const journal: string[] = [];
  const injectors: Record<string, CraftInjector> = {};

  const watch = (name: string) => {
    const instance = instanceInjector();
    injectors[name] = instance;
    instance.ɵonDestroy(() => journal.push(`${name}:instance-callback`));
    inject(DestroyRef, { skipSelf: true }).onDestroy(() =>
      journal.push(`${name}:instance-ref`),
    );
    inject(DestroyRef).onDestroy(() => journal.push(`${name}:pass`));
  };

  const Leaf = craftComponent('OrderLeaf', function* () {
    watch('leaf');
    return span('leaf');
  });
  const Middle = craftComponent('OrderMiddle', function* () {
    watch('middle');
    return div([Leaf()]);
  });
  const Root = craftComponent('OrderRoot', function* () {
    watch('root');
    return div([Middle()]);
  });

  it('releases the rendered children first, then each injector', async () => {
    const view = await renderCraftComponent(Root);
    journal.length = 0;

    view.destroy();

    expect(journal).toEqual([
      'leaf:pass',
      'leaf:instance-ref',
      'leaf:instance-callback',
      'middle:pass',
      'middle:instance-ref',
      'middle:instance-callback',
      'root:pass',
      'root:instance-ref',
      'root:instance-callback',
    ]);
  });

  it('releases child injectors in creation order when an injector is destroyed', async () => {
    const view = await renderCraftComponent(Root);
    journal.length = 0;

    injectors['root'].destroy();

    expect(journal).toEqual([
      'root:pass',
      'middle:pass',
      'leaf:pass',
      'leaf:instance-ref',
      'leaf:instance-callback',
      'middle:instance-ref',
      'middle:instance-callback',
      'root:instance-ref',
      'root:instance-callback',
    ]);
    view.destroy();
  });

  it('releases only the run of the body when the body runs again', async () => {
    const tick = craftSignal(0);
    const released: string[] = [];
    const Rerun = craftComponent('OrderRerun', function* () {
      const run = tick();
      inject(DestroyRef).onDestroy(() => released.push(`pass:${run}`));
      if (run === 0) {
        inject(DestroyRef, { skipSelf: true }).onDestroy(() =>
          released.push('instance'),
        );
      }
      return span(String(run));
    });
    const view = await renderCraftComponent(Rerun);

    tick.set(1);
    expect(released).toEqual(['pass:0']);
    view.destroy();
    expect(released).toEqual(['pass:0', 'pass:1', 'instance']);
  });

  it('stops the render effect when the instance injector is destroyed', async () => {
    const tick = craftSignal(0);
    let runs = 0;
    let instance: CraftInjector | undefined;
    const Probe = craftComponent('OrderStop', function* () {
      instance = instanceInjector();
      runs += 1;
      return span(String(tick()));
    });
    const view = await renderCraftComponent(Probe);

    instance!.destroy();
    tick.set(1);

    expect(runs).toBe(1);
    view.destroy();
  });

  // The render effect stops after every callback of its injector. An
  // application cannot tell: an injector that is going away starts no new run.
  it.each(['view', 'injector'] as const)(
    'starts no new run of the body when a cleanup writes what it reads (%s destroyed)',
    async (released) => {
      const tick = craftSignal(0);
      const runs: number[] = [];
      const journal: string[] = [];
      let instance: NativeLike | undefined;
      const activeRenderEffects = () =>
        registry!
          .activeEffects()
          .filter(({ source }) => source === 'effect:component-render').length;
      let registry: ReturnType<typeof ɵinjectAppSnapshotRegistry> | undefined;
      const write = (name: string) => () => {
        tick.update((value) => value + 1);
        journal.push(`${name}:${activeRenderEffects()}`);
      };
      const Probe = craftComponent(`OrderWrite-${released}`, function* () {
        instance = instanceInjector();
        registry = ɵinjectAppSnapshotRegistry();
        runs.push(tick());
        inject(DestroyRef).onDestroy(write('pass'));
        inject(DestroyRef, { skipSelf: true }).onDestroy(write('instance'));
        return span(String(tick()));
      });
      const view = await renderCraftComponent(Probe);
      const text = document.body.textContent;
      const mounted = activeRenderEffects();
      // Registered once mounted, as an event handler or a service would.
      instance!.get(DestroyRef).onDestroy(write('late'));

      if (released === 'view') view.destroy();
      else instance!.destroy();

      const active = released === 'view' ? mounted - 1 : mounted;
      expect(journal).toEqual([
        `pass:${active}`,
        `instance:${active}`,
        `late:${active}`,
      ]);
      expect(tick()).toBe(3);
      expect(runs).toEqual([0]);
      if (released === 'injector') {
        expect(document.body.textContent).toBe(text);
        expect(activeRenderEffects()).toBe(mounted - 1);
        view.destroy();
      }
      tick.set(10);
      expect(runs).toEqual([0]);
    },
  );

  it('stops the render effect after every callback of its injector', async () => {
    const seen: number[] = [];
    let registry: ReturnType<typeof ɵinjectAppSnapshotRegistry> | undefined;
    let instance: NativeLike | undefined;
    const Probe = craftComponent('OrderLast', function* () {
      instance = instanceInjector();
      registry = ɵinjectAppSnapshotRegistry();
      return span('last');
    });
    const view = await renderCraftComponent(Probe);
    const mounted = registry!.activeEffects().length;
    // Internal: applications only register through a DestroyRef.
    instance!.ɵonDestroy(() => seen.push(registry!.activeEffects().length));

    instance!.destroy();

    expect(seen).toEqual([mounted]);
    expect(registry!.activeEffects()).toHaveLength(mounted - 1);
    view.destroy();
  });
});

describe('host names and ordinals', () => {
  const marked = craftDirective(
    'marked',
    {},
    {
      template: (base) =>
        function* () {
          return yield* base();
        },
    },
  );
  const boxed = craftDirective(
    'boxed',
    {},
    {
      template: (base) =>
        function* () {
          return yield* base();
        },
    },
  );

  const probes: CraftInjector[] = [];
  const Plain = craftComponent('Plain', function* () {
    probes.push(instanceInjector());
    return span('plain');
  });
  const Inner = craftComponent('Inner', function* () {
    probes.push(instanceInjector());
    return span('inner');
  });
  const Decorated = craftComponent('Decorated', function* () {
    probes.push(instanceInjector());
    return div([Inner()]);
  })
    .pipe(marked)
    .pipe(boxed);
  const Page = craftComponent('Page', function* () {
    probes.push(instanceInjector());
    return div([Plain(), Decorated(), Plain()]);
  });

  it('draws one ordinal per component and per directive, in mount order', async () => {
    probes.length = 0;
    const view = await renderCraftComponent(Page, {
      providers: register(),
    });

    // Read from the last mounted to the first.
    const read = [...probes].reverse().map(tagsOf).reverse();

    expect(read).toEqual([
      'component:Page#1',
      'component:Page#1 > component:Plain#2',
      'component:Page#1 > component:Decorated#3',
      'component:Page#1 > component:Decorated#3 > component:Inner#6',
      'component:Page#1 > component:Plain#7',
    ]);
    view.destroy();
  });

  it('keeps the tags readable once a parent is gone', async () => {
    probes.length = 0;
    const view = await renderCraftComponent(Page, {
      providers: register(),
    });
    const plain = probes[1];
    const before = tagsOf(plain);

    view.destroy();

    expect(before).toBe('component:Page#1 > component:Plain#2');
  });

  it('registers components and directives under the same names', async () => {
    probes.length = 0;
    const names: string[] = [];
    const view = await renderCraftComponent(Page, {
      providers: [
        provideComponentRegister(createComponentRegister()),
        provideCraftTargetWrapper(
          'Warning: dependency injection here is not type-safe and may fail at runtime',
          function* (context, next) {
            names.push(context.hostName);
            return yield* next();
          },
        ),
      ] as never,
    });

    expect(names).toEqual([
      'component:Page#1',
      'component:Plain#2',
      'component:Decorated#3',
      'directive:marked#4',
      'directive:boxed#5',
      'component:Inner#6',
      'component:Plain#7',
    ]);
    view.destroy();
  });

  it('gives a service read by a component the tags of that component', async () => {
    const { TagReader } = craftService(
      { name: 'tagReader', providedIn: 'function' },
      function* () {
        yield* craftExpose('tags', inject(HOST_TAG_LIST).join(' > '));
      },
    );
    const Reader = craftComponent('Reader', function* () {
      const { tags } = yield* TagReader();
      return span(tags);
    });
    const Outer = craftComponent('Outer', () => div([Reader(), Reader()]));

    const view = await renderCraftComponent(Outer, { providers: register() });

    expect(view.nativeElement.textContent).toBe(
      [
        'component:Outer#1 > component:Reader#2 > service:tagReader#3',
        'component:Outer#1 > component:Reader#4 > service:tagReader#5',
      ].join(''),
    );
    view.destroy();
  });

  it('labels live effects with the tags, even once destroyed', async () => {
    const Empty = craftComponent('Empty', () => span(''));
    const probe = await renderCraftComponent(Empty);
    const registry = runInCraftContext(probe.injector, () =>
      ɵinjectAppSnapshotRegistry(),
    );
    probe.destroy();
    const sources: { report(): { from: readonly string[] } }[] = [];
    const track = vi.spyOn(
      Object.getPrototypeOf(registry) as typeof registry,
      'ɵtrackActiveEffect',
    );
    track.mockImplementation((source) => void sources.push(source));
    const tick = craftSignal('a');
    const Label = craftComponent('Label', () => span(() => tick()));
    const Shell = craftComponent('Shell', () => div([Label()]));

    const view = await renderCraftComponent(Shell, { providers: register() });
    view.destroy();
    track.mockRestore();

    const labels = sources.map((source) => source.report().from.join(' > '));
    expect(labels.length).toBeGreaterThan(0);
    expect(labels).toContain('component:Shell#1 > effect:component-render');
    expect(labels).toContain(
      'component:Shell#1 > component:Label#2 > effect:component-render',
    );
  });
});

describe('component traces', () => {
  const Child = craftComponent('TracedChild', () => span('child'));
  const Parent = craftComponent('TracedParent', () => div([Child()]));

  const run = async (readTags: boolean) => {
    const traces: string[] = [];
    const view = await renderCraftComponent(Parent, {
      providers: [
        provideComponentRegister(createComponentRegister()),
        provideTemplateTrace((context, next) => {
          if (context.kind === 'component') {
            traces.push(
              [
                context.phase,
                context.componentName,
                context.renderCount,
                ...(readTags ? [inject(HOST_TAG_LIST).join(' > ')] : []),
              ].join(' '),
            );
          }
          return next();
        }),
      ] as never,
    });
    view.destroy();
    return traces;
  };

  it('traces creation, render and destruction in order', async () => {
    expect(await run(false)).toEqual([
      'create TracedParent 0',
      'initialRender TracedParent 1',
      'create TracedChild 0',
      'initialRender TracedChild 1',
      'destroy TracedParent 1',
      'destroy TracedChild 1',
    ]);
  });

  it('can name the instance from a trace of its creation', async () => {
    const traces = await run(true);

    // Resolving the trace service takes the first ordinal.
    expect(traces).toEqual([
      'create TracedParent 0 component:TracedParent#2',
      'initialRender TracedParent 1 component:TracedParent#2',
      'create TracedChild 0 component:TracedParent#2 > component:TracedChild#3',
      'initialRender TracedChild 1 component:TracedParent#2 > component:TracedChild#3',
      'destroy TracedParent 1 component:TracedParent#2',
      'destroy TracedChild 1 component:TracedParent#2 > component:TracedChild#3',
    ]);
  });
});

describe('the injector of an instance', () => {
  it('keeps one identity from the first run to the last', async () => {
    const tick = craftSignal(0);
    const seen: CraftInjector[] = [];
    const Probe = craftComponent('Identity', function* () {
      const run = tick();
      const before = instanceInjector();
      // Each of these gives the injector something of its own to keep.
      inject(HostElementRef);
      inject(DestroyRef, { skipSelf: true }).onDestroy(() => undefined);
      expect(instanceInjector()).toBe(before);
      seen.push(before);
      return span(String(run));
    });
    const view = await renderCraftComponent(Probe);
    tick.set(1);

    expect(seen).toHaveLength(2);
    expect(seen[1]).toBe(seen[0]);
    expect(seen[0].get(CraftInjector)).toBe(seen[0]);
    view.destroy();
  });

  it('gives each instance its own host element', async () => {
    const elements: string[] = [];
    const Probe = craftComponent('Element', function* () {
      elements.push(
        (inject(HostElementRef) as HostElementRef<HTMLElement>).nativeElement
          .id,
      );
      return span('x');
    });
    const Page = craftComponent('Elements', () =>
      div([div({ id: 'a' }, [Probe()]), div({ id: 'b' }, [Probe()])]),
    );

    const view = await renderCraftComponent(Page);

    expect(elements).toEqual(['a', 'b']);
    view.destroy();
  });

  it('keeps each row of a list apart', async () => {
    const items = craftSignal([1, 2, 3]);
    const released: number[] = [];
    let next = 0;
    const Row = craftComponent('Row', function* () {
      const id = (next += 1);
      inject(DestroyRef, { skipSelf: true }).onDestroy(() => released.push(id));
      return li(String(id));
    });
    const List = craftComponent('List', () =>
      ul([forNode(items, { track: (item) => item }, () => Row())]),
    );
    const view = await renderCraftComponent(List);

    items.set([1, 3]);

    expect(released).toEqual([2]);
    view.destroy();
    expect(released).toEqual([2, 1, 3]);
  });
});
