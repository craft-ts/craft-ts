// @vitest-environment jsdom
// Every way to name a navigation, give it data, rename it and answer it, both in
// the types and at runtime: the handler the types check is the one that runs.
// An `@ts-expect-error` starts with the name of its case; such a program is
// refused, and what follows shows what it would do if a cast let it through.
// S = service state, C = computed, F = forNode. The suffix indexes the fields
// declared in Rv. Each link gets a fresh mount before its click.
// Keep the repeated routes explicit to test contextual inference at each site.
import { it, expect, afterEach } from 'vitest';
import {
  craftRoute,
  craftRoutes,
  craftSignal,
  craftService,
  craftComputed,
  state,
  provideCraftRouter,
  historyBack,
  navigate,
  parentRoute,
  craftAwait,
  craftRouteTarget,
  craftGen,
  query,
  settled,
  craftMethod,
  catchTag,
  craftException,
  craftExceptionHandler,
  craftAppConfig,
  withProviders,
  type CraftAppMissing,
  type CraftCompiledRoute,
} from '@craft-ts/core';
import {
  craftComponent,
  a,
  div,
  button,
  ifNode,
  forNode,
  matchNode,
  sealComponent,
  deferNode,
  renameNavigations,
  handleNavigations,
  CraftRouterOutlet,
  loadCraftComponent,
  provideCraftRootComponent,
  catchNode,
  content,
  renderContent,
  type RenderableContent,
  type CraftNode,
  type CraftNodeChild,
  type Input,
} from '../index';
import { craftDirective } from './directive';
import { craftGenericComponent, callProps } from './generic-component';
import { renderCraftComponent } from './testing';
import { uncheckedAppConfig } from '../../testing/unchecked-app-config';
import { hydrateCraft } from './hydrate';
import { renderCraft } from './server-render';
import { runInCraftContext } from './host-runtime';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    ReviewProbe: readonly ({ path: 'rv/:id' } | { path: 'rvstart' })[];
  }
}
type Exact<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
function exact<T extends true>(): T | undefined {
  return undefined;
}
type A = { id: 'a' };
type B = { sku: 2 };
type Union = { kind: 'item'; id: number } | { kind: 'list'; slug: string };
type Brand = string & { readonly __brand: 'id' };
type Box<T> = { value: T };
const one: A = { id: 'a' },
  two: B = { sku: 2 };
const mode = craftSignal<'a' | 'b'>('a');
const live = craftSignal<A | B | null | undefined>(one);
const { Rv, provideRv } = craftService(
  { name: 'Rv', providedIn: 'toProvide' },
  function* () {
    yield* state('item', one);
    yield* craftComputed('choice', function* () {
      return mode();
    });
    yield* craftComputed('current', function* () {
      return live();
    });
    yield* state('s0', one as A);
    yield* craftComputed('c0', function* (): Generator<never, A, unknown> {
      return one;
    });
    yield* state('s1', { kind: 'item', id: 5 } as Union);
    yield* craftComputed('c1', function* (): Generator<never, Union, unknown> {
      return { kind: 'item', id: 5 };
    });
    yield* state('s2', {} as { id?: string });
    yield* craftComputed('c2', function* (): Generator<
      never,
      { id?: string },
      unknown
    > {
      return {};
    });
    yield* state('s3', { id: undefined } as { id: string | undefined });
    yield* craftComputed('c3', function* (): Generator<
      never,
      { id: string | undefined },
      unknown
    > {
      return { id: undefined };
    });
    yield* state('s4', { id: null } as { id: null });
    yield* craftComputed('c4', function* (): Generator<
      never,
      { id: null },
      unknown
    > {
      return { id: null };
    });
    yield* state('s5', [one] as A[]);
    yield* craftComputed('c5', function* (): Generator<never, A[], unknown> {
      return [one];
    });
    yield* state('s6', { nested: { a: one } } as { nested: { a: A } });
    yield* craftComputed('c6', function* (): Generator<
      never,
      { nested: { a: A } },
      unknown
    > {
      return { nested: { a: one } };
    });
    yield* state('s7', [one, two] as readonly [A, B]);
    yield* craftComputed('c7', function* (): Generator<
      never,
      readonly [A, B],
      unknown
    > {
      return [one, two];
    });
    yield* state('s8', { id: 'a' as Brand } as { id: Brand });
    yield* craftComputed('c8', function* (): Generator<
      never,
      { id: Brand },
      unknown
    > {
      return { id: 'a' as Brand };
    });
    yield* state('s9', { value: one } as Box<A>);
    yield* craftComputed('c9', function* (): Generator<never, Box<A>, unknown> {
      return { value: one };
    });
    yield* state('s10', one as A | null);
    yield* craftComputed('c10', function* (): Generator<
      never,
      A | null,
      unknown
    > {
      return one;
    });
    yield* state('s11', one as A | undefined);
    yield* craftComputed('c11', function* (): Generator<
      never,
      A | undefined,
      unknown
    > {
      return one;
    });
  },
);
const Leaf = craftComponent('RvLeaf', () => a('x', { data: one }, 'A'));
const Empty = craftComponent('RvEmpty', () => div('empty'));
const App = craftComponent('RvApp', () => div([CraftRouterOutlet()]));
const Dir = craftDirective(
  'rvDir',
  {},
  { template: () => () => [a('x', { data: one }, 'A')] },
);
const Plain = craftDirective(
  'rvPlain',
  {},
  { template: () => () => [div('B')] },
);
const Broken = craftComponent('RvBroken', () => {
  throw new Error('rvBroken');
});
const fail = craftGen(function* () {
  return craftException({ _tag: 'FAIL' });
});
const Fault = craftComponent('RvFault', function* () {
  yield* fail();
  return div('fault');
});
const Panel = craftComponent('RvPanel', (props: { body: RenderableContent }) =>
  div([renderContent('body', props.body)]),
);
const Generic = craftGenericComponent(
  'RvGenericInner',
  <T extends A>(props: { row: Input<T> }) => a('x', { data: props.row }, 'A'),
  callProps,
);
const observed: unknown[] = [];
function target(d: unknown, name = 'x') {
  observed.push(d);
  return { to: 'rv/:id', params: { id: name + encode(d) } } as const;
}
function encode(d: unknown) {
  return Array.from(JSON.stringify(d) ?? 'undefined', (c) =>
    c.charCodeAt(0).toString(16),
  ).join('');
}
const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const f of cleanup.splice(0)) f();
  document.body.replaceChildren();
  observed.length = 0;
  live.set(one);
  mode.set('a');
});
async function mount(routes: readonly CraftCompiledRoute[], path = '/rvstart') {
  window.history.replaceState(null, '', path);
  const view = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: provideCraftRouter(routes) as never,
  });
  cleanup.push(() => view.destroy());
  const router = runInCraftContext(
    view.injector,
    () => ɵinjectCraftRouterRuntime()!,
  );
  return { el: view.element, router };
}
function verify(
  title: string,
  routes: readonly CraftCompiledRoute[],
  values: unknown[],
  names: string[] = [],
  path = '/rvstart',
) {
  values.forEach((value, i) =>
    it(title + ' ' + i, async () => {
      const { el, router } = await mount(
        routes,
        path === 'error' ? '/rvsafe' : path,
      );
      if (path === 'error')
        await expect.poll(() => el.textContent).toContain('empty');
      if (path === 'error')
        await expect(async () =>
          router.navigateByUrl('/rvstart'),
        ).rejects.toThrow('rvBroken');
      const find = () => el.querySelectorAll<HTMLElement>('a,button')[i];
      await expect.poll(() => !!find(), { timeout: 500 }).toBe(true);
      const node = find();
      // The URL encodes the handler name and its actual argument. Also check
      // object shape separately because JSON drops undefined properties.
      const url = '/rv/' + (names[i] ?? 'x') + encode(value);
      if (node.tagName === 'A') {
        expect(node.getAttribute('href')).toBe(url);
        expect(observed).toContainEqual(value);
        expect(observed.find((v) => encode(v) === encode(value))).toStrictEqual(
          value,
        );
      }
      node.click();
      await expect
        .poll(() => window.location.pathname, { timeout: 500 })
        .toBe(url);
      expect(observed).toContainEqual(value);
      expect(observed.find((v) => encode(v) === encode(value))).toStrictEqual(
        value,
      );
    }),
  );
}

