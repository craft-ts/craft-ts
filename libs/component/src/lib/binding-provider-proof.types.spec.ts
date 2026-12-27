// @vitest-environment jsdom
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  craftComputed,
  craftMethod,
  craftService,
  query,
  state,
  withProviders,
  type ComponentDepsOf,
  type RouteCheckedDI,
} from '@craft-ts/core';
import { asyncSlot, craftStyles } from '@craft-ts/style';
import {
  asyncStateNode,
  button,
  craftComponent,
  div,
  forNode,
  headingSection,
  ifNode,
  matchNode,
  p,
  section,
  sealComponent,
  span,
  type CraftComponent,
  type CraftNodeChild,
  type CraftNodeChildren,
  type Input,
  type PropsFromFactory,
} from '../index';
import { renderCraftComponent } from './testing';

// A service read from a binding is rendered inside the component, so it needs
// the same provider as a `yield*` in the component body. Each case below is
// one position a template can read a service from.

const slots = craftStyles('proof', { over: [asyncSlot.overlay] });

const { Page, providePage } = craftService(
  { name: 'Page', providedIn: 'toProvide' },
  function* () {
    const count = yield* state('count', 0, function* ({ update }) {
      yield* craftMethod('inc', () => update((value) => value + 1));
    });
    yield* craftComputed('total', function* () {
      return yield* count();
    });
    yield* craftComputed('title', () => 'Title');
    yield* craftComputed('on', () => true as boolean);
    yield* craftComputed('items', () => ['a', 'b']);
    yield* craftComputed('kind', () => 'a' as 'a' | 'b');
    yield* craftComputed(
      'shape',
      () => ({ type: 'a' }) as { type: 'a' } | { type: 'b' },
    );
  },
);
const { Other, provideOther } = craftService(
  { name: 'Other', providedIn: 'toProvide' },
  function* () {
    yield* craftComputed('title', () => 'Other');
  },
);
const { Glob } = craftService(
  { name: 'Glob', providedIn: 'global' },
  function* () {
    yield* craftComputed('title', () => 'Glob');
  },
);

const { Data, provideData } = craftService(
  { name: 'Data', providedIn: 'toProvide' },
  function* () {
    yield* query('users', {
      params: () => 'all' as string,
      loader: async () => [1],
    });
  },
);

type Proof<Component, Available extends string = 'Nothing'> = RouteCheckedDI<
  ComponentDepsOf<Component>,
  Available
>;
type NoPage = [
  'Missing provider for the Page service in this component. Fix: withProviders(() => [providePage()])',
];
type NoOther = [
  'Missing provider for the Other service in this component. Fix: withProviders(() => [provideOther()])',
];
type NoData = [
  'Missing provider for the Data service in this component. Fix: withProviders(() => [provideData()])',
];
type NoDataNorPage = [
  'Missing provider for the Data service in this component. Fix: withProviders(() => [provideData()])',
  'Missing provider for the Page service in this component. Fix: withProviders(() => [providePage()])',
];
type NoOtherNorPage = [
  'Missing provider for the Other service in this component. Fix: withProviders(() => [provideOther()])',
  'Missing provider for the Page service in this component. Fix: withProviders(() => [providePage()])',
];

const Badge = craftComponent('Badge', (i: { readonly label: Input<string> }) =>
  p(i.label),
);
const help = function* () {
  return `${yield* Page.total()}`;
};

