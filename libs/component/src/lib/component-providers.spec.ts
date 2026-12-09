// @vitest-environment jsdom
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  abstract,
  craftComputed,
  craftException,
  craftExpose,
  craftService,
  craftSignal,
  type ComponentDepsOf,
  type CraftServiceInput,
} from '@craft-ts/core';
import {
  catchNode,
  craftComponent,
  p,
  withProviders,
  type ComponentInitializationExceptionsOf,
  type Input,
} from '../index';
import { withProviders as coreWithProviders } from '@craft-ts/core';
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
    const denied = craftException({ _tag: 'DENIED' });
    const { Counter, provideCounter } = craftService(
      { name: 'Counter', providedIn: 'abstract' },
      abstract<number | typeof denied>(),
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

  it('understands the withProviders of @craft-ts/core like its own', async () => {
    const { CoreLabel, provideCoreLabel } = craftService(
      { name: 'CoreLabel', providedIn: 'abstract' },
      abstract<string>(),
    );
    const Core = craftComponent('CoreOperatorPage', () => p(CoreLabel)).pipe(
      coreWithProviders(() => [provideCoreLabel(() => 'from core')]),
    );
    expectTypeOf<
      keyof ComponentDepsOf<typeof Core>['missingProvider']
    >().toEqualTypeOf<never>();
    const rendered = await renderCraftComponent(Core);
    expect(rendered.element.textContent).toBe('from core');
    rendered.destroy();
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