// S0
{
  const Page = craftComponent('RvS0', () => a('x', { data: Rv.s0 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('S0', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// C0
{
  const Page = craftComponent('RvC0', () => a('x', { data: Rv.c0 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('C0', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// F0
{
  const Page = craftComponent('RvF0', () =>
    forNode([one as A], { track: () => 1 }, (row) =>
      a(
        'x',
        {
          data: function* () {
            return yield* row();
          },
        },
        'A',
      ),
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('F0', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// S1
{
  const Page = craftComponent('RvS1', () => a('x', { data: Rv.s1 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, Union>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify(
    'S1',
    reviewRoutes.toRoutes(),
    [{ kind: 'item', id: 5 }],
    [],
    '/rvstart',
  );
}

// C1
{
  const Page = craftComponent('RvC1', () => a('x', { data: Rv.c1 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, Union>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify(
    'C1',
    reviewRoutes.toRoutes(),
    [{ kind: 'item', id: 5 }],
    [],
    '/rvstart',
  );
}

// F1
{
  const Page = craftComponent('RvF1', () =>
    forNode([{ kind: 'item', id: 5 } as Union], { track: () => 1 }, (row) =>
      a(
        'x',
        {
          data: function* () {
            return yield* row();
          },
        },
        'A',
      ),
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, Union>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify(
    'F1',
    reviewRoutes.toRoutes(),
    [{ kind: 'item', id: 5 }],
    [],
    '/rvstart',
  );
}

// S2
{
  const Page = craftComponent('RvS2', () => a('x', { data: Rv.s2 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, { id?: string }>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('S2', reviewRoutes.toRoutes(), [{}], [], '/rvstart');
}

// C2
{
  const Page = craftComponent('RvC2', () => a('x', { data: Rv.c2 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, { id?: string }>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('C2', reviewRoutes.toRoutes(), [{}], [], '/rvstart');
}

// F2
{
  const Page = craftComponent('RvF2', () =>
    forNode([{} as { id?: string }], { track: () => 1 }, (row) =>
      a(
        'x',
        {
          data: function* () {
            return yield* row();
          },
        },
        'A',
      ),
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, { id?: string }>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('F2', reviewRoutes.toRoutes(), [{}], [], '/rvstart');
}

// S3
{
  const Page = craftComponent('RvS3', () => a('x', { data: Rv.s3 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, { id: string | undefined }>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('S3', reviewRoutes.toRoutes(), [{ id: undefined }], [], '/rvstart');
}

// C3
{
  const Page = craftComponent('RvC3', () => a('x', { data: Rv.c3 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, { id: string | undefined }>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('C3', reviewRoutes.toRoutes(), [{ id: undefined }], [], '/rvstart');
}

// F3
{
  const Page = craftComponent('RvF3', () =>
    forNode(
      [{ id: undefined } as { id: string | undefined }],
      { track: () => 1 },
      (row) =>
        a(
          'x',
          {
            data: function* () {
              return yield* row();
            },
          },
          'A',
        ),
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, { id: string | undefined }>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('F3', reviewRoutes.toRoutes(), [{ id: undefined }], [], '/rvstart');
}

// S4
{
  const Page = craftComponent('RvS4', () => a('x', { data: Rv.s4 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, { id: null }>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('S4', reviewRoutes.toRoutes(), [{ id: null }], [], '/rvstart');
}

// C4
{
  const Page = craftComponent('RvC4', () => a('x', { data: Rv.c4 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, { id: null }>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('C4', reviewRoutes.toRoutes(), [{ id: null }], [], '/rvstart');
}

// F4
{
  const Page = craftComponent('RvF4', () =>
    forNode([{ id: null } as { id: null }], { track: () => 1 }, (row) =>
      a(
        'x',
        {
          data: function* () {
            return yield* row();
          },
        },
        'A',
      ),
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, { id: null }>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('F4', reviewRoutes.toRoutes(), [{ id: null }], [], '/rvstart');
}

// S5
{
  const Page = craftComponent('RvS5', () => a('x', { data: Rv.s5 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A[]>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('S5', reviewRoutes.toRoutes(), [[one]], [], '/rvstart');
}

// C5
{
  const Page = craftComponent('RvC5', () => a('x', { data: Rv.c5 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A[]>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('C5', reviewRoutes.toRoutes(), [[one]], [], '/rvstart');
}

// F5
{
  const Page = craftComponent('RvF5', () =>
    forNode([[one] as A[]], { track: () => 1 }, (row) =>
      a(
        'x',
        {
          data: function* () {
            return yield* row();
          },
        },
        'A',
      ),
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A[]>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('F5', reviewRoutes.toRoutes(), [[one]], [], '/rvstart');
}

// S6
{
  const Page = craftComponent('RvS6', () => a('x', { data: Rv.s6 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, { nested: { a: A } }>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify(
    'S6',
    reviewRoutes.toRoutes(),
    [{ nested: { a: one } }],
    [],
    '/rvstart',
  );
}

// C6
{
  const Page = craftComponent('RvC6', () => a('x', { data: Rv.c6 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, { nested: { a: A } }>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify(
    'C6',
    reviewRoutes.toRoutes(),
    [{ nested: { a: one } }],
    [],
    '/rvstart',
  );
}

// F6
{
  const Page = craftComponent('RvF6', () =>
    forNode(
      [{ nested: { a: one } } as { nested: { a: A } }],
      { track: () => 1 },
      (row) =>
        a(
          'x',
          {
            data: function* () {
              return yield* row();
            },
          },
          'A',
        ),
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, { nested: { a: A } }>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify(
    'F6',
    reviewRoutes.toRoutes(),
    [{ nested: { a: one } }],
    [],
    '/rvstart',
  );
}

// S7
{
  const Page = craftComponent('RvS7', () => a('x', { data: Rv.s7 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, readonly [A, B]>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('S7', reviewRoutes.toRoutes(), [[one, two]], [], '/rvstart');
}

// C7
{
  const Page = craftComponent('RvC7', () => a('x', { data: Rv.c7 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, readonly [A, B]>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('C7', reviewRoutes.toRoutes(), [[one, two]], [], '/rvstart');
}

// F7
{
  const Page = craftComponent('RvF7', () =>
    forNode([[one, two] as readonly [A, B]], { track: () => 1 }, (row) =>
      a(
        'x',
        {
          data: function* () {
            return yield* row();
          },
        },
        'A',
      ),
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, readonly [A, B]>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('F7', reviewRoutes.toRoutes(), [[one, two]], [], '/rvstart');
}

// S8
{
  const Page = craftComponent('RvS8', () => a('x', { data: Rv.s8 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, { id: Brand }>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('S8', reviewRoutes.toRoutes(), [{ id: 'a' as Brand }], [], '/rvstart');
}

// C8
{
  const Page = craftComponent('RvC8', () => a('x', { data: Rv.c8 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, { id: Brand }>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('C8', reviewRoutes.toRoutes(), [{ id: 'a' as Brand }], [], '/rvstart');
}

// F8
{
  const Page = craftComponent('RvF8', () =>
    forNode(
      [{ id: 'a' as Brand } as { id: Brand }],
      { track: () => 1 },
      (row) =>
        a(
          'x',
          {
            data: function* () {
              return yield* row();
            },
          },
          'A',
        ),
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, { id: Brand }>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('F8', reviewRoutes.toRoutes(), [{ id: 'a' as Brand }], [], '/rvstart');
}

// S9
{
  const Page = craftComponent('RvS9', () => a('x', { data: Rv.s9 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, Box<A>>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('S9', reviewRoutes.toRoutes(), [{ value: one }], [], '/rvstart');
}

// C9
{
  const Page = craftComponent('RvC9', () => a('x', { data: Rv.c9 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, Box<A>>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('C9', reviewRoutes.toRoutes(), [{ value: one }], [], '/rvstart');
}

// F9
{
  const Page = craftComponent('RvF9', () =>
    forNode([{ value: one } as Box<A>], { track: () => 1 }, (row) =>
      a(
        'x',
        {
          data: function* () {
            return yield* row();
          },
        },
        'A',
      ),
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, Box<A>>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('F9', reviewRoutes.toRoutes(), [{ value: one }], [], '/rvstart');
}

// S10
{
  const Page = craftComponent('RvS10', () => a('x', { data: Rv.s10 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('S10', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// C10
{
  const Page = craftComponent('RvC10', () => a('x', { data: Rv.c10 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('C10', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// F10
{
  const Page = craftComponent('RvF10', () =>
    forNode([one as A | null], { track: () => 1 }, (row) =>
      a(
        'x',
        {
          data: function* () {
            return yield* row();
          },
        },
        'A',
      ),
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('F10', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// S11
{
  const Page = craftComponent('RvS11', () => a('x', { data: Rv.s11 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('S11', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// C11
{
  const Page = craftComponent('RvC11', () => a('x', { data: Rv.c11 }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('C11', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// F11
{
  const Page = craftComponent('RvF11', () =>
    forNode([one as A | undefined], { track: () => 1 }, (row) =>
      a(
        'x',
        {
          data: function* () {
            return yield* row();
          },
        },
        'A',
      ),
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('F11', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Absent
{
  const Page = craftComponent('RvAbsent', () => a('x', {}, 'Z'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, {}>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Absent', reviewRoutes.toRoutes(), [{}], [], '/rvstart');
}

// PageSame
{
  const Page = craftComponent('RvPageSame', () =>
    div([a('x', { data: one }, 'A'), a('x', { data: one }, 'A')]),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('PageSame', reviewRoutes.toRoutes(), [one, one], [], '/rvstart');
}

// ChildSame
{
  const Page = craftComponent('RvChildSame', () =>
    div([Leaf(), a('x', { data: one }, 'A')]),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('ChildSame', reviewRoutes.toRoutes(), [one, one], [], '/rvstart');
}

// ListSame
{
  const Page = craftComponent('RvListSame', () =>
    div([
      forNode([one], { track: () => 1 }, (row) =>
        a(
          'x',
          {
            data: function* () {
              return yield* row();
            },
          },
          'A',
        ),
      ),
      a('x', { data: one }, 'A'),
    ]),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('ListSame', reviewRoutes.toRoutes(), [one, one], [], '/rvstart');
}

// PageDiff
{
  const Page = craftComponent('RvPageDiff', () =>
    div([a('x', { data: one }, 'A'), a('x', { data: two }, 'B')]),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A | B>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('PageDiff', reviewRoutes.toRoutes(), [one, two], [], '/rvstart');
}

// ChildDiff
{
  const Page = craftComponent('RvChildDiff', () =>
    div([Leaf(), a('x', { data: two }, 'B')]),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A | B>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('ChildDiff', reviewRoutes.toRoutes(), [one, two], [], '/rvstart');
}

// ListDiff
{
  const Page = craftComponent('RvListDiff', () =>
    div([
      forNode([one], { track: () => 1 }, (row) =>
        a(
          'x',
          {
            data: function* () {
              return yield* row();
            },
          },
          'A',
        ),
      ),
      a('x', { data: two }, 'B'),
    ]),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A | B>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('ListDiff', reviewRoutes.toRoutes(), [one, two], [], '/rvstart');
}

// PageNone
{
  const Page = craftComponent('RvPageNone', () =>
    div([a('x', { data: one }, 'A'), a('x', {}, 'Z')]),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A | {}>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('PageNone', reviewRoutes.toRoutes(), [one, {}], [], '/rvstart');
}

// ChildNone
{
  const Page = craftComponent('RvChildNone', () =>
    div([Leaf(), a('x', {}, 'Z')]),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A | {}>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('ChildNone', reviewRoutes.toRoutes(), [one, {}], [], '/rvstart');
}

// ListNone
{
  const Page = craftComponent('RvListNone', () =>
    div([
      forNode([one], { track: () => 1 }, (row) =>
        a(
          'x',
          {
            data: function* () {
              return yield* row();
            },
          },
          'A',
        ),
      ),
      a('x', {}, 'Z'),
    ]),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A | {}>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('ListNone', reviewRoutes.toRoutes(), [one, {}], [], '/rvstart');
}

// Simple
{
  const Page = craftComponent('RvSimple', () =>
    Leaf().pipe(renameNavigations({ x: 'y' })),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        y: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'y');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Simple', reviewRoutes.toRoutes(), [one], ['y'], '/rvstart');
}

// Chain
{
  const Page = craftComponent('RvChain', () =>
    Leaf()
      .pipe(renameNavigations({ x: 'tmp' }))
      .pipe(renameNavigations({ tmp: 'y' })),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        y: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'y');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Chain', reviewRoutes.toRoutes(), [one], ['y'], '/rvstart');
}

// Computed
{
  const Page = craftComponent('RvComputed', () =>
    Leaf().pipe(renameNavigations({ ['x']: 'y' })),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        y: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'y');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Computed', reviewRoutes.toRoutes(), [one], ['y'], '/rvstart');
}

// Dynamic
{
  const Page = craftComponent('RvDynamic', () =>
    // @ts-expect-error Dynamic (TS2769, TS2322)
    Leaf().pipe(renameNavigations({ x: 'y' as string })),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error Dynamic (TS7006)
        y: (d) => {
          // @ts-expect-error Dynamic (TS2344)
          exact<Exact<typeof d, A>>();
          return target(d, 'y');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Dynamic', reviewRoutes.toRoutes(), [one], ['y'], '/rvstart');
}

// UnionName
{
  const Page = craftComponent('RvUnionName', () =>
    Leaf().pipe(renameNavigations({ x: mode() === 'a' ? 'y' : 'z' })),
  );
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error UnionName (TS2322)
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      // @ts-expect-error UnionName (TS2322)
      handleNavigations: {
        y: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'y');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('UnionName', reviewRoutes.toRoutes(), [one], ['y'], '/rvstart');
}

// Swap
{
  const Page = craftComponent('RvSwap', () =>
    div([a('x', { data: one }, 'A'), a('y', { data: two }, 'B')]).pipe(
      renameNavigations({ x: 'y', y: 'x' }),
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, B>>();
          return target(d, 'x');
        },
        y: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'y');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Swap', reviewRoutes.toRoutes(), [one, two], ['y', 'x'], '/rvstart');
}

// MergeEqual
{
  const Page = craftComponent('RvMergeEqual', () =>
    div([a('x', { data: one }, 'A'), a('y', { data: one }, 'A')]).pipe(
      renameNavigations({ x: 'q', y: 'q' }),
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        q: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'q');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify(
    'MergeEqual',
    reviewRoutes.toRoutes(),
    [one, one],
    ['q', 'q'],
    '/rvstart',
  );
}

// MergeMixed
{
  const Page = craftComponent('RvMergeMixed', () =>
    div([a('x', { data: one }, 'A'), a('y', { data: two }, 'B')]).pipe(
      renameNavigations({ x: 'q', y: 'q' }),
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        q: (d) => {
          exact<Exact<typeof d, A | B>>();
          return target(d, 'q');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify(
    'MergeMixed',
    reviewRoutes.toRoutes(),
    [one, two],
    ['q', 'q'],
    '/rvstart',
  );
}

// Existing
{
  const Page = craftComponent('RvExisting', () =>
    div([a('x', { data: one }, 'A'), a('y', { data: two }, 'B')]).pipe(
      renameNavigations({ y: 'x' }),
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A | B>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Existing', reviewRoutes.toRoutes(), [one, two], [], '/rvstart');
}

// If
{
  const Page = craftComponent('RvIf', () =>
    ifNode(
      'yes',
      function* () {
        return true;
      },
      () => Leaf(),
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('If', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Match
{
  const Page = craftComponent('RvMatch', () =>
    matchNode.exhaustive(Rv.choice, { a: () => Leaf(), b: () => div('no') }),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Match', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Nested
{
  const Page = craftComponent('RvNested', () =>
    forNode([[one]], { track: () => 1 }, () =>
      forNode([one], { track: () => 1 }, (row) =>
        a(
          'x',
          {
            data: function* () {
              return yield* row();
            },
          },
          'A',
        ),
      ),
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Nested', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Slot
{
  const Page = craftComponent('RvSlot', () =>
    Panel({ body: content(() => Leaf()) }),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Slot', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Lazy
{
  const Page = craftComponent('RvLazy', () =>
    deferNode(async () => ({ Leaf })).pick('Leaf'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Lazy', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Sealed
{
  const Page = craftComponent('RvSealed', () => sealComponent(Leaf)());
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Sealed', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Catch
{
  const Page = craftComponent('RvCatch', () =>
    Fault().pipe(catchNode.exhaustive({ FAIL: () => Leaf() })),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Catch', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Directive
{
  const Page = craftComponent('RvDirective', () => Empty.pipe(Dir)());
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Directive', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Double
{
  const Page = craftComponent('RvDouble', () => Empty.pipe(Plain, Dir)());
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Double', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Generic
{
  const Page = craftComponent('RvGeneric', () =>
    Generic({
      row: function* () {
        return one;
      },
    }),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Generic', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Depth
{
  const Page = craftComponent('RvDepth', () =>
    div([div([div([div([div([Leaf()])])])])]),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Depth', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Variable
{
  const Page = craftComponent('RvVariable', () =>
    (() => {
      const n = Leaf();
      return div([n]);
    })(),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Variable', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Map
{
  const Page = craftComponent('RvMap', () =>
    div([one].map((item) => a('x', { data: item }, 'A'))),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Map', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Spread
{
  const Page = craftComponent('RvSpread', () =>
    div([...(mode() === 'a' ? [Leaf()] : [])]),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Spread', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Any
{
  const Page = craftComponent('RvAny', () => div([Leaf() as any]));
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error Any (TS2322)
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error Any (TS2322)
        x: (d) => {
          // @ts-expect-error Any (TS2344)
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Any', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Node
{
  const Page = craftComponent('RvNode', () =>
    (() => {
      const n: CraftNode = Leaf();
      return div([n]);
    })(),
  );
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error Node (TS2322)
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error Node (TS2322)
        x: (d) => {
          // @ts-expect-error Node (TS2344)
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Node', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Child
{
  const Page = craftComponent('RvChild', () =>
    (() => {
      const n: CraftNodeChild = Leaf();
      return div([n]);
    })(),
  );
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error Child (TS2322)
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error Child (TS2322)
        x: (d) => {
          // @ts-expect-error Child (TS2344)
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Child', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Button
{
  const Page = craftComponent('RvButton', () =>
    button(
      {
        type: 'button',
        *click() {
          yield* navigate('x', one);
        },
      },
      'go',
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Button', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Back
{
  const Page = craftComponent('RvBack', () => a('x', { data: one }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return historyBack({ fallback: target(d) });
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Back', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// ButtonBack
{
  const Page = craftComponent('RvButtonBack', () =>
    button(
      {
        type: 'button',
        *click() {
          yield* navigate('x', one);
        },
      },
      'go',
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return historyBack({ fallback: target(d) });
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('ButtonBack', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Local
{
  const Page = craftComponent('RvLocal', () =>
    handleNavigations(Leaf(), {
      x: (d) => {
        exact<Exact<typeof d, A>>();
        return target(d, 'x');
      },
    }),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', { ...loadCraftComponent(async () => Page) }),
  ]);
  verify('Local', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Partial
{
  const Page = craftComponent('RvPartial', () =>
    handleNavigations(
      div([a('x', { data: one }, 'A'), a('y', { data: two }, 'B')]),
      {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        y: (d) => {
          exact<Exact<typeof d, B>>();
          return target(d, 'y');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify(
    'Partial',
    reviewRoutes.toRoutes(),
    [one, two],
    ['x', 'y'],
    '/rvstart',
  );
}

// Provided
{
  const Page = craftComponent('RvProvided', () => a('x', { data: one }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: function* (d) {
          exact<Exact<typeof d, A>>();
          const item = yield* Rv.item();
          return target(item);
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Provided', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

{
  const { childRoutes } = craftRoutes('child', [
    craftRoute('sub', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: { x: parentRoute },
    }),
  ]);
  // Parent
  {
    const Page = craftComponent('RvParent', () => a('x', { data: one }, 'A'));
    const { reviewRoutes } = craftRoutes('review', [
      craftRoute('rvstart', {
        ...loadCraftComponent(async () => App),
        children: childRoutes.toRoutes(),
        handleNavigations: {
          x: function* (d) {
            exact<Exact<typeof d, A>>();
            const item = yield* Rv.item();
            return target(item);
          },
        },
      }).withProviders(() => [provideRv()]),
    ]);
    verify('Parent', reviewRoutes.toRoutes(), [one], [], '/rvstart/sub');
  }
}

{
  const { childRoutes } = craftRoutes('child', [
    craftRoute('sub', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: { x: parentRoute },
    }),
  ]);
  // Load
  {
    const Page = craftComponent('RvLoad', () => a('x', { data: one }, 'A'));
    const { reviewRoutes } = craftRoutes('review', [
      craftRoute('rvstart', {
        ...loadCraftComponent(async () => App),
        loadChildren: async () => childRoutes,
        handleNavigations: {
          x: function* (d) {
            exact<Exact<typeof d, A>>();
            const item = yield* Rv.item();
            return target(item);
          },
        },
      }).withProviders(() => [provideRv()]),
    ]);
    verify('Load', reviewRoutes.toRoutes(), [one], [], '/rvstart/sub');
  }
}

{
  const { childRoutes } = craftRoutes('child', [
    craftRoute('sub', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: { x: parentRoute },
    }),
  ]);
  // Array
  {
    const Page = craftComponent('RvArray', () => a('x', { data: one }, 'A'));
    const { reviewRoutes } = craftRoutes('review', [
      craftRoute('rvstart', {
        ...loadCraftComponent(async () => App),
        loadChildren: async () => childRoutes.toRoutes(),
        handleNavigations: {
          x: function* (d) {
            exact<Exact<typeof d, A>>();
            const item = yield* Rv.item();
            return target(item);
          },
        },
      }).withProviders(() => [provideRv()]),
    ]);
    verify('Array', reviewRoutes.toRoutes(), [one], [], '/rvstart/sub');
  }
}

// Waiting
{
  const Page = craftComponent('RvWaiting', () => a('x', { data: one }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Empty),
      canActivate: function* () {
        yield* craftAwait(Promise.race<void>([]));
        return true;
      },
      pendingComponent: craftRouteTarget(Page),
      stayMs: 0,
      blankMs: 0,
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
  ]);
  verify('Waiting', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Error
{
  const Page = craftComponent('RvError', () => a('x', { data: one }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvsafe', { ...loadCraftComponent(async () => Empty) }),
    craftRoute('rv/:id', { ...loadCraftComponent(async () => Empty) }),
    craftRoute('rvstart', {
      component: Broken,
      errorComponent: { component: Page },
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
  ]);
  verify('Error', reviewRoutes.toRoutes(), [one], [], 'error');
}

// Render
{
  const Page = craftComponent('RvRender', () => a('x', { data: one }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute(
      'rvstart',
      {
        ...loadCraftComponent(async () => Empty),
        canActivate: function* () {
          return yield* fail();
        },
        handleNavigations: {
          x: (d) => {
            exact<Exact<typeof d, A>>();
            return target(d, 'x');
          },
        },
      },
      {
        FAIL: craftExceptionHandler(function* ({ renderComponent }) {
          return renderComponent({ component: Page });
        }),
      },
    ),
  ]);
  verify('Render', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}
{
  const Page = craftComponent('RvReactive', () =>
    a('x', { data: Rv.current }, 'A'),
  );
  const { reactRoutes } = craftRoutes('react', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A | B>>();
          return target(d);
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  for (const next of [two, null, undefined])
    for (const immediate of [false, true])
      it(
        'live ' + JSON.stringify(next) + ' immediate ' + immediate,
        async () => {
          const { el } = await mount(reactRoutes.toRoutes());
          const link = () => el.querySelector('a')!;
          await expect
            .poll(() => link()?.getAttribute('href'))
            .toBe('/rv/x' + encode(one));
          live.set(next);
          const url = next ? '/rv/x' + encode(next) : null;
          if (!immediate)
            await expect.poll(() => link().getAttribute('href')).toBe(url);
          const href = link().getAttribute('href');
          const taken = !link().dispatchEvent(
            new MouseEvent('click', { bubbles: true, cancelable: true }),
          );
          await new Promise((r) => setTimeout(r, 20));
          expect([href, taken, window.location.pathname]).toStrictEqual([
            url,
            !!next,
            url ?? '/rvstart',
          ]);
        },
      );
  it('ssr hydrate', async () => {
    const config = uncheckedAppConfig({
      providers: [
        provideCraftRootComponent(App),
        provideCraftRouter(reactRoutes.toRoutes()),
      ],
    });
    const { html, rootHtml } = await renderCraft({ config, url: '/rvstart' });
    expect(rootHtml).toContain('href="/rv/x' + encode(one) + '"');
    window.history.replaceState(null, '', '/rvstart');
    document.body.innerHTML = new DOMParser().parseFromString(
      html,
      'text/html',
    ).body.innerHTML;
    const link = document.querySelector('a')!;
    const ref = await hydrateCraft({ config });
    cleanup.push(() => ref.destroy());
    expect(document.querySelector('a')).toBe(link);
    live.set(two);
    await expect
      .poll(() => link.getAttribute('href'))
      .toBe('/rv/x' + encode(two));
    link.click();
    await expect
      .poll(() => window.location.pathname)
      .toBe('/rv/x' + encode(two));
  });
}
{
  const Page = craftComponent('RvTag', function* () {
    return yield* fail().pipe(
      catchTag('FAIL', function* () {
        return Leaf();
      }),
    );
  });
  const { tagRoutes } = craftRoutes('tag', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d);
        },
      },
    }),
  ]);
  verify('CatchTag', tagRoutes.toRoutes(), [one]);
}
{
  const Page = craftComponent('RvHandlerLive', () => Leaf());
  const { reactRoutes } = craftRoutes('react', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: function* (d) {
          exact<Exact<typeof d, A>>();
          const choice = yield* Rv.choice();
          return { to: 'rv/:id', params: { id: choice + d.id } };
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  it('handler immediate', async () => {
    const { el } = await mount(reactRoutes.toRoutes());
    const link = () => el.querySelector('a')!;
    await expect.poll(() => link()?.getAttribute('href')).toBe('/rv/aa');
    mode.set('b');
    const href = link().getAttribute('href');
    link().click();
    await new Promise((r) => setTimeout(r, 20));
    expect([href, window.location.pathname]).toEqual(['/rv/ba', '/rv/ba']);
  });
}
function application<const T extends readonly CraftCompiledRoute[]>(routes: T) {
  return craftAppConfig().pipe(
    withProviders(() => [
      provideCraftRootComponent(App),
      provideCraftRouter(routes),
    ]),
  );
}
function refused(
  k: string,
  routes: readonly CraftCompiledRoute[],
  message: RegExp,
  path = '/rvstart',
) {
  it(k, async () => {
    const config = uncheckedAppConfig({
      providers: [provideCraftRootComponent(App), provideCraftRouter(routes)],
    });
    await expect(renderCraft({ config, url: path })).rejects.toThrow(message);
  });
}
const { GlobalRv } = craftService(
  { name: 'GlobalRv', providedIn: 'global' },
  function* () {
    yield* state('item', one);
  },
);

// DirectUndefined
{
  const Page = craftComponent('RvDirectUndefined', () =>
    // @ts-expect-error DirectUndefined (TS2345)
    a('x', { data: undefined }, 'Z'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, {}>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('DirectUndefined', reviewRoutes.toRoutes(), [{}], [], '/rvstart');
}

// NoProps
{
  const Page = craftComponent('RvNoProps', () => a('x', null, 'Z'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, {}>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('NoProps', reviewRoutes.toRoutes(), [{}], [], '/rvstart');
}

// Inline
{
  const Page = craftComponent('RvInline', () =>
    a('x', { data: { id: 'a' } }, 'Z'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, { readonly id: 'a' }>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Inline', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// OptionalHref
{
  const Page = craftComponent('RvOptionalHref', () =>
    a('x', { data: one, ...(mode() === 'a' ? {} : { href: '/other' }) }, 'A'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('OptionalHref', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// OptionalData
{
  const Page = craftComponent('RvOptionalData', () =>
    a('x', { ...(mode() === 'a' ? { data: one } : {}) }, 'A'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A | {}>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('OptionalData', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// OptionalField
{
  const sometimes: { data?: A } = { data: one };
  const Page = craftComponent('RvOptionalField', () =>
    a('x', mode() === 'a' ? sometimes : {}, 'A'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A | {}>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('OptionalField', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// UnknownRename
{
  const Page = craftComponent('RvUnknownRename', () =>
    // @ts-expect-error UnknownRename (TS2769, TS2322)
    Leaf().pipe(renameNavigations({ oops: 'y' })),
  );
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error UnknownRename (TS2322)
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      // @ts-expect-error UnknownRename (TS2322)
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('UnknownRename', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Extra
{
  const Page = craftComponent('RvExtra', () => a('x', { data: one }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error Extra (TS2322)
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
        // @ts-expect-error Extra (TS2322)
        oops: () => ({ to: 'rvstart' }),
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Extra', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// UnionBoth
{
  const Page = craftComponent('RvUnionBoth', () =>
    Leaf().pipe(renameNavigations({ x: mode() === 'a' ? 'y' : 'z' })),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        y: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'y');
        },
        z: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'z');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('UnionBoth', reviewRoutes.toRoutes(), [one], ['y'], '/rvstart');
}

// RowDirect
{
  const Page = craftComponent('RvRowDirect', () =>
    forNode([one], { track: () => 1 }, (row) => a('x', { data: row }, 'A')),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('RowDirect', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

const D1 = craftComponent('RvD1', () => Leaf());
const D2 = craftComponent('RvD2', () => D1());
const D3 = craftComponent('RvD3', () => D2());
const D4 = craftComponent('RvD4', () => D3());
const D5 = craftComponent('RvD5', () => D4());
// DeepFive
{
  const Page = craftComponent('RvDeepFive', () => D5());
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('DeepFive', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// Many
{
  const Page = craftComponent('RvMany', () =>
    div([
      a('n0', { data: one }, 'A'),
      a('n1', { data: one }, 'A'),
      a('n2', { data: one }, 'A'),
      a('n3', { data: one }, 'A'),
      a('n4', { data: one }, 'A'),
      a('n5', { data: one }, 'A'),
      a('n6', { data: one }, 'A'),
      a('n7', { data: one }, 'A'),
      a('n8', { data: one }, 'A'),
      a('n9', { data: one }, 'A'),
      a('n10', { data: one }, 'A'),
      a('n11', { data: one }, 'A'),
      a('n12', { data: one }, 'A'),
      a('n13', { data: one }, 'A'),
      a('n14', { data: one }, 'A'),
      a('n15', { data: one }, 'A'),
      a('n16', { data: one }, 'A'),
      a('n17', { data: one }, 'A'),
      a('n18', { data: one }, 'A'),
      a('n19', { data: one }, 'A'),
      a('n20', { data: one }, 'A'),
      a('n21', { data: one }, 'A'),
      a('n22', { data: one }, 'A'),
      a('n23', { data: one }, 'A'),
      a('n24', { data: one }, 'A'),
      a('n25', { data: one }, 'A'),
      a('n26', { data: one }, 'A'),
      a('n27', { data: one }, 'A'),
      a('n28', { data: one }, 'A'),
      a('n29', { data: one }, 'A'),
    ]),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        n0: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n0');
        },
        n1: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n1');
        },
        n2: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n2');
        },
        n3: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n3');
        },
        n4: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n4');
        },
        n5: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n5');
        },
        n6: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n6');
        },
        n7: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n7');
        },
        n8: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n8');
        },
        n9: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n9');
        },
        n10: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n10');
        },
        n11: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n11');
        },
        n12: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n12');
        },
        n13: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n13');
        },
        n14: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n14');
        },
        n15: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n15');
        },
        n16: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n16');
        },
        n17: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n17');
        },
        n18: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n18');
        },
        n19: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n19');
        },
        n20: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n20');
        },
        n21: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n21');
        },
        n22: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n22');
        },
        n23: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n23');
        },
        n24: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n24');
        },
        n25: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n25');
        },
        n26: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n26');
        },
        n27: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n27');
        },
        n28: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n28');
        },
        n29: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'n29');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify(
    'Many',
    reviewRoutes.toRoutes(),
    [
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
      one,
    ],
    [
      'n0',
      'n1',
      'n2',
      'n3',
      'n4',
      'n5',
      'n6',
      'n7',
      'n8',
      'n9',
      'n10',
      'n11',
      'n12',
      'n13',
      'n14',
      'n15',
      'n16',
      'n17',
      'n18',
      'n19',
      'n20',
      'n21',
      'n22',
      'n23',
      'n24',
      'n25',
      'n26',
      'n27',
      'n28',
      'n29',
    ],
    '/rvstart',
  );
}

{
  const { hundredRoutes } = craftRoutes('hundred', [
    craftRoute('test0', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test1', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test2', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test3', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test4', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test5', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test6', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test7', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test8', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test9', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test10', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test11', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test12', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test13', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test14', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test15', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test16', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test17', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test18', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test19', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test20', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test21', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test22', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test23', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test24', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test25', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test26', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test27', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test28', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test29', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test30', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test31', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test32', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test33', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test34', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test35', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test36', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test37', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test38', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test39', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test40', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test41', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test42', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test43', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test44', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test45', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test46', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test47', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test48', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test49', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test50', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test51', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test52', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test53', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test54', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test55', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test56', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test57', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test58', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test59', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test60', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test61', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test62', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test63', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test64', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test65', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test66', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test67', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test68', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test69', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test70', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test71', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test72', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test73', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test74', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test75', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test76', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test77', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test78', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test79', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test80', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test81', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test82', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test83', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test84', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test85', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test86', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test87', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test88', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test89', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test90', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test91', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test92', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test93', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test94', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test95', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test96', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test97', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test98', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
    craftRoute('test99', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
  ]);
  for (let i = 0; i < 100; i++)
    verify('Hundred' + i, hundredRoutes.toRoutes(), [one], [], '/test' + i);
}

// Global
{
  const Page = craftComponent('RvGlobal', () => a('x', { data: one }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: function* (d) {
          exact<Exact<typeof d, A>>();
          const item = yield* GlobalRv.item();
          return target(item);
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Global', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// GenLocal
{
  const Page = craftComponent('RvGenLocal', () =>
    handleNavigations(Leaf(), {
      x: function* (d) {
        exact<Exact<typeof d, A>>();
        const item = yield* Rv.item();
        return target(item);
      },
    }),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
    }).withProviders(() => [provideRv()]),
  ]);
  verify('GenLocal', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

{
  const { childRoutes } = craftRoutes('child', [
    craftRoute('sub', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: function* (d) {
          exact<Exact<typeof d, A>>();
          const item = yield* Rv.item();
          return target(item);
        },
      },
    }),
  ]);
  // Inherited
  {
    const Page = craftComponent('RvInherited', () =>
      a('x', { data: one }, 'A'),
    );
    const { reviewRoutes } = craftRoutes('review', [
      craftRoute('rvstart', {
        ...loadCraftComponent(async () => App),
        children: childRoutes.toRoutes(),
      }).withProviders(() => [provideRv()]),
    ]);
    verify('Inherited', reviewRoutes.toRoutes(), [one], [], '/rvstart/sub');
  }
}

// OmitAny
{
  const Page = craftComponent('RvOmitAny', () => div([Leaf() as any]));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', { ...loadCraftComponent(async () => Page) }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused('OmitAny', reviewRoutes.toRoutes(), /not answered/, '/rvstart');
}

// OmitNode
{
  const Page = craftComponent('RvOmitNode', () =>
    (() => {
      const n: CraftNode = Leaf();
      return div([n]);
    })(),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', { ...loadCraftComponent(async () => Page) }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused('OmitNode', reviewRoutes.toRoutes(), /not answered/, '/rvstart');
}

// OmitChild
{
  const Page = craftComponent('RvOmitChild', () =>
    (() => {
      const n: CraftNodeChild = Leaf();
      return div([n]);
    })(),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', { ...loadCraftComponent(async () => Page) }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused('OmitChild', reviewRoutes.toRoutes(), /not answered/, '/rvstart');
}

// OmitHref
{
  const Page = craftComponent('RvOmitHref', () =>
    a('x', { data: one, ...(mode() === 'a' ? {} : { href: '/other' }) }, 'A'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error OmitHref (TS2345)
    craftRoute('rvstart', { ...loadCraftComponent(async () => Page) }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error OmitHref (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused('OmitHref', reviewRoutes.toRoutes(), /not answered/, '/rvstart');
}

// OmitDynamic
{
  const Page = craftComponent('RvOmitDynamic', () =>
    // @ts-expect-error OmitDynamic (TS2769, TS2322)
    Leaf().pipe(renameNavigations({ x: 'y' as string })),
  );
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error OmitDynamic (TS2345)
    craftRoute('rvstart', { ...loadCraftComponent(async () => Page) }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error OmitDynamic (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused('OmitDynamic', reviewRoutes.toRoutes(), /not answered/, '/rvstart');
}

// OmitNull
{
  const Page = craftComponent('RvOmitNull', () => a('x', null, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error OmitNull (TS2345)
    craftRoute('rvstart', { ...loadCraftComponent(async () => Page) }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error OmitNull (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused('OmitNull', reviewRoutes.toRoutes(), /not answered/, '/rvstart');
}

// OmitNormal
{
  const Page = craftComponent('RvOmitNormal', () => Leaf());
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error OmitNormal (TS2345)
    craftRoute('rvstart', { ...loadCraftComponent(async () => Page) }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error OmitNormal (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused('OmitNormal', reviewRoutes.toRoutes(), /not answered/, '/rvstart');
}

// OmitLocalService
{
  const Page = craftComponent('RvOmitLocalService', () =>
    handleNavigations(Leaf(), {
      x: function* (d) {
        exact<Exact<typeof d, A>>();
        const item = yield* Rv.item();
        return target(item);
      },
    }),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', { ...loadCraftComponent(async () => Page) }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error OmitLocalService (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused(
    'OmitLocalService',
    reviewRoutes.toRoutes(),
    /Rv|provider/i,
    '/rvstart',
  );
}

// OmitRouteService
{
  const Page = craftComponent('RvOmitRouteService', () => Leaf());
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: function* (d) {
          exact<Exact<typeof d, A>>();
          const item = yield* Rv.item();
          return target(item);
        },
      },
    }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error OmitRouteService (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused(
    'OmitRouteService',
    reviewRoutes.toRoutes(),
    /Rv|provider/i,
    '/rvstart',
  );
}

// OmitParentService
{
  const { subRoutes } = craftRoutes('sub', [
    craftRoute('sub', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: { x: parentRoute },
    }),
  ]);
  const Page = craftComponent('RvOmitParentService', () => App());
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      children: subRoutes.toRoutes(),
      handleNavigations: {
        x: function* (d) {
          exact<Exact<typeof d, A>>();
          const item = yield* Rv.item();
          return target(item);
        },
      },
    }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error OmitParentService (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused(
    'OmitParentService',
    reviewRoutes.toRoutes(),
    /Rv|provider/i,
    '/rvstart/sub',
  );
}

// OmitField
{
  const Page = craftComponent('RvOmitField', () =>
    a('x', { data: Rv.item }, 'A'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error OmitField (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused('OmitField', reviewRoutes.toRoutes(), /Rv|provider/i, '/rvstart');
}

// OmitPartial
{
  const Page = craftComponent('RvOmitPartial', () =>
    div([a('x', { data: one }, 'A'), a('y', { data: two }, 'B')]),
  );
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error OmitPartial (TS2322)
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      // @ts-expect-error OmitPartial (TS2322)
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error OmitPartial (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused('OmitPartial', reviewRoutes.toRoutes(), /not answered/, '/rvstart');
}

// OmitUndefined
{
  const Page = craftComponent('RvOmitUndefined', () =>
    // @ts-expect-error OmitUndefined (TS2345)
    a('x', { data: undefined }, 'Z'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      // @ts-expect-error OmitUndefined (TS2322)
      handleNavigations: { x: (d: B) => target(d.sku.toFixed()) },
    }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused('OmitUndefined', reviewRoutes.toRoutes(), /toFixed/, '/rvstart');
}

// OmitWrongPath
{
  const Page = craftComponent('RvOmitWrongPath', () =>
    a('x', { data: one }, 'A'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error OmitWrongPath (TS2322)
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error OmitWrongPath (TS2322)
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return { to: 'wrong' };
        },
      },
    }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error OmitWrongPath (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  it('WrongPath', async () => {
    const { el } = await mount(reviewRoutes.toRoutes());
    await expect
      .poll(() => el.querySelector('a')?.getAttribute('href'))
      .toBe('/wrong');
    el.querySelector('a')!.click();
    await expect.poll(() => window.location.pathname).toBe('/wrong');
  });
}

// OmitWrongParams
{
  const Page = craftComponent('RvOmitWrongParams', () =>
    a('x', { data: one }, 'A'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error OmitWrongParams (TS2322)
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error OmitWrongParams (TS2322)
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return { to: 'rv/:id', params: { bad: d.id } };
        },
      },
    }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error OmitWrongParams (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused('WrongParams', reviewRoutes.toRoutes(), /Missing route param/);
}

// OmitWrongBack
{
  const Page = craftComponent('RvOmitWrongBack', () =>
    a('x', { data: one }, 'A'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return historyBack({
            // @ts-expect-error OmitWrongBack (TS2353)
            fallback: { to: 'rv/:id', params: { bad: d.id } },
          });
        },
      },
    }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused('WrongBack', reviewRoutes.toRoutes(), /Missing route param/);
}

// OmitWrongGen
{
  const Page = craftComponent('RvOmitWrongGen', () =>
    a('x', { data: one }, 'A'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error OmitWrongGen (TS2322)
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error OmitWrongGen (TS2322)
        x: function* (d) {
          exact<Exact<typeof d, A>>();
          yield* GlobalRv.item();
          return { to: 'wrong' };
        },
      },
    }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error OmitWrongGen (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  it('WrongGen', async () => {
    const { el } = await mount(reviewRoutes.toRoutes());
    await expect
      .poll(() => el.querySelector('a')?.getAttribute('href'))
      .toBe('/wrong');
    el.querySelector('a')!.click();
    await expect.poll(() => window.location.pathname).toBe('/wrong');
  });
}

// LoadMissing
{
  const { subRoutes } = craftRoutes('sub', [
    craftRoute('sub', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: { x: parentRoute },
    }),
  ]);
  const parent = craftRoute('rvstart', {
    ...loadCraftComponent(async () => App),
    loadChildren: async () => subRoutes,
    handleNavigations: {
      x: function* (d) {
        exact<Exact<typeof d, A>>();
        const item = yield* Rv.item();
        return target(item);
      },
    },
  });
  const { reviewRoutes } = craftRoutes('review', [parent]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error LoadMissing (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;

  exact<
    Exact<
      keyof (typeof reviewRoutes.META_DATA)[0]['missingProvider'],
      'CraftRouter' | 'Rv'
    >
  >();
  exact<Exact<keyof (typeof reviewRoutes.META_DATA)[0]['deps'], 'Rv'>>();
  refused(
    'LoadMissing',
    reviewRoutes.toRoutes(),
    /Rv|provider/i,
    '/rvstart/sub',
  );
}

// ArrMissing
{
  const { subRoutes } = craftRoutes('sub', [
    craftRoute('sub', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: { x: parentRoute },
    }),
  ]);
  const parent = craftRoute('rvstart', {
    ...loadCraftComponent(async () => App),
    loadChildren: async () => subRoutes.toRoutes(),
    handleNavigations: {
      x: function* (d) {
        exact<Exact<typeof d, A>>();
        const item = yield* Rv.item();
        return target(item);
      },
    },
  });
  const { reviewRoutes } = craftRoutes('review', [parent]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error ArrMissing (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;

  exact<
    Exact<
      keyof (typeof reviewRoutes.META_DATA)[0]['missingProvider'],
      'CraftRouter' | 'Rv'
    >
  >();
  exact<Exact<keyof (typeof reviewRoutes.META_DATA)[0]['deps'], 'Rv'>>();
  refused(
    'ArrMissing',
    reviewRoutes.toRoutes(),
    /Rv|provider/i,
    '/rvstart/sub',
  );
}

// ParentExplicit
{
  const { subRoutes } = craftRoutes('sub', [
    craftRoute('sub', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: { x: parentRoute },
    }),
  ]);
  const parent = craftRoute('rvstart', {
    ...loadCraftComponent(async () => App),
    children: subRoutes.toRoutes(),
    handleNavigations: {
      x: function* (d: A) {
        exact<Exact<typeof d, A>>();
        const item = yield* Rv.item();
        return target(item);
      },
    },
  });
  const { reviewRoutes } = craftRoutes('review', [parent]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error ParentExplicit (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;

  exact<
    Exact<
      keyof (typeof reviewRoutes.META_DATA)[0]['missingProvider'],
      'CraftRouter' | 'Rv'
    >
  >();
  exact<Exact<keyof (typeof reviewRoutes.META_DATA)[0]['deps'], 'Rv'>>();
  refused(
    'ParentExplicit',
    reviewRoutes.toRoutes(),
    /Rv|provider/i,
    '/rvstart/sub',
  );
}

// ParentShort
{
  const { subRoutes } = craftRoutes('sub', [
    craftRoute('sub', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: { x: parentRoute },
    }),
  ]);
  const parent = craftRoute('rvstart', {
    ...loadCraftComponent(async () => App),
    children: subRoutes.toRoutes(),
    handleNavigations: {
      x: function* (d) {
        exact<Exact<typeof d, A>>();
        const item = yield* Rv.item();
        return { to: 'rv/:id', params: { id: item.id } };
      },
    },
  });
  const { reviewRoutes } = craftRoutes('review', [parent]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error ParentShort (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;

  exact<
    Exact<
      keyof (typeof reviewRoutes.META_DATA)[0]['missingProvider'],
      'CraftRouter' | 'Rv'
    >
  >();
  exact<Exact<keyof (typeof reviewRoutes.META_DATA)[0]['deps'], 'Rv'>>();
  refused(
    'ParentShort',
    reviewRoutes.toRoutes(),
    /Rv|provider/i,
    '/rvstart/sub',
  );
}

// OptionalDataNo
{
  const Page = craftComponent('RvOptionalDataNo', () =>
    a('x', { ...(mode() === 'b' ? { data: one } : {}) }, 'A'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A | {}>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('OptionalDataNo', reviewRoutes.toRoutes(), [{}], [], '/rvstart');
}

// Below
{
  const Page = craftComponent('RvBelow', () =>
    handleNavigations(Leaf().pipe(renameNavigations({ x: 'y' })), {
      y: (d) => {
        exact<Exact<typeof d, A>>();
        return target(d, 'y');
      },
    }),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', { ...loadCraftComponent(async () => Page) }),
  ]);
  verify('Below', reviewRoutes.toRoutes(), [one], ['y'], '/rvstart');
}

// Above
{
  const Page = craftComponent('RvAbove', () =>
    handleNavigations(
      div([a('x', { data: one }, 'A'), a('y', { data: two }, 'B')]),
      {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    ).pipe(renameNavigations({ y: 'q' })),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        q: (d) => {
          exact<Exact<typeof d, B>>();
          return target(d, 'q');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('Above', reviewRoutes.toRoutes(), [one, two], ['x', 'q'], '/rvstart');
}

// ButtonRename
{
  const Page = craftComponent('RvButtonRename', () =>
    button(
      {
        type: 'button',
        *click() {
          yield* navigate('old', one);
        },
      },
      'go',
    ).pipe(renameNavigations({ old: 'x' })),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('ButtonRename', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// LocalMix
{
  const Page = craftComponent('RvLocalMix', () =>
    handleNavigations(
      div([a('x', { data: one }, 'A'), a('y', { data: two }, 'B')]),
      {
        x: function* (d) {
          exact<Exact<typeof d, A>>();
          const item = yield* Rv.item();
          return target(item);
        },
        y: (d) => {
          exact<Exact<typeof d, B>>();
          return target(d, 'y');
        },
      },
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
    }).withProviders(() => [provideRv()]),
  ]);
  verify(
    'LocalMix',
    reviewRoutes.toRoutes(),
    [one, two],
    ['x', 'y'],
    '/rvstart',
  );
}

// RowPair
{
  const Page = craftComponent('RvRowPair', () =>
    forNode([one, two], { track: (_, i) => i }, (row) =>
      a('x', { data: row }, 'A'),
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A | B>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('RowPair', reviewRoutes.toRoutes(), [one, two], [], '/rvstart');
}

// NewName
{
  const Page = craftComponent('RvNewName', () =>
    Leaf().pipe(renameNavigations({ x: mode() === 'a' ? 'y' : 'z' })),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        y: () => target(one, 'y'),
        z: () => target(one, 'z'),
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('NewName', reviewRoutes.toRoutes(), [one], ['y'], '/rvstart');
}

// StringName
{
  const Page = craftComponent('RvStringName', () =>
    // @ts-expect-error StringName (TS2769, TS2322)
    Leaf().pipe(renameNavigations({ x: 'y' as string })),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: { y: () => target(one, 'y') },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('StringName', reviewRoutes.toRoutes(), [one], ['y'], '/rvstart');
}

// StringTypo
{
  const name = 'y' as string;
  const Page = craftComponent('RvStringTypo', () =>
    // @ts-expect-error StringTypo (TS2769, TS2322)
    Leaf().pipe(renameNavigations({ x: name })),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: { oops: () => target(one) },
    }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error StringTypo (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused('StringTypo', reviewRoutes.toRoutes(), /not answered/);
}

// ButtonEmpty
{
  const Page = craftComponent('RvButtonEmpty', () =>
    button(
      {
        type: 'button',
        *click() {
          yield* navigate('x');
        },
      },
      'go',
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, {}>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('ButtonEmpty', reviewRoutes.toRoutes(), [{}], [], '/rvstart');
}

// ButtonInline
{
  const Page = craftComponent('RvButtonInline', () =>
    button(
      {
        type: 'button',
        *click() {
          yield* navigate('x', { id: 'a' });
        },
      },
      'go',
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, { id: string }>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('ButtonInline', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// ButtonPair
{
  const Page = craftComponent('RvButtonPair', () =>
    div([
      a('x', { data: one }, 'A'),
      button(
        {
          type: 'button',
          *click() {
            yield* navigate('x', two);
          },
        },
        'go',
      ),
    ]),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A | B>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('ButtonPair', reviewRoutes.toRoutes(), [one, two], [], '/rvstart');
}

// ButtonUndefined
{
  const Page = craftComponent('RvButtonUndefined', () =>
    button(
      {
        type: 'button',
        *click() {
          // @ts-expect-error ButtonUndefined (TS2345)
          yield* navigate('x', undefined);
        },
      },
      'go',
    ),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          // @ts-expect-error ButtonUndefined (TS2344)
          exact<Exact<typeof d, {}>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('ButtonUndefined', reviewRoutes.toRoutes(), [{}], [], '/rvstart');
}

// DirectNull
{
  const Page = craftComponent('RvDirectNull', () =>
    // @ts-expect-error DirectNull (TS2322)
    a('x', { data: null }, 'Z'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, {}>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('DirectNull', reviewRoutes.toRoutes(), [{}], [], '/rvstart');
}

// FieldObject
{
  const Page = craftComponent('RvFieldObject', () =>
    a('x', { data: { item: Rv.item } }, 'A'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, { readonly item: typeof Rv.item }>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify(
    'FieldObject',
    reviewRoutes.toRoutes(),
    [{ item: Rv.item }],
    [],
    '/rvstart',
  );
}

// InlineGenerator
{
  const Page = craftComponent('RvInlineGenerator', () =>
    a('x', { data: one }, 'A'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: function* (d) {
          exact<Exact<typeof d, A>>();
          const item = yield* Rv.item();
          observed.push(d);
          return { to: 'rv/:id', params: { id: 'x' + encode(item) } };
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('InlineGenerator', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// HandlerException
{
  const Page = craftComponent('RvHandlerException', () =>
    a('x', { data: one }, 'A'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error HandlerException (TS2322)
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error HandlerException (TS2322)
        x: function* (d) {
          exact<Exact<typeof d, A>>();
          yield* fail();
          return target(d);
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  refused('HandlerException', reviewRoutes.toRoutes(), /FAIL/);
}

// PriorHistory
{
  const Start = craftComponent('RvPrior', () =>
    a('next', { data: one }, 'next'),
  );
  const { priorRoutes } = craftRoutes('prior', [
    craftRoute('before', {
      ...loadCraftComponent(async () => Start),
      handleNavigations: {
        next: (d) => {
          exact<Exact<typeof d, A>>();
          return { to: 'rvstart' };
        },
      },
    }),
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return historyBack({ fallback: target(d) });
        },
      },
    }),
  ]);
  it('prior', async () => {
    const { el } = await mount(priorRoutes.toRoutes(), '/before');
    const link = () => el.querySelector('a')!;
    await expect.poll(() => link()?.getAttribute('href')).toBe('/rvstart');
    link().click();
    await expect
      .poll(() => link()?.getAttribute('href'))
      .toBe('/rv/x' + encode(one));
    link().click();
    await expect.poll(() => window.location.pathname).toBe('/before');
  });
}

// FromRoute
{
  let caught = '';
  const { SvcFromRoute, provideSvcFromRoute } = craftService(
    { name: 'SvcFromRoute', providedIn: 'toProvide' },
    function* () {
      yield* craftMethod('go', function* () {
        yield* navigate('x', one);
      });
    },
  );
  const Child = craftComponent('RvChildFromRoute', function* () {
    const svc = yield* SvcFromRoute();
    return button(
      {
        type: 'button',
        click: () => {
          try {
            svc.go();
          } catch (e) {
            caught = String(e);
          }
        },
      },
      'go',
    );
  });
  const Page = craftComponent('RvPageFromRoute', () => Child());
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideSvcFromRoute()]),
  ]);
  const config = application(reviewRoutes.toRoutes());
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  verify('FromRoute', reviewRoutes.toRoutes(), [one]);
}

// FromGlobal
{
  let caught = '';
  const { SvcFromGlobal } = craftService(
    { name: 'SvcFromGlobal', providedIn: 'global' },
    // @ts-expect-error FromGlobal (TS2769)
    function* () {
      yield* craftMethod('go', function* () {
        yield* navigate('x', one);
      });
    },
  );
  const Child = craftComponent('RvChildFromGlobal', function* () {
    const svc = yield* SvcFromGlobal();
    return button(
      {
        type: 'button',
        click: () => {
          try {
            // @ts-expect-error FromGlobal (TS18046)
            svc.go();
          } catch (e) {
            caught = String(e);
          }
        },
      },
      'go',
    );
  });
  const Page = craftComponent('RvPageFromGlobal', () => Child());
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error FromGlobal (TS2322)
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error FromGlobal (TS2322)
        x: (d) => {
          // @ts-expect-error FromGlobal (TS2344)
          exact<Exact<typeof d, A>>();
          return target(d, 'x');
        },
      },
    }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error FromGlobal (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  it('FromGlobal', async () => {
    const { el } = await mount(reviewRoutes.toRoutes());
    await expect.poll(() => !!el.querySelector('button')).toBe(true);
    el.querySelector('button')!.click();
    expect(caught).toContain('not answered');
  });
}

// AboveLocal
{
  let caught = '';
  const { SvcAboveLocal, provideSvcAboveLocal } = craftService(
    { name: 'SvcAboveLocal', providedIn: 'toProvide' },
    function* () {
      yield* craftMethod('go', function* () {
        yield* navigate('x', one);
      });
    },
  );
  const Child = craftComponent('RvChildAboveLocal', function* () {
    const svc = yield* SvcAboveLocal();
    return button(
      {
        type: 'button',
        click: () => {
          try {
            svc.go();
          } catch (e) {
            caught = String(e);
          }
        },
      },
      'go',
    );
  });
  const Page = craftComponent('RvPageAboveLocal', () =>
    handleNavigations(Child(), {
      // @ts-expect-error AboveLocal (TS2322)
      x: (d) => {
        exact<Exact<typeof d, A>>();
        return target(d, 'x');
      },
    }),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
    }).withProviders(() => [provideSvcAboveLocal()]),
  ]);
  const config = application(reviewRoutes.toRoutes());
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  it('AboveLocal', async () => {
    const { el } = await mount(reviewRoutes.toRoutes());
    await expect.poll(() => !!el.querySelector('button')).toBe(true);
    el.querySelector('button')!.click();
    expect(caught).toContain('not answered');
  });
}

// RenderOmitted
{
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvsafe', { ...loadCraftComponent(async () => Empty) }),
    craftRoute(
      'rvstart',
      // @ts-expect-error RenderOmitted (TS2345)
      {
        ...loadCraftComponent(async () => Empty),
        canActivate: function* () {
          return yield* fail();
        },
      },
      {
        FAIL: craftExceptionHandler(function* ({ renderComponent }) {
          return renderComponent({ component: Leaf });
        }),
      },
    ),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error RenderOmitted (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  it('RenderOmitted', async () => {
    await expect(
      renderCraftComponent(Leaf as never, {
        providers: provideCraftRouter(reviewRoutes.toRoutes()) as never,
      }),
    ).rejects.toThrow(/not answered/);
  });
}

// HandlerAwait
{
  const Page = craftComponent('RvHandlerAwait', () =>
    a('x', { data: one }, 'A'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error HandlerAwait (TS2322)
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error HandlerAwait (TS2322)
        x: function* (d) {
          exact<Exact<typeof d, A>>();
          const item = yield* craftAwait(Promise.resolve(d));
          return target(item);
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  refused('HandlerAwait', reviewRoutes.toRoutes(), /async driver/);
}

// HandlerCaught
{
  const Page = craftComponent('RvHandlerCaught', () =>
    a('x', { data: one }, 'A'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: function* (d) {
          exact<Exact<typeof d, A>>();
          yield* fail().pipe(
            catchTag('FAIL', function* () {
              return one;
            }),
          );
          return target(d);
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('HandlerCaught', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// HandlerWrongField
{
  const Page = craftComponent('RvHandlerWrongField', () =>
    a('x', { data: one }, 'A'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error HandlerWrongField (TS2322)
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        // @ts-expect-error HandlerWrongField (TS2322)
        x: function* (d) {
          exact<Exact<typeof d, A>>();
          const item = yield* Rv.item();
          return { to: 'rv/:id', params: { bad: item.id } };
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  refused('HandlerWrongField', reviewRoutes.toRoutes(), /Missing route param/);
}

// BadData
{
  const Page = craftComponent('RvBadData', () => a('x', { data: one }, 'A'));
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      // @ts-expect-error BadData (TS2322)
      handleNavigations: { x: (d: B) => target(d) },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('BadData', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// NoDataUnion
{
  const Page = craftComponent('RvNoDataUnion', () =>
    div([a('x', {}, 'Z'), a('x', { data: one }, 'A')]),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      // @ts-expect-error NoDataUnion (TS2322)
      handleNavigations: { x: (d: A) => target(d) },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('NoDataUnion', reviewRoutes.toRoutes(), [{}, one], [], '/rvstart');
}

// PairWrong
{
  const Page = craftComponent('RvPairWrong', () =>
    div([a('x', { data: one }, 'A'), a('x', { data: two }, 'B')]),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      // @ts-expect-error PairWrong (TS2322)
      handleNavigations: { x: (d: A) => target(d) },
    }).withProviders(() => [provideRv()]),
  ]);
  verify('PairWrong', reviewRoutes.toRoutes(), [one, two], [], '/rvstart');
}

// InlineNoData
{
  const Page = craftComponent('RvInlineNoData', () =>
    a('x', { data: () => undefined }, 'Z'),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: (d) => {
          exact<Exact<typeof d, never>>();
          return target(d, 'x');
        },
      },
    }).withProviders(() => [provideRv()]),
  ]);
  it('InlineNoData', async () => {
    const { el } = await mount(reviewRoutes.toRoutes());
    await expect.poll(() => !!el.querySelector('a')).toBe(true);
    const link = el.querySelector('a')!;
    expect(link.getAttribute('href')).toBeNull();
    link.click();
    expect(observed).toEqual([]);
  });
}

// ValidString
{
  const name = 'y' as string;
  const Page = craftComponent('RvValidString', () =>
    // @ts-expect-error ValidString (TS2769, TS2322)
    Leaf().pipe(renameNavigations({ x: name })),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: { y: (d: A) => target(d, 'y') },
    }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error ValidString (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  verify('ValidString', reviewRoutes.toRoutes(), [one], ['y']);
}
// CommonService
{
  const Page = craftComponent('RvCommonService', () =>
    div([Leaf(), CraftRouterOutlet()]),
  );
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Page),
      handleNavigations: {
        x: function* (d) {
          exact<Exact<typeof d, A>>();
          const item = yield* Rv.item();
          return target(item);
        },
      },
    }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error CommonService (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused('CommonService', reviewRoutes.toRoutes(), /RvServiceToken/);
}

// QueryHandler
{
  const { Loading, provideLoading } = craftService(
    { name: 'Loading', providedIn: 'toProvide' },
    function* () {
      const rows = yield* query('rows', {
        params: () => true as const,
        loader: async () => {
          await new Promise((r) => setTimeout(r, 25));
          return one;
        },
      });
      yield* craftComputed('selected', function* () {
        return yield* settled(rows);
      });
    },
  );
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error QueryHandler (TS2322)
    craftRoute('rvstart', {
      ...loadCraftComponent(async () => Leaf),
      handleNavigations: {
        // @ts-expect-error QueryHandler (TS2322)
        x: function* (d) {
          exact<Exact<typeof d, A>>();
          const item = yield* Loading.selected();
          return target(item);
        },
      },
    }).withProviders(() => [provideLoading()]),
  ]);
  it('QueryHandler', async () => {
    // Refused above; a cast would leave the link inactive, not break the page.
    const { el } = await mount(reviewRoutes.toRoutes());
    await expect.poll(() => !!el.querySelector('a')).toBe(true);
    expect(el.querySelector('a')!.hasAttribute('href')).toBe(false);
  });
}

// RawLazyAnswer
{
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error RawLazyAnswer (TS2322)
    craftRoute('rvstart', {
      loadComponent: async () => Leaf,
      handleNavigations: {
        // @ts-expect-error RawLazyAnswer (TS2322)
        x: (d) => {
          // @ts-expect-error RawLazyAnswer (TS2344)
          exact<Exact<typeof d, A>>();
          return target(d);
        },
      },
    }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error RawLazyAnswer (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  verify('RawLazyAnswer', reviewRoutes.toRoutes(), [one], [], '/rvstart');
}

// RawLazyOmit
{
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', { loadComponent: async () => Leaf }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error RawLazyOmit (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused('RawLazyOmit', reviewRoutes.toRoutes(), /not answered/, '/rvstart');
}

// RawArrayAnswer
{
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error RawArrayAnswer (TS2322)
    craftRoute('rvstart', {
      loadChildren: async () => [{ path: 'sub', component: Leaf }],
      handleNavigations: {
        // @ts-expect-error RawArrayAnswer (TS2322)
        x: (d) => {
          // @ts-expect-error RawArrayAnswer (TS2344)
          exact<Exact<typeof d, A>>();
          return target(d);
        },
      },
    }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error RawArrayAnswer (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  verify('RawArrayAnswer', reviewRoutes.toRoutes(), [one], [], '/rvstart/sub');
}

// RawArrayOmit
{
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      loadChildren: async () => [{ path: 'sub', component: Leaf }],
    }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error RawArrayOmit (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused(
    'RawArrayOmit',
    reviewRoutes.toRoutes(),
    /not answered/,
    '/rvstart/sub',
  );
}

// RawLoadAnswer
{
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error RawLoadAnswer (TS2322)
    craftRoute('rvstart', {
      loadChildren: async () => [
        { path: 'sub', ...loadCraftComponent(async () => Leaf) },
      ],
      handleNavigations: {
        // @ts-expect-error RawLoadAnswer (TS2322)
        x: (d) => {
          // @ts-expect-error RawLoadAnswer (TS2344)
          exact<Exact<typeof d, A>>();
          return target(d);
        },
      },
    }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error RawLoadAnswer (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  verify('RawLoadAnswer', reviewRoutes.toRoutes(), [one], [], '/rvstart/sub');
}

// RawLoadOmit
{
  const { reviewRoutes } = craftRoutes('review', [
    craftRoute('rvstart', {
      loadChildren: async () => [
        { path: 'sub', ...loadCraftComponent(async () => Leaf) },
      ],
    }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error RawLoadOmit (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused(
    'RawLoadOmit',
    reviewRoutes.toRoutes(),
    /not answered/,
    '/rvstart/sub',
  );
}

// MissingVariable
{
  const Page = craftComponent('RvMissingVariable', () =>
    (() => {
      const n = Leaf();
      return div([n]);
    })(),
  );
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error MissingVariable (TS2345)
    craftRoute('rvstart', { ...loadCraftComponent(async () => Page) }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error MissingVariable (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused('MissingVariable', reviewRoutes.toRoutes(), /not answered/);
}

// MissingMap
{
  const Page = craftComponent('RvMissingMap', () =>
    div([one].map((item) => a('x', { data: item }, 'A'))),
  );
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error MissingMap (TS2345)
    craftRoute('rvstart', { ...loadCraftComponent(async () => Page) }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error MissingMap (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused('MissingMap', reviewRoutes.toRoutes(), /not answered/);
}

// MissingSpread
{
  const Page = craftComponent('RvMissingSpread', () =>
    div([...(mode() === 'a' ? [Leaf()] : [])]),
  );
  const { reviewRoutes } = craftRoutes('review', [
    // @ts-expect-error MissingSpread (TS2345)
    craftRoute('rvstart', { ...loadCraftComponent(async () => Page) }),
  ]);
  const config = application(reviewRoutes.toRoutes());
  // @ts-expect-error MissingSpread (TS2322)
  const check: never = null! as CraftAppMissing<typeof config>;
  void check;
  refused('MissingSpread', reviewRoutes.toRoutes(), /not answered/);
}
