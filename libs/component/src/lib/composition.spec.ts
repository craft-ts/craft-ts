// @vitest-environment jsdom
import { craftSignal as signal, craftExpose } from '@craft-ts/core';
import { beforeEach, describe, expect, expectTypeOf, it } from 'vitest';
import {
  abstract,
  craftException,
  craftGen,
  craftService,
  mutation,
  query,
  craftUse,
} from '@craft-ts/core';
import {
  catchNode,
  catchTag,
  craftComponent,
  matchNode,
  p,
  section,
  withProviders,
} from '../index';
import type {
  ComponentInitializationExceptionsOf,
  ComponentTemplateOf,
  ProviderExceptions,
  TemplateChildren,
} from './types';
import type {
  CraftNodeChildrenExceptions,
  CraftNodeChildrenHandledExceptionCodes,
} from './render/vnode';
import { renderCraftComponent } from './testing';

function host(): HTMLElement {
  const element = document.createElement('div');
  document.body.append(element);
  return element;
}

describe('component composition', () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  it('narrows catchTag handler codes', async () => {
    catchTag.exhaustive({
      NO_ACCESS: function* (exception) {
        expectTypeOf(exception._tag).toEqualTypeOf<'NO_ACCESS'>();
      },
    });

    catchTag.exhaustive<'NO_ACCESS'>({
      NO_ACCESS: function* () {
        return;
      },
    });

    // @ts-expect-error — catchTag is a logic boundary; template children belong to catchNode.
    catchTag.exhaustive({ NO_ACCESS: () => p('No access') });
  });

  it('reactively recreates providers and transitions success → exception → success', async () => {
    const state = signal<'ready' | 'denied'>('ready');
    let factoryCalls = 0;
    const noAccess = craftException({ _tag: 'NO_ACCESS' });
    let handled = 0;
    const { Data, provideData } = craftService(
      { name: 'data', providedIn: 'abstract' },
      abstract<string | typeof noAccess>(),
    );

    const { RestrictedView, provideRestrictedView } = craftService(
      { name: 'restrictedView', providedIn: 'toProvide' },
      function* () {
        factoryCalls += 1;
        yield* Data();
      },
    );

    const base = craftComponent('restricted', function* () {
      yield* RestrictedView();
      return p('Content');
    }).pipe(withProviders([provideRestrictedView()]));
    const restricted = base.pipe(
      withProviders([
        provideData(() => (state() === 'ready' ? 'Content' : noAccess)),
      ]),
      catchTag.exhaustive({
        NO_ACCESS: function* () {
          handled += 1;
        },
      }),
    );
    const {
      nativeElement: element,
      flush,
      destroy,
    } = await renderCraftComponent(restricted);
    expect(element.textContent).toBe('Content');
    expect(factoryCalls).toBe(1);

    state.set('denied');
    await flush();
    expect(element.textContent).toBe('');
    expect(handled).toBe(1);
    expect(factoryCalls).toBe(1);

    state.set('ready');
    await flush();
    expect(element.textContent).toBe('Content');
    expect(factoryCalls).toBe(2);

    destroy();
  });

  it('does not register a style scope for a styleless operator recreated by a template', async () => {
    const { StylelessOperatorBaseView, provideStylelessOperatorBaseView } =
      craftService(
        { name: 'stylelessOperatorBaseView', providedIn: 'toProvide' },
        function* () {
          // Nothing to expose.
        },
      );

    const renderVersion = signal(0);
    const base = craftComponent('stylelessOperatorBase', function* () {
      yield* StylelessOperatorBaseView();
      return p('Content');
    }).pipe(withProviders([provideStylelessOperatorBaseView()]));
    const { StylelessOperatorPageView, provideStylelessOperatorPageView } =
      craftService(
        { name: 'stylelessOperatorPageView', providedIn: 'toProvide' },
        function* () {
          // Nothing to expose.
        },
      );

    const page = craftComponent('stylelessOperatorPage', function* () {
      yield* StylelessOperatorPageView();
      return [p(String(renderVersion())), base.pipe(withProviders([]))({})];
    }).pipe(withProviders([provideStylelessOperatorPageView()]));
    const {
      nativeElement: element,
      flush,
      destroy,
    } = await renderCraftComponent(page);

    renderVersion.set(1);
    await expect(flush()).resolves.toBeUndefined();
    expect(element.textContent).toContain('1Content');

    destroy();
  });

  it('does not bubble a query exception already handled by matchNode', async () => {
    const failed = craftException({ _tag: 'FAILED_TO_LOAD' as const });
    const { QueryCatchRuntimeView, provideQueryCatchRuntimeView } =
      craftService(
        { name: 'queryCatchRuntimeView', providedIn: 'toProvide' },
        function* () {
          factoryRuns += 1;
          yield* query('value', {
            params: () => 0,
            loader: async () => failed,
          });
        },
      );

    let factoryRuns = 0;
    const source = craftComponent('queryCatchRuntime', function* () {
      const { value } = yield* QueryCatchRuntimeView();
      return section([
        p('source'),
        matchNode.exhaustive(
          () => craftUse(value.exceptions()).loader,
          '_tag',
          {
            FAILED_TO_LOAD: () => p('match fallback'),
          },
        ),
      ]);
    }).pipe(withProviders([provideQueryCatchRuntimeView()]));
    expectTypeOf<
      CraftNodeChildrenHandledExceptionCodes<
        TemplateChildren<ComponentTemplateOf<typeof source>>
      >
    >().toEqualTypeOf<'FAILED_TO_LOAD'>();
    const caughtWithSource = source.pipe(
      // @ts-expect-error — FAILED_TO_LOAD is already consumed by matchNode in the template.
      catchNode.exhaustive(
        {
          FAILED_TO_LOAD: {
            render: () => p('query fallback'),
            showSource: true,
          },
        },
        { position: 'after' },
      ),
    );
    const {
      nativeElement: element,
      flush,
      destroy,
    } = await renderCraftComponent(caughtWithSource);
    await new Promise((resolve) => setTimeout(resolve, 10));
    await flush();

    expect(element.textContent).toContain('source');
    expect(element.textContent).toContain('match fallback');
    expect(element.textContent).not.toContain('query fallback');
    expect(factoryRuns).toBe(1);
    destroy();
  });

  it('does not treat an empty query exception bucket as an exception', async () => {
    const failed = craftException({ _tag: 'FAILED_TO_LOAD' as const });
    const { QueryMatchEmptyBucketView, provideQueryMatchEmptyBucketView } =
      craftService(
        { name: 'queryMatchEmptyBucketView', providedIn: 'toProvide' },
        function* () {
          yield* query('value', {
            params: shouldFail,
            loader: async ({ params }) =>
              params ? failed : { id: 'loaded' as const },
          });
        },
      );

    const shouldFail = signal(false);
    const source = craftComponent('queryMatchEmptyBucket', function* () {
      const { value } = yield* QueryMatchEmptyBucketView();
      return section([
        p(() => craftUse(value.value())?.id ?? ''),
        matchNode.exhaustive(
          () => craftUse(value.exceptions()).loader,
          '_tag',
          {
            FAILED_TO_LOAD: () => p('fallback'),
          },
        ),
      ]);
    }).pipe(withProviders([provideQueryMatchEmptyBucketView()]));
    const {
      nativeElement: element,
      flush,
      destroy,
    } = await renderCraftComponent(source);
    await new Promise((resolve) => setTimeout(resolve, 10));
    await flush();

    expect(element.textContent).toContain('loaded');
    expect(element.textContent).not.toContain('fallback');

    shouldFail.set(true);
    await flush();
    await new Promise((resolve) => setTimeout(resolve, 10));
    await flush();
    expect(element.textContent).toContain('fallback');

    destroy();
  });

  it('requires a component exception to be caught before it is emitted into a template', async () => {
    const noAccess = craftException({ _tag: 'NO_ACCESS' });
    const { Data, provideData } = craftService(
      { name: 'data', providedIn: 'abstract' },
      abstract<string | typeof noAccess>(),
    );
    const { UncaughtRestrictedView, provideUncaughtRestrictedView } =
      craftService(
        { name: 'uncaughtRestrictedView', providedIn: 'toProvide' },
        function* () {
          yield* Data();
        },
      );

    const restricted = craftComponent('uncaughtRestricted', function* () {
      yield* UncaughtRestrictedView();
      return p('Content');
    })
      .pipe(withProviders([provideUncaughtRestrictedView()]))
      .pipe(withProviders([provideData(() => noAccess)]));

    const provider = provideData(() => noAccess);
    expectTypeOf<ProviderExceptions<typeof provider>>().toEqualTypeOf<
      typeof noAccess
    >();
    expectTypeOf<
      ComponentInitializationExceptionsOf<typeof restricted>
    >().toEqualTypeOf<'NO_ACCESS'>();
    expectTypeOf<
      CraftNodeChildrenExceptions<ReturnType<typeof restricted>>
    >().toEqualTypeOf<'NO_ACCESS'>();

    // @ts-expect-error — NO_ACCESS must be handled before this component is emitted into the template.
    section([restricted({})]);
  });

  it('propagates query loader exceptions through a provided service', async () => {
    const failed = craftException({ _tag: 'FAILED_TO_LOAD' as const });
    const { provideTodoStoreWithQueryException, TodoStoreWithQueryException } =
      craftService(
        { name: 'todoStoreWithQueryException', providedIn: 'toProvide' },
        function* () {
          const refresh = signal(0);
          yield* query('todos', {
            params: refresh,
            loader: async () => (refresh() < 0 ? failed : []),
          });
        },
      );
    const { QueryExceptionView, provideQueryExceptionView } = craftService(
      { name: 'queryExceptionView', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('store', yield* TodoStoreWithQueryException());
      },
    );

    const component = craftComponent('queryExceptionComponent', function* () {
      yield* QueryExceptionView();
      return p('Todos');
    }).pipe(
      withProviders([
        provideQueryExceptionView(),
        provideTodoStoreWithQueryException(),
      ]),
    );

    expectTypeOf<
      ComponentInitializationExceptionsOf<typeof component>
    >().toEqualTypeOf<'FAILED_TO_LOAD'>();

    // @ts-expect-error — the component's exception union cannot be handled by an empty map.
    catchTag.exhaustive(component, {});

    // @ts-expect-error — handlers for codes outside the component union are rejected.
    component.pipe((current) =>
      catchTag.exhaustive(current, {
        FAILED_TO_LOAD: function* () {
          return;
        },
        UNRELATED: function* () {
          return;
        },
      }),
    );

    const caught = component.pipe((current) =>
      catchTag.exhaustive(current, {
        FAILED_TO_LOAD: function* () {
          return;
        },
      }),
    );
    expectTypeOf<
      ComponentInitializationExceptionsOf<typeof caught>
    >().toEqualTypeOf<never>();
  });

  it('advertises direct query loader exceptions on a component', async () => {
    const failed = craftException({ _tag: 'FAILED_TO_LOAD' as const });
    const { DirectQueryExceptionView, provideDirectQueryExceptionView } =
      craftService(
        { name: 'directQueryExceptionView', providedIn: 'toProvide' },
        function* () {
          yield* query('todos', {
            params: refresh,
            loader: async () => (refresh() < 0 ? failed : []),
          });
        },
      );

    const refresh = signal(0);
    const component = craftComponent(
      'directQueryExceptionComponent',
      function* () {
        yield* DirectQueryExceptionView();
        return p('Todos');
      },
    ).pipe(withProviders([provideDirectQueryExceptionView()]));

    expectTypeOf<
      ComponentInitializationExceptionsOf<typeof component>
    >().toEqualTypeOf<'FAILED_TO_LOAD'>();
  });

  it('keeps mutation exceptions out of the initialization exceptions of a component', async () => {
    const ensureWritable = craftGen(function* (storageFull: boolean) {
      return storageFull ? craftException({ _tag: 'STORAGE_FULL' }) : true;
    });
    const { MutationExceptionView, provideMutationExceptionView } =
      craftService(
        { name: 'mutationExceptionView', providedIn: 'toProvide' },
        function* () {
          yield* mutation('send', {
            method: (storageFull: boolean) => storageFull,
            loader: function* ({ params }) {
              yield* ensureWritable(params);
              return { sent: true };
            },
          });
          yield* mutation('remove', {
            method: (id: string) =>
              id ? id : craftException({ _tag: 'MISSING_ID' }),
            loader: async ({ params }) =>
              params === 'locked'
                ? craftException({ _tag: 'LOCKED' })
                : { removed: params },
          });
        },
      );

    const _component = craftComponent(
      'mutationExceptionComponent',
      function* () {
        yield* MutationExceptionView();
        return p('Chat');
      },
    ).pipe(withProviders([provideMutationExceptionView()]));

    expectTypeOf<
      ComponentInitializationExceptionsOf<typeof _component>
    >().toEqualTypeOf<never>();
  });
});
