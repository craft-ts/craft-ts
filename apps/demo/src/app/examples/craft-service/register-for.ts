import {
  button,
  craftComponent,
  div,
  forNode,
  p,
  section,
  span,
  heading,
} from '@craft-ts/component';
import {
  withProviders,
  craftComputed,
  craftRegisterFor,
  craftService,
  state,
  craftUse,
  craftExpose,
  craftMethod,
} from '@craft-ts/core';
import { example } from '../shared/example.style';
import { buttonUi } from '@craft-ts/ui/style';

const {
  CounterCraftServiceRegisterFor: Counter,
  provideCounterCraftServiceRegisterFor: provideCounter,
} = craftService(
  { name: 'CounterCraftServiceRegisterFor', providedIn: 'toProvide' },
  function* () {
    yield* state('counter', 0, function* ({ update }) {
      yield* craftMethod('increment', () => update((v) => v + 1));
      yield* craftMethod('decrement', () => update((v) => v - 1));
    });
  },
);

export const { CounterChildView, provideCounterChildView } = craftService(
  { name: 'counterChildView', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('counter', (yield* Counter()).counter);
  },
);

const CounterChild = craftComponent('CounterChild', () =>
  div({ class: example.box }, [
    span({ class: example.subtitle }, CounterChildView.counter),
    div({ class: example.row }, [
      button(
        'decrement',
        {
          class: buttonUi.root,
          'data-variant': 'secondary',
          type: 'button',
          'aria-label': 'Decrement',
          click: CounterChildView.counter.decrement,
        },
        '-',
      ),
      button(
        'increment',
        {
          class: buttonUi.root,
          'data-variant': 'secondary',
          type: 'button',
          'aria-label': 'Increment',
          click: CounterChildView.counter.increment,
        },
        '+',
      ),
    ]),
  ]),
).pipe(withProviders(() => [provideCounterChildView(), provideCounter()]));

// The component itself exposes no instance any more: what the parent wants to
// reach is the counter each child provides, so the registration is on the
// service.
const { RegisterForCounterChild, provideRegisterForCounterChild } =
  craftRegisterFor('CounterChild', CounterChild, ({ CounterChild }) => ({
    total: craftUse(craftComputed('total', () => CounterChild()?.length ?? 0)),
  }));

const {
  RegisterForCounterCraftServiceRegisterFor: RegisterForCounter,
  provideRegisterForCounterCraftServiceRegisterFor: provideRegisterForCounter,
} = craftRegisterFor(
  'CounterCraftServiceRegisterFor',
  Counter,
  ({ CounterCraftServiceRegisterFor: Counter }) => ({
    total: craftUse(craftComputed('total', () => Counter()?.length ?? 0)),
    incrementAllChildCounter: () =>
      Counter()?.forEach(({ ref }) => ref.counter.increment()),
    decrementAllChildCounter: () =>
      Counter()?.forEach(({ ref }) => ref.counter.decrement()),
  }),
);

export const { RegisterForDemoView, provideRegisterForDemoView } = craftService(
  { name: 'registerForDemoView', providedIn: 'toProvide' },
  function* () {
    yield* state('counterChildIds', [1, 2, 3], function* ({ update }) {
      yield* craftMethod('addChild', () =>
        update((ids) => [
          ...ids,
          (ids.length === 0 ? 0 : (ids[ids.length - 1] ?? 0)) + 1,
        ]),
      );
      yield* craftMethod('removeChild', () =>
        update((ids) => ids.slice(0, -1)),
      );
    });

    const childComponents = yield* RegisterForCounterChild();
    const counters = yield* RegisterForCounter();
    const counterTotal = counters.total;
    const childTotal = yield* craftComputed('childTotal', function* () {
      const _childComponentstotal = yield* childComponents.total();
      return _childComponentstotal;
    });
    const serviceTotal = yield* craftComputed('serviceTotal', function* () {
      const _counterTotal = yield* counterTotal();
      return _counterTotal;
    });

    yield* craftComputed('totalsLabel', function* () {
      return `services: ${yield* serviceTotal()} · components: ${yield* childTotal()}`;
    });

    yield* craftExpose('childComponents', childComponents);
    yield* craftExpose('counters', counters);
  },
);

const RegisterForDemo = craftComponent('RegisterForDemo', () =>
  section({ class: example.card }, [
    heading(
      { class: example.title },
      'craftRegisterFor: control child counters',
    ),
    p(
      'The parent observes the Counter instances created in its children. Removing a child also removes its registration.',
    ),
    div({ class: example.row }, [
      button(
        'incrementAll',
        {
          class: buttonUi.root,
          'data-variant': 'secondary',
          type: 'button',
          click: RegisterForDemoView.counters.incrementAllChildCounter,
        },
        'Increment all',
      ),
      button(
        'decrementAll',
        {
          class: buttonUi.root,
          'data-variant': 'secondary',
          type: 'button',
          click: RegisterForDemoView.counters.decrementAllChildCounter,
        },
        'Decrement all',
      ),
      button(
        'addChild',
        {
          class: buttonUi.root,
          'data-variant': 'secondary',
          type: 'button',
          click: RegisterForDemoView.counterChildIds.addChild,
        },
        'Add a child',
      ),
      button(
        'removeChild',
        {
          class: buttonUi.root,
          'data-variant': 'secondary',
          type: 'button',
          click: RegisterForDemoView.counterChildIds.removeChild,
        },
        'Remove a child',
      ),
      span({ class: example.hint }, RegisterForDemoView.totalsLabel),
    ]),
    div(
      { class: example.tiles },
      forNode(
        function* () {
          const { counterChildIds } = yield* RegisterForDemoView();
          return yield* counterChildIds();
        },
        { track: (id) => id },
        () => CounterChild({}),
      ),
    ),
  ]),
).pipe(
  withProviders(() => [
    provideRegisterForDemoView(),
    provideRegisterForCounterChild(),
    provideRegisterForCounter(),
  ]),
);

export default RegisterForDemo;