const T00 = craftComponent('T', () => p(Page.title));
const T01 = craftComponent('T', () =>
  p(function* () {
    return `${yield* Page.total()}`;
  }),
);
const T02 = craftComponent('T', () =>
  div([
    p('a'),
    p(function* () {
      return `${yield* Page.total()}`;
    }),
  ]),
);
const T03 = craftComponent('T', () =>
  span(
    {
      title: function* () {
        return yield* Page.title();
      },
    },
    'x',
  ),
);
const T04 = craftComponent('T', () =>
  span(
    {
      class: function* () {
        return yield* Page.title();
      },
    },
    'x',
  ),
);
const T05 = craftComponent('T', () =>
  button(
    'b',
    {
      click: function* () {
        yield* Page.count.inc();
      },
    },
    '+',
  ),
);
const T06 = craftComponent('T', () =>
  button(
    'b',
    {
      *click() {
        yield* Page.count.inc();
      },
    },
    '+',
  ),
);
const T07 = craftComponent('T', () =>
  span('n', {}, function* () {
    return yield* Page.title();
  }),
);
const T08 = craftComponent('T', () =>
  Badge({
    label: function* () {
      return yield* Page.title();
    },
  }),
);
const T09 = craftComponent('T', () => Badge({ label: Page.title }));
const T10 = craftComponent('T', () =>
  div([
    ifNode(
      'c',
      function* () {
        return yield* Page.on();
      },
      () => p('x'),
    ),
  ]),
);
const T11 = craftComponent('T', () => div([ifNode(Page.on, () => p('x'))]));
const T12 = craftComponent('T', () =>
  div([
    ifNode(Glob.title, () =>
      p(function* () {
        return yield* Page.title();
      }),
    ),
  ]),
);
const T13 = craftComponent('T', () =>
  div([
    forNode(
      function* () {
        return yield* Page.items();
      },
      { track: (i) => i },
      () => p('x'),
    ),
  ]),
);
const T14 = craftComponent('T', () =>
  div([forNode(Page.items, { track: (i) => i }, () => p('x'))]),
);
const T15 = craftComponent('T', () =>
  div([
    forNode(
      () => ['a'],
      { track: (i) => i },
      () =>
        p(function* () {
          return yield* Page.title();
        }),
    ),
  ]),
);
const T16 = craftComponent('T', () =>
  div([matchNode.exhaustive(Page.kind, { a: () => p('a'), b: () => p('b') })]),
);
const T17 = craftComponent('T', () =>
  div([
    matchNode.exhaustive('a' as 'a' | 'b', {
      a: () =>
        p(function* () {
          return yield* Page.title();
        }),
      b: () => p('b'),
    }),
  ]),
);
const T18 = craftComponent('T', () =>
  p(function* () {
    const page = yield* Page();
    return yield* page.title();
  }),
);
const T19 = craftComponent('T', function* () {
  const page = yield* Page();
  return p(function* () {
    return yield* page.title();
  });
});
const T20 = craftComponent('T', () => p(help));
const T21 = craftComponent('T', () => p(() => Page.title()));
const T22 = craftComponent('T', () =>
  p(function* () {
    return `${yield* Page.title()}${yield* Other.title()}`;
  }),
);
const T23 = craftComponent(
  'T',
  () =>
    function* () {
      return yield* Page.title();
    },
);
const T24 = craftComponent('T', () => section([T01()]));
const T25 = sealComponent(T01);
const T26 = craftComponent('T', () =>
  headingSection([
    p(function* () {
      return yield* Page.title();
    }),
  ]),
);
const T27 = craftComponent('T', function* () {
  const computed = yield* craftComputed('c', function* () {
    return yield* Page.title();
  });
  return p(computed);
});
const T28 = craftComponent('T', function* () {
  yield* Glob();
  return p(function* () {
    return yield* Page.title();
  });
});

