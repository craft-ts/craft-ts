// @vitest-environment node
import { describe, expectTypeOf, it } from 'vitest';
import {
  abstract,
  cRequired,
  craftComputed,
  craftException,
  craftService,
  CraftFieldDirective,
  insertForm,
  insertFormAttributes,
  query,
  state,
  type ComponentDepsOf,
  type CraftServiceInput,
} from '@craft-ts/core';
import { asyncSlot, craftStyles } from '@craft-ts/style';
import {
  assertDefinedInput,
  asyncStateNode,
  catchNode,
  content,
  craftComponent,
  div,
  fieldErrorNode,
  forNode,
  heading,
  headingSection,
  input,
  li,
  p,
  renderContent,
  section,
  ul,
  type ComponentInitializationExceptionsOf,
  type CraftNodeChildren,
  type Input,
  type Output,
  type RenderableContent,
  type RequiredContent,
  sealComponent,
} from '../index';
import { callProps, craftGenericComponent } from './generic-component';

// Each check of `craftComponent` has one refused and one accepted case here,
// with the type parameters of the template still open. Falsifiability: remove a
// member of `ValidGenericTemplate` and its `@ts-expect-error` goes red.

interface Row {
  readonly id: string;
}
interface User extends Row {
  readonly name: string;
}
type Rows<T> = { readonly rows: Input<readonly T[]> };

const users = function* (): Generator<never, readonly User[], unknown> {
  return [];
};
const rowsOf = <T>(inputs: Rows<T>) =>
  forNode(inputs.rows, { track: (row) => row }, () => li('row'));

const { Counter, provideCounter } = craftService(
  { name: 'Counter', providedIn: 'toProvide' },
  function* () {
    const count = yield* state('count', 0);
    yield* craftComputed('rows', function* () {
      return [{ id: `${yield* count()}`, name: 'n' }];
    });
  },
);
const NeedsCounter = craftComponent('NeedsCounter', function* () {
  yield* Counter();
  return p('counter');
});
type MissingOf<Component> =
  ComponentDepsOf<Component> extends { missingProvider: infer Missing }
    ? keyof Missing
    : 'no contract';

const Table = craftGenericComponent(
  'Table',
  <T extends Row>(
    inputs: Rows<T> & {
      readonly label: Input<(row: T) => string>;
      readonly pick: Output<(row: T) => void>;
      readonly head?: RenderableContent;
    },
  ) =>
    ul(
      forNode(inputs.rows, { track: (row) => row.id }, (row) =>
        li(function* () {
          return (yield* inputs.label())(yield* row());
        }),
      ),
    ),
  callProps,
);

const Select = craftGenericComponent(
  'Select',
  function* <T, K extends string>(
    inputs: Rows<T> & {
      readonly keyOf: Input<(option: T) => K>;
      readonly choose: Output<(option: T, key: K) => void>;
    },
  ) {
    yield* Counter();
    return ul(rowsOf(inputs));
  },
  callProps,
  { providers: () => [provideCounter()] },
);

const Tree = craftGenericComponent(
  'Tree',
  <T extends Row>(
    inputs: Rows<T> & {
      readonly childrenOf: Input<(node: T) => readonly T[]>;
      readonly item: Output<(node: T) => CraftNodeChildren>;
    },
  ) => ul(rowsOf(inputs)),
  callProps,
);

describe('craftGenericComponent infers its type parameters at each call', () => {
  it('through Input, functions and outputs, for several components', () => {
    Table({
      rows: users,
      label: function* () {
        return (row) => {
          expectTypeOf(row).toEqualTypeOf<User>();
          return row.name;
        };
      },
      pick: (row) => {
        expectTypeOf(row).toEqualTypeOf<User>();
      },
      head: content(() => p('head')),
    });
    Select({
      rows: function* () {
        return [1, 2];
      },
      keyOf: function* () {
        return (option) => (option > 1 ? 'many' : 'one');
      },
      choose: (option, key) => {
        expectTypeOf(option).toEqualTypeOf<number>();
        expectTypeOf(key).toEqualTypeOf<'many' | 'one'>();
      },
    });
    Tree({
      rows: users,
      childrenOf: function* () {
        return (node) => {
          expectTypeOf(node).toEqualTypeOf<User>();
          return [node];
        };
      },
      item: (node) => p(node.name),
    });
  });

  it('refuses a row that misses the constraint, a wrong handler, a missing input', () => {
    Table({
      // @ts-expect-error the row has no id.
      rows: function* () {
        return [{ nope: 1 }];
      },
      label: function* () {
        return () => '';
      },
      pick: () => undefined,
    });
    Table({
      rows: users,
      // @ts-expect-error the label of a User is not a number.
      label: function* () {
        return (row) => row.name.length;
      },
      pick: () => undefined,
    });
    // @ts-expect-error `label` and `pick` are required.
    Table({ rows: users });
  });

  it('keeps the key of the call', () => {
    const keyed = Table({
      key: 'k',
      rows: users,
      label: function* () {
        return (row) => row.name;
      },
      pick: () => undefined,
    });
    expectTypeOf(keyed.key).toEqualTypeOf<string>();
  });
});

