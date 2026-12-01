// @vitest-environment jsdom
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  craftExpose,
  craftService,
  craftSignal,
  craftException,
  abstract,
  type ComponentDepsOf,
} from '@craft-ts/core';
import {
  catchNode,
  craftComponent,
  p,
  withDynamicProviders,
  withProviders,
  type ComponentInitializationExceptionsOf,
  type Input,
} from '../index';
import { renderCraftComponent } from './testing';

function providedLabel(name: string, label: string) {
  let created = 0;
  let destroyed = 0;
  const service = craftService({ name, providedIn: 'toProvide' }, function* () {
    created += 1;
    yield* craftExpose('label', label);
  });
  return {
    service,
    counts: () => ({ created, destroyed }),
  };
}

describe('withDynamicProviders', () => {
  it('picks the providers of the active branch and swaps them when `when` changes', async () => {
    const { Service1, provideService1 } = (() => {
      const { Service1, provideService1 } = craftService(
        { name: 'Service1', providedIn: 'toProvide' },
        function* () {
          yield* craftExpose('label', 'one');
        },
      );
      return { Service1, provideService1 };
    })();
    const { Service2, provideService2 } = craftService(
      { name: 'Service2', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('label', 'two');
      },
    );
    let thenCalls = 0;
    let elseCalls = 0;
    const Page = craftComponent(
      'DynamicPage',
      function* (_inputs: { userId: Input<string> }) {
        const service = yield* Service1();
        return p(service.label);
      },
    ).pipe(
      withDynamicProviders((input) => ({
        when: function* () {
          return (yield* input.userId()) === '1';
        },
        then: () => {
          thenCalls += 1;
          return [provideService1()];
        },
        else: () => {
          elseCalls += 1;
          return [provideService1()];
        },
      })),
    );
    void Service2;
    void provideService2;

    const userId = craftSignal('1');
    const rendered = await renderCraftComponent(Page, {
      props: {
        userId: function* () {
          return userId();
        },
      },
    });
    expect(rendered.element.textContent).toBe('one');
    expect(thenCalls).toBe(1);
    expect(elseCalls).toBe(0);

    userId.set('2');
    await rendered.flush();
    expect(rendered.element.textContent).toBe('one');
    expect(elseCalls).toBe(1);

    userId.set('1');
    await rendered.flush();
    expect(rendered.element.textContent).toBe('one');
    rendered.destroy();
  });

  it('keeps stable providers while the dynamic child scope is recreated', async () => {
    const stable = providedLabel('StableView', 'stable');
    const { Branch, provideBranch } = craftService(
      { name: 'Branch', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('label', 'branch');
      },
    );
    const instances: object[] = [];
    const branchInstances: object[] = [];
    const Page = craftComponent(
      'StableParent',
      function* (_inputs: { on: Input<boolean> }) {
        const parent = yield* stable.service.StableView();
        const branch = yield* Branch();
        instances.push(parent);
        branchInstances.push(branch);
        return p(`${parent.label}:${branch.label}`);
      },
    )
      .pipe(withProviders([stable.service.provideStableView()]))
      .pipe(
        withDynamicProviders((input) => ({
          when: function* () {
            return yield* input.on();
          },
          then: () => [provideBranch()],
          else: () => [provideBranch()],
        })),
      );

    const on = craftSignal(true);
    const rendered = await renderCraftComponent(Page, {
      props: {
        on: function* () {
          return on();
        },
      },
    });
    expect(rendered.element.textContent).toBe('stable:branch');
    on.set(false);
    await rendered.flush();
    expect(rendered.element.textContent).toBe('stable:branch');
    expect(branchInstances.length).toBeGreaterThan(1);
    expect(branchInstances[0]).not.toBe(branchInstances.at(-1));
    expect(stable.counts().created).toBeGreaterThanOrEqual(1);
    rendered.destroy();
  });

  it('lets catchNode cover the exceptions of the active branch', async () => {
    const denied = craftException({ _tag: 'DENIED' });
    const { provideAccess } = craftService(
      { name: 'Access', providedIn: 'abstract' },
      abstract<string | typeof denied>(),
    );
    const Page = craftComponent('DynamicDenied', () => p('page')).pipe(
      withDynamicProviders(() => ({
        when: () => true,
        then: () => [provideAccess(() => denied)],
        else: () => [provideAccess(() => 'ok')],
      })),
    );
    const Caught = Page.pipe(
      catchNode.exhaustive({ DENIED: () => p('denied') }),
    );
    const rendered = await renderCraftComponent(Caught);
    expect(rendered.element.textContent).toBe('denied');
    rendered.destroy();
  });

  it('checks the then and else branches separately', () => {
    const { BranchA, provideBranchA } = craftService(
      { name: 'BranchA', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('x', 1);
      },
    );
    const { BranchB, provideBranchB } = craftService(
      { name: 'BranchB', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('y', 2);
      },
    );
    const Base = craftComponent(
      'BranchBase',
      function* (_inputs: { id: Input<string> }) {
        yield* BranchA();
        yield* BranchB();
        return p('base');
      },
    );
    const missing = <Component>(_component: Component) =>
      null as unknown as ComponentDepsOf<Component> extends {
        missingProvider: infer Missing;
      }
        ? keyof Missing
        : never;

    const complete = Base.pipe(
      withDynamicProviders((input) => ({
        when: function* () {
          return (yield* input.id()) === '1';
        },
        then: () => [provideBranchA(), provideBranchB()],
        else: () => [provideBranchB(), provideBranchA()],
      })),
    );
    expectTypeOf(missing(complete)).toEqualTypeOf<never>();

    const elseIncomplete = Base.pipe(
      withDynamicProviders(() => ({
        when: () => true,
        then: () => [provideBranchA(), provideBranchB()],
        else: () => [provideBranchA()],
      })),
    );
    expectTypeOf(missing(elseIncomplete)).toEqualTypeOf<'BranchB'>();

    const stableThenDynamic = Base.pipe(withProviders([provideBranchA()])).pipe(
      withDynamicProviders(() => ({
        when: () => true,
        then: () => [provideBranchB()],
        else: () => [provideBranchB()],
      })),
    );
    expectTypeOf(missing(stableThenDynamic)).toEqualTypeOf<never>();
  });

  it('exposes the exceptions of both branches to the handlers', () => {
    const left = craftException({ _tag: 'LEFT' });
    const right = craftException({ _tag: 'RIGHT' });
    const { provideBranchAccess } = craftService(
      { name: 'BranchAccess', providedIn: 'abstract' },
      abstract<string | typeof left | typeof right>(),
    );
    const Page = craftComponent('BranchExceptions', () => p('page')).pipe(
      withDynamicProviders(() => ({
        when: () => true,
        then: () => [provideBranchAccess(() => left)],
        else: () => [provideBranchAccess(() => right)],
      })),
    );
    expectTypeOf<
      ComponentInitializationExceptionsOf<typeof Page>
    >().toEqualTypeOf<'LEFT' | 'RIGHT'>();
  });
});
