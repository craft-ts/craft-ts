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
  withProviders,
} from '@craft-ts/core';
import {
  ɵinject as inject,
  ɵcraftWatch,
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
  renderContent,
  section,
  span,
  ul,
  type ContentSlot,
  type Input,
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

  it('stops the render effect before the injector callbacks when the view goes, after them when the injector goes', async () => {
    const Empty = craftComponent('OrderEmpty', () => span(''));
    const probe = await renderCraftComponent(Empty);
    const registry = runInCraftContext(probe.injector, () =>
      ɵinjectAppSnapshotRegistry(),
    );
    probe.destroy();
    const prototype = Object.getPrototypeOf(registry) as typeof registry;
    const untrack = prototype.ɵuntrackActiveEffect;
    const spy = vi
      .spyOn(prototype, 'ɵuntrackActiveEffect')
      .mockImplementation(function (this: typeof registry, source) {
        const tags = source.report().from;
        if (tags.at(-1) === 'effect:component-render') {
          journal.push('render-effect');
        }
        untrack.call(this, source);
      });
    let instance: NativeLike | undefined;
    const Probe = craftComponent('OrderEffect', function* () {
      instance = instanceInjector();
      instance.ɵonDestroy(() => journal.push('instance-callback'));
      return span('x');
    });

    const first = await renderCraftComponent(Probe);
    journal.length = 0;
    first.destroy();
    expect(journal).toEqual(['render-effect', 'instance-callback']);

    const second = await renderCraftComponent(Probe);
    journal.length = 0;
    instance!.destroy();
    expect(journal).toEqual(['instance-callback', 'render-effect']);
    second.destroy();
    spy.mockRestore();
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

describe('the inputs of an instance', () => {
  interface Labelled {
    readonly label: Input<string>;
  }

  it('keeps the body and its DOM while a binding follows three new values', async () => {
    const label = craftSignal('a');
    let bodyRuns = 0;
    const Child = craftComponent('InputBinding', function* (inputs: Labelled) {
      bodyRuns += 1;
      return span(function* () {
        return yield* inputs.label();
      });
    });
    const Parent = craftComponent('InputBindingParent', () => {
      const value = label();
      return div([Child({ label: value } as never)]);
    });
    const view = await renderCraftComponent(Parent);
    const element = view.nativeElement.querySelector('span');

    for (const next of ['b', 'c', 'd']) {
      label.set(next);
      expect(view.nativeElement.textContent).toBe(next);
    }

    expect(bodyRuns).toBe(1);
    expect(view.nativeElement.querySelector('span')).toBe(element);
    view.destroy();
  });

  it('follows a patch from a constant to a signal and back', async () => {
    const source = craftSignal('s1');
    const reading = craftSignal<string | undefined>('a');
    let bindingRuns = 0;
    const Child = craftComponent('InputKind', function* (inputs: Labelled) {
      return span(function* () {
        bindingRuns += 1;
        return yield* inputs.label();
      });
    });
    const Parent = craftComponent('InputKindParent', () => {
      const constant = reading();
      return div([
        Child({
          label:
            constant ??
            function* () {
              return source();
            },
        } as never),
      ]);
    });
    const view = await renderCraftComponent(Parent);
    const text = () => view.nativeElement.textContent;
    expect(text()).toBe('a');

    reading.set(undefined);
    expect(text()).toBe('s1');
    source.set('s2');
    expect(text()).toBe('s2');

    reading.set('b');
    expect(text()).toBe('b');
    const runs = bindingRuns;
    source.set('s3');
    expect(text()).toBe('b');
    expect(bindingRuns).toBe(runs);

    reading.set(undefined);
    expect(text()).toBe('s3');
    source.set('s4');
    expect(text()).toBe('s4');
    view.destroy();
  });

  it('does not run the body for an input its latest run did not read', async () => {
    const props = craftSignal({ first: true, yes: 'b1', no: 'c1' });
    const released: number[] = [];
    let bodyRuns = 0;
    const Child = craftComponent(
      'InputBranch',
      function* (inputs: {
        readonly first: Input<boolean>;
        readonly yes: Input<string>;
        readonly no: Input<string>;
      }) {
        const run = (bodyRuns += 1);
        inject(DestroyRef).onDestroy(() => released.push(run));
        const first = yield* inputs.first();
        return span(first ? yield* inputs.yes() : yield* inputs.no());
      },
    );
    const Parent = craftComponent('InputBranchParent', () =>
      div([Child(props() as never)]),
    );
    const view = await renderCraftComponent(Parent);
    const patch = (next: Partial<ReturnType<typeof props>>) =>
      props.set({ ...props(), ...next });

    patch({ no: 'c2' });
    expect([bodyRuns, released]).toEqual([1, []]);

    patch({ first: false });
    expect([bodyRuns, released]).toEqual([2, [1]]);
    expect(view.nativeElement.textContent).toBe('c2');

    patch({ yes: 'b2' });
    expect([bodyRuns, released]).toEqual([2, [1]]);
    view.destroy();
    expect(released).toEqual([1, 2]);
  });

  it('ignores an input added by a patch and reads a removed one as undefined', async () => {
    const props = craftSignal<Record<string, string>>({ kept: '1', gone: 'x' });
    const Child = craftComponent(
      'InputKeys',
      function* (inputs: {
        readonly kept: Input<string>;
        readonly gone: Input<string>;
      }) {
        return span(function* () {
          const kept = yield* inputs.kept();
          const gone = yield* inputs.gone();
          return [
            kept,
            String(gone),
            'added' in inputs,
            typeof (inputs as { added?: unknown }).added,
            Object.keys(inputs).filter((key) => key === 'added').length,
          ].join(' ');
        });
      },
    );
    const Parent = craftComponent('InputKeysParent', () =>
      div([Child(props() as never)]),
    );
    const view = await renderCraftComponent(Parent);
    expect(view.nativeElement.textContent).toBe('1 x false undefined 0');

    props.set({ kept: '2', added: 'y' });

    expect(view.nativeElement.textContent).toBe(
      '2 undefined false undefined 0',
    );
    view.destroy();
  });

  it('keeps projected content reading the services of the component that declares it', async () => {
    const owner = { debugName: 'projected-owner' };
    const tick = craftSignal(0);
    const Reader = craftComponent('ProjectedReader', function* () {
      return span(inject<string>(owner));
    });
    const Card = craftComponent(
      'ProjectedCard',
      function* (inputs: { readonly body: ContentSlot }) {
        return section(renderContent('body', inputs.body));
      },
    ).pipe(withProviders(() => [{ provide: owner, useValue: 'consumer' }]));
    const Declarer = craftComponent('ProjectedDeclarer', () => {
      const run = tick();
      return div([
        Card({ body: () => div([Reader(), span(String(run))]) } as never),
      ]);
    }).pipe(withProviders(() => [{ provide: owner, useValue: 'declarer' }]));
    const view = await renderCraftComponent(Declarer);
    expect(view.nativeElement.textContent).toBe('declarer0');

    tick.set(1);

    expect(view.nativeElement.textContent).toBe('declarer1');
    view.destroy();
  });

  it('does not count handing an input down as a write of the parent', async () => {
    // A chain of effects, each running once, moves the value the parent reads
    // more often than one effect may re-run.
    const steps = 150;
    const value = craftSignal(0);
    const turns = Array.from({ length: steps }, () => craftSignal(false));
    const stops = turns.map((turn, index) =>
      ɵcraftWatch(() => {
        if (!turn()) return;
        value.set(index + 1);
        turns[index + 1]?.set(true);
      }),
    );
    let parentRuns = 0;
    const Child = craftComponent('InputChain', function* (inputs: Labelled) {
      return span(function* () {
        return yield* inputs.label();
      });
    });
    const Parent = craftComponent('InputChainParent', () => {
      parentRuns += 1;
      return div([Child({ label: String(value()) } as never)]);
    });
    const view = await renderCraftComponent(Parent);

    turns[0].set(true);

    expect(parentRuns).toBeGreaterThan(100);
    expect(view.nativeElement.textContent).toBe(String(steps));
    view.destroy();
    stops.forEach((stop) => stop.destroy());
  });
});