describe('craftGenericComponent checks the template as craftComponent does', () => {
  it('inputs', () => {
    craftGenericComponent(
      'RawInput',
      // @ts-expect-error `label` is neither an Input, an Output nor content.
      <T>(inputs: Rows<T> & { readonly label: (row: T) => string }) =>
        ul(rowsOf(inputs)),
      callProps,
    );
  });

  it('what it renders', () => {
    craftGenericComponent(
      'NotANode',
      // @ts-expect-error an object is not a node.
      <T>(_inputs: Rows<T>) => ({ nope: 1 }),
      callProps,
    );
  });

  const denied = craftException({ _tag: 'DENIED' });
  const slots = craftStyles('genericSlots', { over: [asyncSlot.overlay] });
  const note = () => p('…');
  const usersQuery = function* () {
    return yield* query('users', {
      params: () => 'a' as const,
      loader: async () => [{ label: 'x' }],
    });
  };
  const deniedQuery = function* () {
    return yield* query('users', {
      params: () => true as const,
      loader: async () => (Math.random() > 0.5 ? denied : [{ label: 'x' }]),
    });
  };
  const item = () => li('user');

  it('async sources', () => {
    craftGenericComponent(
      'Pending',
      // @ts-expect-error nothing shows that `users` is loading.
      function* <T>(inputs: Rows<T>) {
        const source = yield* usersQuery();
        return div([
          rowsOf(inputs),
          forNode(source.settledValue, { track: (user) => user.label }, item),
        ]);
      },
      callProps,
    );
    craftGenericComponent(
      'Answered',
      function* <T>(inputs: Rows<T>) {
        const source = yield* usersQuery();
        return div({ class: slots.over }, [
          rowsOf(inputs),
          asyncStateNode(source, { loading: note }),
          forNode(source.settledValue, { track: (user) => user.label }, item),
        ]);
      },
      callProps,
    );
  });

  it('the room of an async feedback', () => {
    craftGenericComponent(
      'NoSlot',
      // @ts-expect-error no container declares what the feedback takes.
      function* <T>(inputs: Rows<T>) {
        const source = yield* usersQuery();
        return div([
          rowsOf(inputs),
          asyncStateNode(source, { loading: note }),
          forNode(source.settledValue, { track: (user) => user.label }, item),
        ]);
      },
      callProps,
    );
  });

  it('exceptions of a settled read', () => {
    craftGenericComponent(
      'Uncaught',
      // @ts-expect-error DENIED is not handled.
      function* <T>(inputs: Rows<T>) {
        const source = yield* deniedQuery();
        return div({ class: slots.over }, [
          rowsOf(inputs),
          asyncStateNode(source, { loading: note }),
          forNode(source.settledValue, { track: (user) => user.label }, item),
        ]);
      },
      callProps,
    );
    craftGenericComponent(
      'Caught',
      function* <T>(inputs: Rows<T>) {
        const source = yield* deniedQuery();
        return div({ class: slots.over }, [
          rowsOf(inputs),
          asyncStateNode(source, {
            loading: note,
            exception: { DENIED: note },
          }),
          forNode(source.settledValue, { track: (user) => user.label }, item),
        ]);
      },
      callProps,
    );
  });

  it('headings, in the template and in the parent that calls it', () => {
    const Card = craftComponent('Card', () => heading('card'));
    craftGenericComponent(
      'BareHeading',
      // @ts-expect-error the heading of a child needs a headingSection.
      <T>(inputs: Rows<T>) => div([Card(), rowsOf(inputs)]),
      callProps,
    );
    craftGenericComponent(
      'CoveredHeading',
      <T>(inputs: Rows<T>) => headingSection([Card(), rowsOf(inputs)]),
      callProps,
    );
    const Titled = craftGenericComponent(
      'Titled',
      <T>(inputs: Rows<T>) => div([heading('t'), rowsOf(inputs)]),
      callProps,
    );
    // @ts-expect-error the heading of Titled needs a headingSection.
    craftComponent('BadParent', () => div([Titled({ rows: users })]));
    craftComponent('Parent', () => headingSection([Titled({ rows: users })]));
  });
});

