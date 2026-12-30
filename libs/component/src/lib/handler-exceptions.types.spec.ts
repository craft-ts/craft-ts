import {
  catchTag,
  craftAwait,
  craftException,
  craftGen,
  craftMethod,
  craftSignal as signal,
  craftSleep,
  drag,
  mutation,
  query,
  swipe,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import {
  asyncStateNode,
  button,
  catchNode,
  craftComponent,
  div,
  eventAction,
  forNode,
  ifNode,
  input,
  p,
  pendingNode,
  span,
  type CraftNodeChildren,
  type Input,
  type Output,
} from '../index';
import { slotted } from './async-slot.fixture';
import type { ComponentTemplateErrors } from './component';

// A handler runs outside of the rendering: nothing above it receives what it
// raises, and it cannot wait. Both are refused, whatever sits above.

const flag = Boolean(1);
const untyped = JSON.parse('null');

const refuse = craftGen(function* () {
  return craftException({ _tag: 'REFUSED' });
});
const expire = craftGen(function* () {
  return craftException({ _tag: 'EXPIRED' });
});
const wait = craftGen(function* () {
  yield* craftAwait(Promise.resolve(1));
  return 1;
});
const nap = craftGen(function* () {
  yield* craftSleep(1);
});
const caught = () =>
  refuse().pipe(
    catchTag('REFUSED', function* () {
      return null;
    }),
  );

/** What `craftComponent` refuses about a template that renders `Node`. */
type Errors<Node> = ComponentTemplateErrors<() => Node>;
type Raises<Tag> = {
  readonly ERROR_handler_exception_must_be_caught_in_the_handler: Tag;
};
type Waits = {
  readonly ERROR_handler_cannot_wait: 'A handler runs at once: start a mutation from it instead of returning a program that waits.';
};
type Both = 'REFUSED' | 'EXPIRED';

const Pick = craftComponent(
  'Pick',
  (inputs: { label: Input<string>; pick: Output<(id: number) => void> }) =>
    button({ click: () => inputs.pick(1) }, inputs.label),
);
const Card = craftComponent(
  'Card',
  (inputs: { body: Output<() => CraftNodeChildren> }) => div([inputs.body()]),
);

describe('a handler that raises', () => {
  it('is refused, naming the tag', () => {
    const nodes = {
      click: button({ click: () => refuse() }, 'x'),
      onClick: button({ onClick: () => refuse() }, 'x'),
      input: input({ input: () => refuse() }),
      generator: button({
        *click() {
          yield* refuse();
        },
      }),
      direct: button({ click: refuse }, 'x'),
      swipe: div('x').pipe(swipe({ onSwipe: () => refuse() })),
      eventAction: div('x').pipe(
        eventAction({ click: { action: () => refuse() } }),
      ),
    };
    type Refused = Raises<'REFUSED'>;
    expectTypeOf<Errors<typeof nodes.click>>().toEqualTypeOf<Refused>();
    expectTypeOf<Errors<typeof nodes.onClick>>().toEqualTypeOf<Refused>();
    expectTypeOf<Errors<typeof nodes.input>>().toEqualTypeOf<Refused>();
    expectTypeOf<Errors<typeof nodes.generator>>().toEqualTypeOf<Refused>();
    expectTypeOf<Errors<typeof nodes.direct>>().toEqualTypeOf<Refused>();
    expectTypeOf<Errors<typeof nodes.swipe>>().toEqualTypeOf<Refused>();
    expectTypeOf<Errors<typeof nodes.eventAction>>().toEqualTypeOf<Refused>();
    // @ts-expect-error 'REFUSED' must be caught in the handler
    craftComponent('Refused', () => button({ click: () => refuse() }, 'x'));
  });

  it('is refused when one branch only raises', () => {
    const nodes = {
      branch: button({ click: () => (flag ? refuse() : undefined) }),
      generator: button({
        *click() {
          if (flag) yield* refuse();
        },
      }),
      handlers: button({ click: flag ? () => refuse() : () => 1 }),
      optional: button({ click: flag ? () => refuse() : undefined }),
      both: button({ click: () => (flag ? refuse() : expire()) }),
      directive: div('x').pipe(
        swipe({ onSwipe: () => (flag ? refuse() : undefined) }),
      ),
    };
    type Refused = Raises<'REFUSED'>;
    expectTypeOf<Errors<typeof nodes.branch>>().toEqualTypeOf<Refused>();
    expectTypeOf<Errors<typeof nodes.generator>>().toEqualTypeOf<Refused>();
    expectTypeOf<Errors<typeof nodes.handlers>>().toEqualTypeOf<Refused>();
    expectTypeOf<Errors<typeof nodes.optional>>().toEqualTypeOf<Refused>();
    expectTypeOf<Errors<typeof nodes.both>>().toEqualTypeOf<Raises<Both>>();
    expectTypeOf<Errors<typeof nodes.directive>>().toEqualTypeOf<Refused>();
  });

  it('is refused from anywhere in the template', () => {
    const bad = () => button({ click: () => refuse() }, 'x');
    const _condition = (open: Input<boolean>) =>
      div([ifNode('open', open, bad)]);
    const nodes = {
      nested: div([div([span('a'), bad()])]),
      suspended: div([bad()]).pipe(pendingNode()),
      loop: div([forNode(() => [1, 2], { track: (id) => id }, bad)]),
      piped: div('x')
        .pipe(swipe({ onSwipe: () => refuse() }))
        .pipe(drag({ onDrop: () => expire() })),
    };
    type Refused = Raises<'REFUSED'>;
    expectTypeOf<Errors<typeof nodes.nested>>().toEqualTypeOf<Refused>();
    expectTypeOf<Errors<typeof nodes.suspended>>().toEqualTypeOf<Refused>();
    expectTypeOf<
      Errors<ReturnType<typeof _condition>>
    >().toEqualTypeOf<Refused>();
    expectTypeOf<Errors<typeof nodes.loop>>().toEqualTypeOf<Refused>();
    expectTypeOf<Errors<typeof nodes.piped>>().toEqualTypeOf<Raises<Both>>();
  });

  it('is refused when it is given to a component', () => {
    const nodes = {
      output: Pick({ label: 'a', pick: () => refuse() }),
      branch: Pick({ label: 'a', pick: () => (flag ? refuse() : undefined) }),
      host: Pick({ label: 'a', pick: () => 1, click: () => refuse() }),
      onHost: Pick({ label: 'a', pick: () => 1, onClick: () => refuse() }),
      content: Card({ body: () => button({ click: () => refuse() }, 'x') }),
    };
    type Refused = Raises<'REFUSED'>;
    expectTypeOf<Errors<typeof nodes.output>>().toEqualTypeOf<Refused>();
    expectTypeOf<Errors<typeof nodes.branch>>().toEqualTypeOf<Refused>();
    expectTypeOf<Errors<typeof nodes.host>>().toEqualTypeOf<Refused>();
    expectTypeOf<Errors<typeof nodes.onHost>>().toEqualTypeOf<Refused>();
    expectTypeOf<Errors<typeof nodes.content>>().toEqualTypeOf<Refused>();
  });
});

describe('a boundary above a handler', () => {
  it('has nothing to catch: a catchNode for its tag alone is refused', () => {
    div([button({ click: () => refuse() }, 'x')]).pipe(
      // @ts-expect-error nothing rendered here raises 'REFUSED'
      catchNode.exhaustive({ REFUSED: () => p('refused') }),
    );
    div([Pick({ label: 'a', pick: () => refuse() })]).pipe(
      // @ts-expect-error nothing rendered here raises 'REFUSED'
      catchNode.exhaustive({ REFUSED: () => p('refused') }),
    );
  });

  const template = function* (click: () => unknown) {
    const users = yield* query('users', {
      params: () => true as const,
      loader: async () =>
        flag ? craftException({ _tag: 'REFUSED' }) : [{ id: 'a' }],
    });
    return { users, click };
  };
  type Users =
    ReturnType<typeof template> extends Generator<unknown, infer Built, unknown>
      ? Built extends { readonly users: infer Ref }
        ? Ref
        : never
      : never;
  const note = () => p('…');

  it('still answers for a settled read of the same tag, and only for it', () => {
    const read = (users: Users) =>
      div([
        slotted(asyncStateNode(users, { loading: note, reloading: note })),
        div([
          button({ click: () => 1 }, 'x'),
          forNode(users.settledValue, { track: (user) => user.id }, () => 'r'),
        ]).pipe(catchNode.exhaustive({ REFUSED: () => p('refused') })),
      ]);
    const both = (users: Users) =>
      div([
        slotted(asyncStateNode(users, { loading: note, reloading: note })),
        div([
          button({ click: () => refuse() }, 'x'),
          forNode(users.settledValue, { track: (user) => user.id }, () => 'r'),
        ]).pipe(catchNode.exhaustive({ REFUSED: () => p('refused') })),
      ]);
    const state = (users: Users) =>
      div([
        slotted(
          asyncStateNode(users, {
            loading: note,
            reloading: note,
            exception: { REFUSED: () => p('refused') },
          }),
        ),
        button({ click: () => refuse() }, 'x'),
        forNode(users.settledValue, { track: (user) => user.id }, () => 'r'),
      ]);
    expectTypeOf<Errors<ReturnType<typeof read>>>().toEqualTypeOf<unknown>();
    expectTypeOf<Errors<ReturnType<typeof both>>>().toEqualTypeOf<
      Raises<'REFUSED'>
    >();
    expectTypeOf<Errors<ReturnType<typeof state>>>().toEqualTypeOf<
      Raises<'REFUSED'>
    >();
  });
});

describe('a handler that waits', () => {
  it('is refused, on every branch', () => {
    const nodes = {
      click: button({ click: () => wait() }, 'x'),
      sleep: button({ click: () => nap() }, 'x'),
      branch: button({ click: () => (flag ? wait() : undefined) }),
      sleepBranch: button({ click: () => (flag ? nap() : undefined) }),
      generator: button({
        *click() {
          if (flag) yield* wait();
        },
      }),
      directive: div('x').pipe(swipe({ onSwipe: () => nap() })),
      directiveBranch: div('x').pipe(
        swipe({ onSwipe: () => (flag ? nap() : undefined) }),
      ),
      output: Pick({ label: 'a', pick: () => nap() }),
    };
    expectTypeOf<Errors<typeof nodes.click>>().toEqualTypeOf<Waits>();
    expectTypeOf<Errors<typeof nodes.sleep>>().toEqualTypeOf<Waits>();
    expectTypeOf<Errors<typeof nodes.branch>>().toEqualTypeOf<Waits>();
    expectTypeOf<Errors<typeof nodes.sleepBranch>>().toEqualTypeOf<Waits>();
    expectTypeOf<Errors<typeof nodes.generator>>().toEqualTypeOf<Waits>();
    expectTypeOf<Errors<typeof nodes.directive>>().toEqualTypeOf<Waits>();
    expectTypeOf<Errors<typeof nodes.directiveBranch>>().toEqualTypeOf<Waits>();
    expectTypeOf<Errors<typeof nodes.output>>().toEqualTypeOf<Waits>();
  });
});

describe('a handler that does neither', () => {
  it('is accepted', () => {
    const Accepted = craftComponent('Accepted', function* () {
      const count = signal(0);
      const save = yield* mutation('save', {
        method: (id: string) => id,
        loader: async ({ params }) =>
          flag ? craftException({ _tag: 'REFUSED' }) : params,
      });
      const add = yield* craftMethod('add', function* () {
        count.set(count() + 1);
      });
      return div([
        button({ click: () => save.mutate('a') }, 'x'),
        button({ click: () => (flag ? save.mutate('a') : undefined) }, 'x'),
        button({ click: () => add() }, 'x'),
        button({ click: add }, 'x'),
        button({ click: () => 1 }, 'x'),
        button({ click: () => undefined }, 'x'),
        button({ click: async () => 1 }, 'x'),
        button({ click: undefined }, 'x'),
        button({ click: caught }, 'x'),
        button({ click: () => (flag ? caught() : undefined) }, 'x'),
        button({ click: untyped }, 'x'),
        button({ click: () => untyped }, 'x'),
        div('x').pipe(swipe({ onSwipe: caught })),
        Pick({ label: 'a', pick: caught, click: caught }),
        Pick({ label: 'a', pick: (id) => save.mutate(`${id}`) }),
        Card({ body: () => p('x') }),
      ]);
    });
    void Accepted;
  });

  it('leaves an Output declared to return a program to its component', () => {
    const Runs = craftComponent(
      'Runs',
      (inputs: { run: Output<() => ReturnType<typeof refuse>> }) =>
        button({
          click: () =>
            inputs.run().pipe(
              catchTag('REFUSED', function* () {
                return null;
              }),
            ),
        }),
    );
    craftComponent('Parent', () => Runs({ run: () => refuse() }));
  });
});
