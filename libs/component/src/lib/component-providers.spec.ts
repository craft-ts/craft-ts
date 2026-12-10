// @vitest-environment jsdom
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  abstract,
  craftAppConfig,
  craftComputed,
  craftException,
  craftExpose,
  craftRoute,
  craftRoutes,
  craftService,
  craftSignal,
  state,
  withProviders,
  type AppProvidedDependencyValuesOf,
  type AppProvidedServiceNamesOf,
  type CanRun,
  type ComponentDepsOf,
  type CraftServiceInput,
  type ValidateCascadeRoutesFile,
} from '@craft-ts/core';
import {
  catchNode,
  catchTag,
  craftComponent,
  loadCraftComponent,
  p,
  withProviders as compatibilityWithProviders,
  type ComponentInitializationExceptionsOf,
  type Input,
  type PropsOf,
} from '../index';
import { renderCraftComponent } from './testing';

describe('withProviders', () => {
  it('infers inputs and preserves per-instance services across input and host updates', async () => {
    let factoryCalls = 0;
    let serviceCalls = 0;
    const instances: object[] = [];
    const { ProfileContext, provideProfileContext } = craftService(
      { name: 'ProfileContext', providedIn: 'toProvide' },
      function* (inputs: {
        $provided: { profileId: CraftServiceInput<string> };
      }) {
        serviceCalls += 1;
        yield* craftComputed('label', function* () {
          return yield* inputs.$provided.profileId();
        });
      },
    );
    const Profile = craftComponent(
      'Profile',
      function* (inputs: { profileId: Input<string> }) {
        const service = yield* ProfileContext();
        instances.push(service);
        return p({ title: inputs.profileId }, service.label);
      },
    ).pipe(
      withProviders(({ profileId }) => {
        expectTypeOf(profileId).toEqualTypeOf<Input<string>>();
        factoryCalls += 1;
        return [provideProfileContext({ profileId })];
      }),
    );

    expect(factoryCalls).toBe(0);
    const id = craftSignal('first');
    const first = await renderCraftComponent(Profile, {
      props: {
        profileId: function* () {
          return id();
        },
      },
    });
    const second = await renderCraftComponent(Profile, {
      props: {
        profileId: function* () {
          return 'second';
        },
      },
    });
    expect(first.element.textContent).toBe('first');
    expect(second.element.textContent).toBe('second');
    const [firstInstance, secondInstance] = instances;
    expect(firstInstance).not.toBe(secondInstance);

    id.set('reactive');
    await first.flush();
    expect(first.element.textContent).toBe('reactive');
    expect(second.element.textContent).toBe('second');

    const patchedProps = {
      profileId: function* () {
        return 'patched';
      },
      title: 'host updated',
    };
    first.mounted.updateProps(patchedProps);
    await first.flush();
    expect(first.element.textContent).toBe('patched');
    expect(first.element.querySelector('p')?.getAttribute('title')).toBe(
      'host updated',
    );
    expect(instances.at(-1)).toBe(firstInstance);
    const hostOnlyProps = { ...patchedProps, title: 'host only' };
    first.mounted.updateProps(hostOnlyProps);
    await first.flush();
    expect(first.element.querySelector('p')?.getAttribute('title')).toBe(
      'host only',
    );
    expect(factoryCalls).toBe(2);
    expect(serviceCalls).toBe(2);
    first.destroy();
    second.destroy();
  });

  it('shares the cached provider instance with sibling services', async () => {
    let serviceCalls = 0;
    const { Shared, provideShared } = craftService(
      { name: 'Shared', providedIn: 'toProvide' },
      function* (inputs: {
        $provided: { profileId: CraftServiceInput<string> };
      }) {
        serviceCalls += 1;
        yield* craftComputed('label', function* () {
          return yield* inputs.$provided.profileId();
        });
      },
    );
    const { Consumer, provideConsumer } = craftService(
      { name: 'Consumer', providedIn: 'toProvide' },
      function* () {
        yield* Shared();
      },
    );
    const SharedProfile = craftComponent(
      'SharedProfile',
      function* (_inputs: { profileId: Input<string> }) {
        const shared = yield* Shared();
        const consumer = yield* Consumer();
        expect(consumer.shared).toBe(shared);
        return p(shared.label);
      },
    ).pipe(
      withProviders(({ profileId }) => [
        provideConsumer(),
        provideShared({ profileId }),
      ]),
    );

    const rendered = await renderCraftComponent(SharedProfile, {
      props: {
        profileId: function* () {
          return 'shared';
        },
      },
    });
    expect(rendered.element.textContent).toBe('shared');
    expect(serviceCalls).toBe(1);
    rendered.destroy();
  });

  const labelService = () =>
    craftService({ name: 'Label', providedIn: 'abstract' }, abstract<string>());

  const orders = (() => {
    const { Label, provideLabel } = labelService();
    const Base = craftComponent('ProviderOrder', () => p(Label));
    const staticLabel = (value: string) =>
      withProviders(() => [provideLabel(() => value)]);
    const boundLabel = (value: string) =>
      withProviders((_inputs) => [provideLabel(() => value)]);
    return {
      'static, static': [
        Base.pipe(staticLabel('first')).pipe(staticLabel('last')),
        'last',
      ],
      'bound, bound': [
        Base.pipe(boundLabel('first')).pipe(boundLabel('last')),
        'last',
      ],
      'static, bound': [
        Base.pipe(staticLabel('first')).pipe(boundLabel('last')),
        'last',
      ],
      'bound, static': [
        Base.pipe(boundLabel('first')).pipe(staticLabel('last')),
        'last',
      ],
    } as const;
  })();

  it.each(Object.entries(orders))(
    'keeps the last declared provider across successive operators: %s',
    async (_name, [component, expected]) => {
      const rendered = await renderCraftComponent(component);
      expect(rendered.element.textContent).toBe(expected);
      rendered.destroy();
    },
  );

  describe('a provider list next to catchNode', () => {
    let calls = 0;
    const _denied = craftException({ _tag: 'DENIED' });
    const { Counter, provideCounter } = craftService(
      { name: 'Counter', providedIn: 'abstract' },
      abstract<number | typeof _denied>(),
    );
    const Base = craftComponent(
      'CatchStability',
      function* (props: { label: Input<string> }) {
        const count = yield* Counter();
        return p({ title: props.label }, `${count}`);
      },
    );
    const catches = catchNode.exhaustive({ DENIED: () => p('denied') });
    const stable = {
      static: Base.pipe(
        withProviders(() => [provideCounter(() => (calls += 1))]),
      ).pipe(catches),
      bound: Base.pipe(
        withProviders((_inputs) => [provideCounter(() => (calls += 1))]),
      ).pipe(catches),
    } as const;

    it.each(Object.entries(stable))(
      'is created once across input and host updates: %s',
      async (_name, component) => {
        calls = 0;
        const rendered = await renderCraftComponent(component, {
          props: {
            label: function* () {
              return 'a';
            },
          },
        });
        expect(calls).toBe(1);
        rendered.mounted.updateProps({
          label: function* () {
            return 'b';
          },
        });
        await rendered.flush();
        expect(rendered.element.querySelector('p')?.getAttribute('title')).toBe(
          'b',
        );
        expect(calls).toBe(1);
        const hostProps = {
          label: function* () {
            return 'b';
          },
          title: 'host only',
        };
        rendered.mounted.updateProps(hostProps);
        await rendered.flush();
        expect(calls).toBe(1);
        rendered.destroy();
      },
    );
  });

  it('re-exports the same value and reuses a static declaration on every host', async () => {
    expect(compatibilityWithProviders).toBe(withProviders);
    const { CoreLabel, provideCoreLabel } = craftService(
      { name: 'CoreLabel', providedIn: 'abstract' },
      abstract<string>(),
    );
    const providers = withProviders(() => [
      provideCoreLabel(() => 'from core'),
    ]);
    const Core = craftComponent('CoreOperatorPage', () => p(CoreLabel)).pipe(
      providers,
    );
    const _config = craftAppConfig().pipe(providers);
    expectTypeOf<
      AppProvidedServiceNamesOf<typeof _config>
    >().toEqualTypeOf<'CoreLabel'>();
    expect(state('coreOperatorState', 0).pipe(providers).pipe).toBeTypeOf(
      'function',
    );
    expectTypeOf<
      keyof ComponentDepsOf<typeof Core>['missingProvider']
    >().toEqualTypeOf<never>();
    const rendered = await renderCraftComponent(Core);
    expect(rendered.element.textContent).toBe('from core');
    rendered.destroy();
  });

  it('accepts a component-bound declaration only where its input is supplied', () => {
    const Base = craftComponent(
      'ProviderHost',
      (inputs: { userId: Input<string> }) => p(inputs.userId),
    );
    const bound = withProviders((inputs: { userId: Input<string> }) => [
      { provide: {}, useValue: inputs.userId },
    ]);
    Base.pipe(bound);

    // eslint-disable-next-line no-constant-condition
    if (false) {
      // @ts-expect-error a primitive supplies no component readers.
      state('stateWithoutInputs', 0).pipe(bound);
      // @ts-expect-error an application supplies no component readers.
      craftAppConfig().pipe(bound);
    }
  });

  it('propagates provider exceptions and handles them at the component boundary', async () => {
    const denied = craftException({ _tag: 'PROFILE_DENIED' });
    const { provideAccess } = craftService(
      { name: 'Access', providedIn: 'abstract' },
      abstract<string | typeof denied>(),
    );
    const Profile = craftComponent('DeniedProfile', () => p('profile')).pipe(
      withProviders(() => [provideAccess(() => denied)]),
    );
    expectTypeOf<
      ComponentInitializationExceptionsOf<typeof Profile>
    >().toEqualTypeOf<'PROFILE_DENIED'>();
    const Caught = Profile.pipe(
      catchNode.exhaustive({ PROFILE_DENIED: () => p('denied') }),
    );
    const rendered = await renderCraftComponent(Caught);
    expect(rendered.element.textContent).toBe('denied');
    rendered.destroy();
  });

  it('keeps the typed initialization contract in either order of a two-operator pipe', () => {
    const denied = craftException({ _tag: 'BOUND_DENIED' });
    const { providePairAccess } = craftService(
      { name: 'PairAccess', providedIn: 'abstract' },
      abstract<typeof denied>(),
    );
    const Base = craftComponent(
      'PairProfile',
      (inputs: { profileId: Input<string> }) => p(inputs.profileId),
    );
    const handler = catchTag.exhaustive({
      // eslint-disable-next-line @typescript-eslint/no-empty-function
      BOUND_DENIED: function* () {},
    });
    const _First = Base.pipe(
      withProviders(({ profileId }) => {
        expectTypeOf(profileId).toEqualTypeOf<Input<string>>();
        return [providePairAccess(() => denied)];
      }),
      handler,
    );
    const _Last = Base.pipe(
      handler,
      withProviders(({ profileId }) => {
        expectTypeOf(profileId).toEqualTypeOf<Input<string>>();
        return [providePairAccess(() => denied)];
      }),
    );
    expectTypeOf<
      ComponentInitializationExceptionsOf<typeof _First>
    >().toEqualTypeOf<never>();
    expectTypeOf<
      ComponentInitializationExceptionsOf<typeof _Last>
    >().toEqualTypeOf<never>();
    expectTypeOf<PropsOf<typeof _First>>().toEqualTypeOf<
      PropsOf<typeof Base>
    >();
    expectTypeOf<PropsOf<typeof _Last>>().toEqualTypeOf<PropsOf<typeof Base>>();
    // eslint-disable-next-line no-constant-condition
    if (false) {
      const providers = withProviders(() => [providePairAccess(() => denied)]);
      const wrongHandler = catchTag.exhaustive({
        // eslint-disable-next-line @typescript-eslint/no-empty-function
        OTHER: function* () {},
      });
      Base.pipe<
        readonly [ReturnType<typeof providePairAccess>],
        typeof wrongHandler
      >(
        providers,
        // @ts-expect-error this handler leaves the provider's BOUND_DENIED uncovered.
        wrongHandler,
      );
      // @ts-expect-error the same uncovered BOUND_DENIED is rejected without explicit generics, handler first.
      Base.pipe(wrongHandler, providers);
      // @ts-expect-error the same uncovered BOUND_DENIED is rejected without explicit generics, handler last.
      Base.pipe(providers, wrongHandler);
    }
  });

  it('checks input names, binding types, and provider dependency contracts', () => {
    const { Dependency, provideDependency } = craftService(
      { name: 'Dependency', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('value', 'dependency');
      },
    );
    const { Bound, provideBound } = craftService(
      { name: 'Bound', providedIn: 'toProvide' },
      function* (inputs: { $provided: { id: CraftServiceInput<string> } }) {
        yield* Dependency();
        yield* craftExpose('id', inputs.$provided.id);
      },
    );
    const Base = craftComponent(
      'TypedProfile',
      (inputs: { profileId: Input<string> }) => p(inputs.profileId),
    );
    const _Profile = Base.pipe(
      withProviders(({ profileId }) => [provideBound({ id: profileId })]),
    );
    type Dependencies = ComponentDepsOf<typeof _Profile>;
    expectTypeOf<keyof Dependencies['provided']>().toEqualTypeOf<'Bound'>();
    expectTypeOf<
      keyof Dependencies['missingProvider']
    >().toEqualTypeOf<'Dependency'>();

    const Consumed = craftComponent(
      'ConsumedProfile',
      function* (_inputs: { profileId: Input<string> }) {
        const service = yield* Bound();
        return p(service.id);
      },
    ).pipe(withProviders(({ profileId }) => [provideBound({ id: profileId })]));
    expectTypeOf<
      keyof ComponentDepsOf<typeof Consumed>['missingProvider']
    >().toEqualTypeOf<'Dependency'>();
    const _WithBoth = Consumed.pipe(
      withProviders(({ profileId }) => [provideBound({ id: profileId })]),
      withProviders(() => [provideDependency()]),
    );
    expectTypeOf<
      keyof ComponentDepsOf<typeof _WithBoth>['provided']
    >().toEqualTypeOf<'Bound' | 'Dependency'>();
    expectTypeOf<
      keyof ComponentDepsOf<typeof _WithBoth>['missingProvider']
    >().toEqualTypeOf<never>();
    const _WithoutDependency = Consumed.pipe(
      withProviders(({ profileId }) => [provideBound({ id: profileId })]),
      withProviders(() => []),
    );
    expectTypeOf<
      keyof ComponentDepsOf<typeof _WithoutDependency>['missingProvider']
    >().toEqualTypeOf<'Dependency'>();

    const Routed = craftComponent('RoutedProfile', () => p(Dependency.value));
    const { unrelatedRoutes: _unrelatedRoutes } = craftRoutes('unrelated', [
      craftRoute('profile', { ...loadCraftComponent(async () => Routed) }),
    ]);
    const _localRoute = craftRoute('profile', {
      ...loadCraftComponent(async () => Routed),
    }).withProviders(() => [provideDependency()]);
    const { provideUnrelated } = craftService(
      { name: 'Unrelated', providedIn: 'abstract' },
      abstract<number>(),
    );
    const incompleteApp = craftAppConfig().pipe(
      withProviders(() => [provideUnrelated(() => 123)]),
    );
    const _completeApp = incompleteApp.pipe(
      withProviders(() => [provideDependency()]),
    );
    type MissingDI = ValidateCascadeRoutesFile<
      AppProvidedServiceNamesOf<typeof incompleteApp>,
      AppProvidedDependencyValuesOf<typeof incompleteApp>,
      typeof _unrelatedRoutes
    >;
    expectTypeOf<MissingDI>().toEqualTypeOf<
      ['The Dependency service is not provided in path: "profile"']
    >();
    // @ts-expect-error unrelated app providers cannot discharge Dependency.
    type _CannotRun = CanRun<MissingDI>;
    expectTypeOf<
      ReturnType<typeof _localRoute.providersFn>[number]
    >().toEqualTypeOf<ReturnType<typeof provideDependency>>();
    expectTypeOf<
      AppProvidedServiceNamesOf<typeof _completeApp>
    >().toEqualTypeOf<'Dependency' | 'Unrelated'>();
    expectTypeOf<
      AppProvidedDependencyValuesOf<typeof _completeApp>
    >().toEqualTypeOf<{ value: string } | number>();
    expectTypeOf<
      ValidateCascadeRoutesFile<
        AppProvidedServiceNamesOf<typeof _completeApp>,
        AppProvidedDependencyValuesOf<typeof _completeApp>,
        typeof _unrelatedRoutes
      >
    >().toEqualTypeOf<true>();

    const _Complete = Consumed.pipe(
      withProviders(({ profileId }) => [
        provideDependency(),
        provideBound({ id: profileId }),
      ]),
    ).pipe(withProviders(() => []));
    expectTypeOf<
      keyof ComponentDepsOf<typeof _Complete>['provided']
    >().toEqualTypeOf<'Bound' | 'Dependency'>();
    expectTypeOf<
      keyof ComponentDepsOf<typeof _Complete>['missingProvider']
    >().toEqualTypeOf<never>();

    Base.pipe(
      withProviders(
        ({
          // @ts-expect-error — only template inputs are available.
          missing,
        }) => [provideBound({ id: missing })],
      ),
    );
    const Numeric = craftComponent(
      'NumericProfile',
      (inputs: { profileId: Input<number> }) => p(inputs.profileId),
    );
    Numeric.pipe(
      withProviders(({ profileId }) => [
        // @ts-expect-error — a number reader cannot configure a string reader.
        provideBound({ id: profileId }),
      ]),
    );
  });
});