describe('a call of a generic component carries its contract', () => {
  const List = craftGenericComponent(
    'List',
    <T>(
      inputs: Rows<T> & {
        readonly head?: RenderableContent;
        readonly cell?: Output<(row: T) => CraftNodeChildren>;
      },
    ) => ul(rowsOf(inputs)),
    callProps,
  );

  it('dependencies of the props, of the projected content and of the template', () => {
    const _shortcut = craftComponent('P', () =>
      div([List({ rows: Counter.rows })]),
    );
    expectTypeOf<MissingOf<typeof _shortcut>>().toEqualTypeOf<'Counter'>();
    const _slot = craftComponent('P', () =>
      div([List({ rows: users, head: content(() => NeedsCounter()) })]),
    );
    expectTypeOf<MissingOf<typeof _slot>>().toEqualTypeOf<'Counter'>();
    const Dependent = craftGenericComponent(
      'Dependent',
      function* <T>(inputs: Rows<T>) {
        yield* Counter();
        return div([NeedsCounter(), rowsOf(inputs)]);
      },
      callProps,
    );
    const _template = craftComponent('P', () =>
      div([Dependent({ rows: users })]),
    );
    expectTypeOf<MissingOf<typeof _template>>().toEqualTypeOf<'Counter'>();
  });

  it('nothing is missing once the declaration provides it', () => {
    const Provided = craftGenericComponent(
      'Provided',
      function* <T>(inputs: Rows<T>) {
        yield* Counter();
        return div([NeedsCounter(), rowsOf(inputs)]);
      },
      callProps,
      { providers: () => [provideCounter()] },
    );
    const _parent = craftComponent('P', () => div([Provided({ rows: users })]));
    expectTypeOf<MissingOf<typeof _parent>>().toEqualTypeOf<never>();
  });

  it('providers read the inputs, type parameters included', () => {
    const { provideContext } = craftService(
      { name: 'Context', providedIn: 'toProvide' },
      function* (inputs: { $provided: { check: CraftServiceInput<string> } }) {
        yield* craftComputed('label', function* () {
          return yield* inputs.$provided.check();
        });
      },
    );
    craftGenericComponent(
      'ReadsInputs',
      <T extends Row>(inputs: Rows<T> & { readonly check: Input<string> }) =>
        ul(rowsOf(inputs)),
      callProps,
      {
        providers: ({ check }) => {
          expectTypeOf(check).toEqualTypeOf<Input<string>>();
          return [provideContext({ check })];
        },
      },
    );
    craftGenericComponent(
      'WrongInput',
      <T extends Row>(inputs: Rows<T> & { readonly check: Input<string> }) =>
        ul(rowsOf(inputs)),
      callProps,
      // @ts-expect-error `check` provides a string, not the rows.
      { providers: ({ rows }) => [provideContext({ check: rows })] },
    );
  });

  it('initialization exceptions', () => {
    const { provideAccess } = craftService(
      { name: 'Access', providedIn: 'abstract' },
      abstract<string | ReturnType<typeof raise>>(),
    );
    const Guarded = craftGenericComponent(
      'Guarded',
      <T>(inputs: Rows<T>) => ul(rowsOf(inputs)),
      callProps,
      { providers: () => [provideAccess(raise)] },
    );
    const node = Guarded({ rows: users });
    expectTypeOf<
      ComponentInitializationExceptionsOf<typeof node.component>
    >().toEqualTypeOf<'DENIED'>();
    // @ts-expect-error DENIED is not handled.
    div([node]);
    div([node.pipe(catchNode.exhaustive({ DENIED: () => p('denied') }))]);
  });

  it('exceptions of an input', () => {
    const One = craftGenericComponent(
      'One',
      <T>(_inputs: { readonly one: Input<T> }) => p('one'),
      callProps,
    );
    const maybe = function* (): Generator<never, User | undefined, unknown> {
      return undefined;
    };
    const node = One({ one: assertDefinedInput(maybe) });
    // @ts-expect-error the undefined input is not handled.
    div([node]);
    div([
      node.pipe(
        catchNode.exhaustive({
          CraftUndefinedPropertyException: () => p('undefined'),
        }),
      ),
    ]);
  });

  it('field exceptions', () => {
    const { Mail, provideMail } = craftService(
      { name: 'Mail', providedIn: 'toProvide' },
      function* () {
        yield* state(
          'email',
          '',
          insertForm(
            insertFormAttributes(() => ({ validators: [cRequired()] })),
          ),
        );
      },
    );
    const Field = craftGenericComponent(
      'Field',
      function* <T>(inputs: Rows<T>) {
        const mail = yield* Mail();
        return div([
          rowsOf(inputs),
          input({ id: 'email' }).pipe(CraftFieldDirective(mail.email.form)),
        ]);
      },
      callProps,
      { providers: () => [provideMail()] },
    );
    const node = Field({ rows: users });
    // @ts-expect-error `required` is not handled.
    div([node]);
    div([
      node.pipe(fieldErrorNode.exhaustive({ required: () => p('required') })),
    ]);
  });

  it('conditions on the projected content', () => {
    const Panel = craftGenericComponent(
      'Panel',
      <T>(
        inputs: Rows<T> & {
          readonly body: RequiredContent<{
            readonly selector: {
              readonly tag: 'div';
              readonly class: 'card-body';
            };
          }>;
        },
      ) => section([rowsOf(inputs), renderContent('body', inputs.body)]),
      callProps,
    );
    Panel({
      rows: users,
      body: content(() => div({ class: 'card-body' })),
    });
    Panel({
      rows: users,
      // @ts-expect-error the content must contain div.card-body.
      body: content(() => div({ class: 'wrong' })),
    });
    // @ts-expect-error the content is required.
    Panel({ rows: users });
  });

  it('keeps the row type and the dependencies through a nested generic component', () => {
    const Inner = craftGenericComponent(
      'NestedInner',
      function* <T extends Row>(
        inputs: Rows<T> & { pick: Output<(row: T) => void> },
      ) {
        yield* Counter();
        return div([rowsOf(inputs)]);
      },
      callProps,
    );
    const Outer = craftGenericComponent(
      'NestedOuter',
      <T extends Row>(inputs: Rows<T> & { pick: Output<(row: T) => void> }) =>
        div([Inner({ rows: inputs.rows, pick: inputs.pick })]),
      callProps,
    );
    const node = Outer({ rows: users, pick: (row: User) => void row.name });
    expectTypeOf<
      MissingOf<(typeof node)['component']>
    >().toEqualTypeOf<'Counter'>();

    // @ts-expect-error a row of User has no `age`.
    Outer({ rows: users, pick: (row: User & { age: number }) => void row.age });
  });
});