describe('a service read from a binding needs its provider', () => {
  it('T00: a shortcut bound as text', () => {
    const Provided = T00.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T00>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T00, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T01: a generator bound as text', () => {
    const Provided = T01.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T01>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T01, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T02: a generator among sibling children', () => {
    const Provided = T02.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T02>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T02, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T03: a generator bound to an attribute', () => {
    const Provided = T03.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T03>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T03, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T04: a generator bound to a class', () => {
    const Provided = T04.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T04>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T04, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T05: a generator event handler', () => {
    const Provided = T05.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T05>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T05, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T06: a generator method event handler', () => {
    const Provided = T06.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T06>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T06, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T07: a generator child of a named element', () => {
    const Provided = T07.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T07>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T07, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T08: a generator passed as a component input', () => {
    const Provided = T08.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T08>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T08, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T09: a shortcut passed as a component input', () => {
    const Provided = T09.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T09>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T09, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T10: a named generator condition of ifNode', () => {
    const Provided = T10.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T10>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T10, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T11: a shortcut condition of ifNode', () => {
    const Provided = T11.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T11>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T11, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T12: a binding inside an ifNode branch', () => {
    const Provided = T12.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T12>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T12, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T13: a generator source of forNode', () => {
    const Provided = T13.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T13>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T13, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T14: a shortcut source of forNode', () => {
    const Provided = T14.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T14>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T14, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T15: a binding inside a forNode row', () => {
    const Provided = T15.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T15>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T15, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T16: a shortcut source of matchNode', () => {
    const Provided = T16.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T16>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T16, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T17: a binding inside a matchNode branch', () => {
    const Provided = T17.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T17>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T17, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T18: the whole service yielded inside a binding', () => {
    const Provided = T18.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T18>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T18, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T19: the service yielded in the component body', () => {
    const Provided = T19.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T19>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T19, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T20: a generator helper function', () => {
    const Provided = T20.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T20>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T20, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T21: an arrow returning a member call', () => {
    const Provided = T21.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T21>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T21, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T22: two services in one binding', () => {
    const Provided = T22.pipe(
      withProviders(() => [providePage(), provideOther()]),
    );
    expectTypeOf<Proof<typeof T22>>().toEqualTypeOf<NoOtherNorPage>();
    expectTypeOf<Proof<typeof T22, 'Page' | 'Other'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T23: a generator as the whole template', () => {
    const Provided = T23.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T23>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T23, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T24: a child component reading from a binding', () => {
    const Provided = T24.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T24>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T24, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T25: a sealed component', () => {
    const Provided = T25.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T25>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T25, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T26: a binding under a heading section', () => {
    const Provided = T26.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T26>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T26, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T27: a computed declared in the component body', () => {
    const Provided = T27.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T27>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T27, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('T28: a generator body and a generator binding', () => {
    const Provided = T28.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof T28>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof T28, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });
});

describe('a binding adds no requirement it does not have', () => {
  it('asks nothing for a global service', () => {
    const Component = craftComponent('T', () =>
      p(function* () {
        return yield* Glob.title();
      }),
    );
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<true>();
  });

  it('asks only for the input that a binding reads', () => {
    const Component = craftComponent(
      'T',
      (i: { readonly label: Input<string> }) =>
        p(function* () {
          return yield* i.label();
        }),
    );
    const Parent = craftComponent('P', () =>
      section([
        Component({
          label: function* () {
            return 'x';
          },
        }),
      ]),
    );
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<
      ['Input "label" is not provided in this component']
    >();
    expectTypeOf<Proof<typeof Parent>>().toEqualTypeOf<true>();
  });

  it('keeps the service that a partial provider leaves out', () => {
    const Partial = T22.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof Partial>>().toEqualTypeOf<NoOther>();
  });

  it('accepts the provider of the parent', () => {
    const Parent = craftComponent('P', () => section([T01()])).pipe(
      withProviders(() => [providePage()]),
    );
    expectTypeOf<Proof<typeof Parent>>().toEqualTypeOf<true>();
  });

  it('asks nothing for static data, plain functions and input readers', () => {
    const format = (value: number) => `${value}`;
    const Component = craftComponent('T', () =>
      div([
        Badge({
          label: function* () {
            return 'a';
          },
        }),
        p(() => format(1)),
        forNode(['a', 'b'], { track: (i) => i }, (item) => p(item)),
      ]),
    );
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<true>();
  });
});

describe('every branch keeps its own requirement', () => {
  it('a single ifNode branch', () => {
    const Component = craftComponent('T', () =>
      div([
        ifNode(
          'c',
          function* () {
            return yield* Glob.title();
          },
          () => p('x'),
          () =>
            p(function* () {
              return yield* Page.title();
            }),
        ),
      ]),
    );
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof Component, 'Page'>>().toEqualTypeOf<true>();
  });

  it('both ifNode branches', () => {
    const Component = craftComponent('T', () =>
      div([
        ifNode(
          'c',
          function* () {
            return yield* Glob.title();
          },
          () =>
            p(function* () {
              return yield* Page.title();
            }),
          () =>
            p(function* () {
              return yield* Other.title();
            }),
        ),
      ]),
    );
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoOtherNorPage>();
  });

  it('the empty state of forNode, alone and beside the rows', () => {
    const EmptyOnly = craftComponent('T', () =>
      div([
        forNode(
          () => ['a'],
          {
            track: (i) => i,
            empty: () =>
              p(function* () {
                return yield* Page.title();
              }),
          },
          () => p('x'),
        ),
      ]),
    );
    const Both = craftComponent('T', () =>
      div([
        forNode(
          () => ['a'],
          {
            track: (i) => i,
            empty: () =>
              p(function* () {
                return yield* Page.title();
              }),
          },
          () =>
            p(function* () {
              return yield* Other.title();
            }),
        ),
      ]),
    );
    expectTypeOf<Proof<typeof EmptyOnly>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof Both>>().toEqualTypeOf<NoOtherNorPage>();
  });
});

describe('a source adds to what its branches read', () => {
  it('ifNode: the condition and the branch', () => {
    const Component = craftComponent('T', () =>
      div([ifNode(Page.on, () => p(Other.title))]),
    );
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoOtherNorPage>();
  });

  it('ifNode: a named shortcut condition', () => {
    const Component = craftComponent('T', () =>
      div([ifNode('c', Page.on, () => p('x'))]),
    );
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoPage>();
  });

  it('forNode: the source, the rows and the empty state', () => {
    const Rows = craftComponent('T', () =>
      div([forNode(Page.items, { track: (i) => i }, () => p(Other.title))]),
    );
    const Empty = craftComponent('T', () =>
      div([
        forNode(
          Page.items,
          { track: (i) => i, empty: () => p(Other.title) },
          () => p('x'),
        ),
      ]),
    );
    expectTypeOf<Proof<typeof Rows>>().toEqualTypeOf<NoOtherNorPage>();
    expectTypeOf<Proof<typeof Empty>>().toEqualTypeOf<NoOtherNorPage>();
  });

  it('matchNode: the source and a handler', () => {
    const Component = craftComponent('T', () =>
      div([
        matchNode.exhaustive(Page.kind, {
          a: () => p(Other.title),
          b: () => p('b'),
        }),
      ]),
    );
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoOtherNorPage>();
  });

  it('matchNode: a source written as a function', () => {
    const Generated = craftComponent('T', () =>
      div([
        matchNode.exhaustive(
          function* () {
            return yield* Page.kind();
          },
          { a: () => p('a'), b: () => p('b') },
        ),
      ]),
    );
    const Arrow = craftComponent('T', () =>
      div([
        matchNode.exhaustive(() => Page.kind(), {
          a: () => p('a'),
          b: () => p('b'),
        }),
      ]),
    );
    expectTypeOf<Proof<typeof Generated>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof Arrow>>().toEqualTypeOf<NoPage>();
  });

  it('as the whole template', () => {
    const Condition = craftComponent('T', () =>
      ifNode(Page.on, () => p(Other.title)),
    );
    const Rows = craftComponent('T', () =>
      forNode(Page.items, { track: (i) => i }, () => p(Other.title)),
    );
    const Match = craftComponent('T', () =>
      matchNode.exhaustive(Page.kind, {
        a: () => p(Other.title),
        b: () => p('b'),
      }),
    );
    expectTypeOf<Proof<typeof Condition>>().toEqualTypeOf<NoOtherNorPage>();
    expectTypeOf<Proof<typeof Rows>>().toEqualTypeOf<NoOtherNorPage>();
    expectTypeOf<Proof<typeof Match>>().toEqualTypeOf<NoOtherNorPage>();
  });

  it('keeps matchNode exhaustive over every form of source', () => {
    const one = { a: () => p('a') };
    // Type checks only: none of these calls is made.
    const _refused = () => [
      // @ts-expect-error `b` has no handler (static value).
      matchNode.exhaustive('a' as 'a' | 'b', one),
      // @ts-expect-error `b` has no handler (function).
      matchNode.exhaustive(() => 'a' as 'a' | 'b', one),
      // @ts-expect-error `b` has no handler (reactive value).
      matchNode.exhaustive(Page.kind, one),
      matchNode.exhaustive(
        { type: 'a' } as { type: 'a' } | { type: 'b' },
        'type',
        // @ts-expect-error `b` has no handler (discriminated value).
        one,
      ),
    ];
  });
});

const text = 'b' as string;
const optionalText = 'b' as string | undefined;
const count = 1 as number;
const flag = true as boolean;
const openChildren = null as unknown as CraftNodeChildren;
const openList = [] as readonly CraftNodeChild[];

describe('a sibling does not erase the need beside it', () => {
  it('a string', () => {
    const Component = craftComponent('T', () => div([p(Page.title), text]));
    const Provided = Component.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof Component, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('a string that may be undefined', () => {
    const Component = craftComponent('T', () =>
      div([p(Page.title), optionalText]),
    );
    const Provided = Component.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof Component, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('a number', () => {
    const Component = craftComponent('T', () => div([p(Page.title), count]));
    const Provided = Component.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof Component, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('an array of children', () => {
    const Component = craftComponent('T', () =>
      div([p(Page.title), [text, p('x')]]),
    );
    const Provided = Component.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof Component, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('the need inside an array', () => {
    const Component = craftComponent('T', () => div([text, [p(Page.title)]]));
    const Provided = Component.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof Component, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('a node or nothing', () => {
    const Component = craftComponent('T', () =>
      div([text, flag ? p(Page.title) : null]),
    );
    const Provided = Component.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof Component, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('a node or a string', () => {
    const Component = craftComponent('T', () =>
      div([p(Page.title), flag ? text : p('z')]),
    );
    const Provided = Component.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof Component, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('the need or a string', () => {
    const Component = craftComponent('T', () =>
      div([flag ? p(Page.title) : text]),
    );
    const Provided = Component.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof Component, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('children typed CraftNodeChildren', () => {
    const Component = craftComponent('T', () =>
      div([p(Page.title), openChildren]),
    );
    const Provided = Component.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof Component, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('children typed readonly CraftNodeChild[]', () => {
    const Component = craftComponent('T', () => div([p(Page.title), openList]));
    const Provided = Component.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof Component, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('two services around a string', () => {
    const Component = craftComponent('T', () =>
      div([p(Page.title), text, p(Other.title)]),
    );
    const Provided = Component.pipe(
      withProviders(() => [providePage(), provideOther()]),
    );
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoOtherNorPage>();
    expectTypeOf<
      Proof<typeof Component, 'Page' | 'Other'>
    >().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('a child component', () => {
    const Component = craftComponent('T', () => div([T00(), text]));
    const Provided = Component.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof Component, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('inside an ifNode branch', () => {
    const Component = craftComponent('T', () =>
      div([ifNode(Glob.title, () => [p(Page.title), text])]),
    );
    const Provided = Component.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof Component, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('inside a forNode row', () => {
    const Component = craftComponent('T', () =>
      div([
        forNode(
          () => ['a'],
          { track: (i) => i },
          () => div([p(Page.title), text]),
        ),
      ]),
    );
    const Provided = Component.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof Component, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('a child component whose contract is `any`', () => {
    const Loose: CraftComponent<
      PropsFromFactory<() => never>,
      any
    > = craftComponent('Loose', () => p('x'));
    const Component = craftComponent('T', () => div([Loose(), p(Page.title)]));
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof Component, 'Page'>>().toEqualTypeOf<true>();
  });

  it('still refuses a child component typed by hand', () => {
    const Erased: CraftComponent<PropsFromFactory<() => never>> = T00;
    const Component = craftComponent('T', () => div([Erased(), text]));
    expectTypeOf<Proof<typeof Component, 'Page'>>().toEqualTypeOf<
      [
        'The dependency contract of a component rendered in this component is unknown: the value is not a component, or a component was typed by hand. Pass the component itself to ComponentDepsOf, and seal a component with sealComponent(Component) instead of typing it',
      ]
    >();
  });

  // Known limit: a child typed `any` could be anything, so it takes the whole
  // list of children with it and nothing is asked for any more.
  it('is erased by a sibling typed `any`', () => {
    const Component = craftComponent('T', () =>
      div([p(Page.title), text as any]),
    );
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<true>();
  });
});

describe('the source of asyncStateNode needs its provider', () => {
  const loading = () => p('loading');

  // Control: the `forNode` reading the source already asks for `Data`. Only a
  // read through the reactive value marks a shortcut source as rendered here.
  it('a source rendered beside it', () => {
    const Component = craftComponent('T', () =>
      div({ class: slots.over }, [
        asyncStateNode(Data.users, { loading, reloading: loading }),
        forNode(Data.users.settledValue, { track: (i) => i }, (i) => p(i)),
      ]),
    );
    const Provided = Component.pipe(withProviders(() => [provideData()]));
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoData>();
    expectTypeOf<Proof<typeof Component, 'Data'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('observe', () => {
    const Component = craftComponent('T', () =>
      div({ class: slots.over }, [
        asyncStateNode.observe(Data.users, { loading }),
      ]),
    );
    const Provided = Component.pipe(withProviders(() => [provideData()]));
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoData>();
    expectTypeOf<Proof<typeof Component, 'Data'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('observe over several sources', () => {
    const Component = craftComponent('T', () =>
      div({ class: slots.over }, [
        asyncStateNode.observe([Data.users], { loading }),
      ]),
    );
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoData>();
    expectTypeOf<Proof<typeof Component, 'Data'>>().toEqualTypeOf<true>();
  });

  // Control: the `yield*` of the body asks for `Data` on its own.
  it('a service yielded in the component body', () => {
    const Component = craftComponent('T', function* () {
      const data = yield* Data();
      return div({ class: slots.over }, [
        asyncStateNode.observe(data.users, { loading }),
      ]);
    });
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoData>();
    expectTypeOf<Proof<typeof Component, 'Data'>>().toEqualTypeOf<true>();
  });

  it('the source and a handler', () => {
    const Component = craftComponent('T', () =>
      div({ class: slots.over }, [
        asyncStateNode.observe(Data.users, { loading: () => p(Page.title) }),
      ]),
    );
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoDataNorPage>();
    expectTypeOf<
      Proof<typeof Component, 'Data' | 'Page'>
    >().toEqualTypeOf<true>();
  });
});

describe('a matchNode source typed function or value needs its provider', () => {
  const scalar = null as unknown as typeof Page.kind | 'a' | 'b';
  type Union = { type: 'a' } | { type: 'b' };
  const read = function* () {
    return yield* Page.kind();
  };
  const generated = null as unknown as typeof read | 'a' | 'b';
  const keyed = null as unknown as (() => Union) | Union;
  const reactiveOrValue = null as unknown as typeof Page.shape | Union;
  const branches = { a: () => p('a'), b: () => p('b') };

  it('a scalar source', () => {
    const Component = craftComponent('T', () =>
      div([matchNode.exhaustive(scalar, branches)]),
    );
    const Provided = Component.pipe(withProviders(() => [providePage()]));
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof Component, 'Page'>>().toEqualTypeOf<true>();
    expectTypeOf<Proof<typeof Provided>>().toEqualTypeOf<true>();
  });

  it('a generator function or a value', () => {
    const Component = craftComponent('T', () =>
      div([matchNode.exhaustive(generated, branches)]),
    );
    expectTypeOf<Proof<typeof Component>>().toEqualTypeOf<NoPage>();
    expectTypeOf<Proof<typeof Component, 'Page'>>().toEqualTypeOf<true>();
  });

  it('keeps matchNode exhaustive over every union source', () => {
    const one = { a: () => p('a') };
    // Type checks only: none of these calls is made.
    const _refused = () => [
      // @ts-expect-error `b` has no handler (value or reactive value).
      matchNode.exhaustive(scalar, one),
      // @ts-expect-error `b` has no handler (value or generator function).
      matchNode.exhaustive(generated, one),
      // @ts-expect-error `b` has no handler (value or function).
      matchNode.exhaustive(keyed, 'type', one),
      // @ts-expect-error `b` has no handler (function).
      matchNode.exhaustive(() => ({ type: 'a' }) as Union, 'type', one),
      // Known limit: with a key, a source typed "reactive value or object" is
      // refused. A service member is read through a generator, not through the
      // `() => object` this form accepts.
      // @ts-expect-error the union matches no overload.
      matchNode.exhaustive(reactiveOrValue, 'type', branches),
    ];
  });

  it('takes a discriminated value or function with a key', () => {
    // Type checks only: none of these calls is made.
    const _accepted = () => [
      matchNode.exhaustive(keyed, 'type', branches),
      matchNode.exhaustive(() => ({ type: 'a' }) as Union, 'type', branches),
    ];
  });
});

describe('at runtime', () => {
  it('throws without the provider the proof asks for', async () => {
    await expect(renderCraftComponent(T01 as never)).rejects.toThrow(
      'No provider for Craft token',
    );
  });

  it('renders with it', async () => {
    const rendered = await renderCraftComponent(
      T01.pipe(withProviders(() => [providePage()])) as never,
    );

    expect(rendered.element.querySelector('p')?.textContent).toBe('0');

    rendered.destroy();
  });
});
