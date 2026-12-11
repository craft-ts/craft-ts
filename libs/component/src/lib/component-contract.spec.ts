// The contract readers of the core, asked about components and about the
// routes that mount them: what is still to provide, what is still to catch.
import {
  abstract,
  craftException,
  craftExceptionHandler,
  craftGen,
  craftExpose,
  craftRoute,
  craftRoutes,
  craftService,
  craftSignal as signal,
  query,
} from '@craft-ts/core';
import type {
  ComponentExceptionsOf,
  CraftRouteOf,
  ExceptionCodesOf,
  PendingSourcesOf,
  RequirementsOf,
} from '@craft-ts/core';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  catchNode,
  craftComponent,
  p,
  withComponentProviders,
  withProviders,
} from '../index';
import { loadCraftComponent } from './bridge';
import type { ComponentInitializationExceptionsOf } from './types';

const failed = craftException({ _tag: 'FAILED_TO_LOAD' as const });
const { TodoStore, provideTodoStore } = craftService(
  { name: 'TodoStore', providedIn: 'toProvide' },
  function* () {
    const refresh = signal(0);
    yield* query('todos', {
      params: refresh,
      loader: async () => (refresh() < 0 ? failed : []),
    });
  },
);
const { TodoView, provideTodoView } = craftService(
  { name: 'TodoView', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('store', yield* TodoStore());
  },
);

/** Needs `TodoView`, which needs `TodoStore`; provides neither. */
const Todos = craftComponent('Todos', function* () {
  yield* TodoView();
  return p('Todos');
});
const TodosWithView = Todos.pipe(withProviders([provideTodoView()]));
const TodosWithAll = Todos.pipe(
  withProviders([provideTodoView(), provideTodoStore()]),
);

describe('contract readers on components', () => {
  it('names the services a component leaves to provide', () => {
    expectTypeOf<RequirementsOf<typeof Todos>>().toEqualTypeOf<
      'TodoView' | 'TodoStore'
    >();
    expectTypeOf<
      RequirementsOf<typeof TodosWithView>
    >().toEqualTypeOf<'TodoStore'>();
    expectTypeOf<RequirementsOf<typeof TodosWithAll>>().toEqualTypeOf<never>();

    expect(typeof Todos).toBe('function');
  });

  it('names the exception codes no boundary of the component took', () => {
    // Nothing is created while a service is missing, so nothing can fail yet.
    expectTypeOf<ExceptionCodesOf<typeof Todos>>().toEqualTypeOf<never>();
    // Providing the store is what brings its query, and what it can fail with.
    expectTypeOf<
      ExceptionCodesOf<typeof TodosWithAll>
    >().toEqualTypeOf<'FAILED_TO_LOAD'>();

    const denied = craftException({ _tag: 'PROFILE_DENIED' });
    const { provideAccess } = craftService(
      { name: 'Access', providedIn: 'abstract' },
      abstract<string | typeof denied>(),
    );
    const Profile = craftComponent('Profile', () => p('profile')).pipe(
      withComponentProviders(() => [provideAccess(() => denied)]),
    );
    const Caught = Profile.pipe(
      catchNode.exhaustive({ PROFILE_DENIED: () => p('denied') }),
    );

    expectTypeOf<
      ExceptionCodesOf<typeof Profile>
    >().toEqualTypeOf<'PROFILE_DENIED'>();
    expectTypeOf<ExceptionCodesOf<typeof Caught>>().toEqualTypeOf<never>();

    expect(typeof Caught).toBe('function');
  });

  it('agrees with the readers of each library', () => {
    expectTypeOf<ExceptionCodesOf<typeof TodosWithAll>>().toEqualTypeOf<
      ComponentInitializationExceptionsOf<typeof TodosWithAll>
    >();
    expectTypeOf<ComponentExceptionsOf<typeof TodosWithAll>>().toEqualTypeOf<
      ComponentInitializationExceptionsOf<typeof TodosWithAll>
    >();
  });

  it('lets no async source out of a component', () => {
    expectTypeOf<
      PendingSourcesOf<typeof TodosWithAll>
    >().toEqualTypeOf<never>();
  });

  it('reads a lazy fragment like the component it loads', () => {
    const fragment = loadCraftComponent(async () => TodosWithView);

    expectTypeOf<
      RequirementsOf<typeof fragment>
    >().toEqualTypeOf<'TodoStore'>();
    expectTypeOf<ExceptionCodesOf<typeof fragment>>().toEqualTypeOf<never>();

    expect(typeof fragment.loadComponent).toBe('function');
  });
});

describe('contract readers on routes', () => {
  const { Gate, provideGate } = craftService(
    { name: 'Gate', providedIn: 'toProvide' },
    function* () {
      yield* craftExpose('open', true);
    },
  );
  const gateIsOpen = craftGen(function* () {
    const gate = yield* Gate();
    return gate.open;
  });

  const { todoRoutes } = craftRoutes('todo', [
    { path: 'bare', ...loadCraftComponent(async () => Todos) },
    { path: 'view', ...loadCraftComponent(async () => TodosWithView) },
    craftRoute('provided', {
      ...loadCraftComponent(async () => TodosWithView),
    }).withProviders(() => [provideTodoStore()]),
    {
      path: 'gated',
      canActivate: gateIsOpen,
      ...loadCraftComponent(async () => TodosWithView),
    },
    craftRoute('gatedProvided', {
      canActivate: gateIsOpen,
      ...loadCraftComponent(async () => TodosWithView),
    }).withProviders(() => [provideGate()]),
    craftRoute(
      'all',
      { ...loadCraftComponent(async () => TodosWithAll) },
      {
        FAILED_TO_LOAD: craftExceptionHandler(function* ({ globalError }) {
          return globalError();
        }),
      },
    ),
  ]);
  type TodoRoute<Path extends string> = CraftRouteOf<typeof todoRoutes, Path>;

  it('names what the parents of a route still have to provide', () => {
    expectTypeOf<RequirementsOf<TodoRoute<'bare'>>>().toEqualTypeOf<
      'TodoView' | 'TodoStore'
    >();
    expectTypeOf<
      RequirementsOf<TodoRoute<'view'>>
    >().toEqualTypeOf<'TodoStore'>();
    // The route's own providers discharge the requirement.
    expectTypeOf<
      RequirementsOf<TodoRoute<'provided'>>
    >().toEqualTypeOf<never>();
    // What the component provides for itself is not asked of the route again.
    expectTypeOf<RequirementsOf<TodoRoute<'all'>>>().toEqualTypeOf<never>();

    expect(todoRoutes.name).toBe('todo');
  });

  it('counts what the guards of a route need beside its component', () => {
    expectTypeOf<RequirementsOf<TodoRoute<'gated'>>>().toEqualTypeOf<
      'Gate' | 'TodoStore'
    >();
    expectTypeOf<
      RequirementsOf<TodoRoute<'gatedProvided'>>
    >().toEqualTypeOf<'TodoStore'>();
  });

  it('names what the handleExceptions of a route has to cover', () => {
    expectTypeOf<
      ExceptionCodesOf<TodoRoute<'all'>>
    >().toEqualTypeOf<'FAILED_TO_LOAD'>();
    expectTypeOf<ExceptionCodesOf<TodoRoute<'bare'>>>().toEqualTypeOf<never>();
  });
});