describe('a sealed generic component', () => {
  const Sealed = sealComponent(
    craftGenericComponent(
      'SealedTable',
      function* <T extends Row>(
        inputs: Rows<T> & { readonly pick: Output<(row: T) => void> },
      ) {
        yield* Counter();
        return div([heading('t'), rowsOf(inputs)]);
      },
      callProps,
    ),
  );

  it('keeps the row type and the key', () => {
    const node = Sealed({
      key: 'k',
      rows: users,
      pick: (row) => {
        expectTypeOf(row).toEqualTypeOf<User>();
      },
    });
    expectTypeOf(node.key).toEqualTypeOf<string>();
    // @ts-expect-error a row of User has no `age`.
    Sealed({ rows: users, pick: (row: User & { age: number }) => row.age });
    // @ts-expect-error the row has no id.
    Sealed({ rows: () => [1], pick: () => undefined });
  });

  it('keeps the dependencies and the heading need', () => {
    const _parent = craftComponent('P', () =>
      headingSection([Sealed({ rows: users, pick: () => undefined })]),
    );
    expectTypeOf<MissingOf<typeof _parent>>().toEqualTypeOf<'Counter'>();
    // @ts-expect-error the heading of the table needs a headingSection.
    craftComponent('Bad', () => div([Sealed({ rows: users, pick: () => 1 })]));
  });

  it('refuses a function that is not a component', () => {
    // @ts-expect-error a plain function renders no component node.
    sealComponent((value: number) => value);
  });
});

const raise = () => craftException({ _tag: 'DENIED' });
