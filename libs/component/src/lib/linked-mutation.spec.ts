// @vitest-environment jsdom
import {
  craftException,
  craftComputed,
  insertQueryPipe,
  insertReactOnMutation,
  mutation,
  query,
  settled,
} from '@craft-ts/core';
import { expect, expectTypeOf, it, vi } from 'vitest';
import {
  asyncStateNode,
  button,
  craftComponent,
  div,
  p,
  pendingNode,
  span,
} from '../index';
import { renderCraftComponent } from './testing';
import type { ComponentTemplateErrors } from './component';
import { slotted } from './async-slot.fixture';

const wait = () => new Promise<void>((resolve) => setTimeout(resolve, 20));
function* model() {
  const save = yield* mutation('save', {
    method: (label: string) => label,
    loader: async ({ params }) => {
      await wait();
      return { label: params };
    },
  });
  const users = yield* query(
    'users',
    {
      params: () => true as const,
      loader: async () => ({ label: 'before' }),
    },
    insertReactOnMutation(save, {
      update: ({ mutationValue }) => mutationValue,
    }),
  );
  const label = yield* craftComputed('label', function* () {
    return (yield* settled(users)).label;
  });
  return { save, users, label };
}
const listPending = pendingNode();
const fetching = () => p('Fetching');

function* rejectable() {
  const save = yield* mutation('save', {
    method: (id: number) => id,
    loader: async ({ params }) => {
      await wait();
      return params === 0
        ? craftException({ _tag: 'REFUSED' })
        : { id: params };
    },
  });
  const list = yield* query(
    'list',
    { params: () => true as const, loader: async () => [{ id: 1 }] },
    insertReactOnMutation(save, { optimisticUpdate: () => [] }),
  );
  const count = yield* craftComputed('count', function* () {
    return (yield* list.settledValue()).length;
  });
  return { save, list, count };
}

it('requires a linked exception response even when only the optimistic result is read', () => {
  function* _missingFailure() {
    const { save, list, count } = yield* rejectable();
    return div([
      asyncStateNode(save, { loading: () => p('Saving') }),
      asyncStateNode(list, { loading: fetching }),
      span(count).pipe(listPending),
    ]);
  }
  expectTypeOf<
    ComponentTemplateErrors<typeof _missingFailure>
  >().toMatchTypeOf<{
    readonly ERROR_displayed_query_mutation_requires_exception_handler: 'save:REFUSED';
  }>();
  craftComponent('rejectableWrite', function* () {
    const { save, list, count } = yield* rejectable();
    return div([
      slotted(
        asyncStateNode(save, {
          loading: () => p('Saving'),
          exception: { REFUSED: () => p('Refused') },
        }),
      ),
      slotted(asyncStateNode(list, { loading: fetching })),
      span(count).pipe(listPending),
    ]);
  });
});

it('requires the linked write even through a computed, independently from query loading', () => {
  function* missing() {
    const { label } = yield* model();
    return div([span(label)]).pipe(listPending);
  }
  expectTypeOf<ComponentTemplateErrors<typeof missing>>().toMatchTypeOf<{
    readonly ERROR_displayed_query_mutation_requires_loading_handler: 'save';
  }>();
  // @ts-expect-error a query skeleton does not observe the mutation
  craftComponent('missingWrite', missing);
  craftComponent('unusedWrite', function* () {
    yield* model();
    return p('unrelated');
  });
});

it('distinguishes writes in a pipe, skipping disabled reactions', () => {
  function* _partial() {
    const config = {
      method: (id: number) => id,
      loader: async () => ({ id: 1 }),
    };
    const save = yield* mutation('save', config);
    const remove = yield* mutation('remove', config);
    const noop = yield* mutation('noop', config);
    const list = yield* query(
      'list',
      { params: () => true as const, loader: async () => [{ id: 1 }] },
      insertQueryPipe(
        insertReactOnMutation(save, {
          update: ({ mutationValue }) => [mutationValue],
        }),
        insertReactOnMutation(remove, { reload: { onMutationResolved: true } }),
        insertReactOnMutation(noop, { reload: false }),
      ),
    );
    return div([
      asyncStateNode(save, { loading: () => p('Saving') }),
      asyncStateNode.observe(remove, { loading: () => p('Extra') }),
      asyncStateNode(list, {
        loading: () => p('Loading'),
        reloading: () => p('Loading'),
      }),
      span(function* () {
        return (yield* list.settledValue()).length;
      }).pipe(pendingNode()),
    ]);
  }
  expectTypeOf<ComponentTemplateErrors<typeof _partial>>().toEqualTypeOf<{
    readonly ERROR_displayed_query_mutation_requires_loading_handler: 'remove';
  }>();
});

it('reports a rejected optimistic write and its retry, without reading the mutation result', async () => {
  vi.useFakeTimers();
  const root = craftComponent('optimisticRetry', function* () {
    const { save, list, count } = yield* rejectable();
    let next = 0;
    return div([
      button(
        {
          click: function* () {
            yield* save.mutate(next++);
          },
        },
        'Save',
      ),
      slotted(
        asyncStateNode(save, {
          loading: () => p('Saving'),
          exception: { REFUSED: () => p('Refused') },
        }),
      ),
      slotted(asyncStateNode(list, { loading: fetching })),
      span(count).pipe(listPending),
    ]);
  });
  try {
    const mounted = await renderCraftComponent(root);
    try {
      const tick = async (ms: number) => {
        await vi.advanceTimersByTimeAsync(ms);
        await mounted.flush();
        return mounted.nativeElement.textContent;
      };
      expect(await tick(1)).toBe('Save1');
      for (const settledText of ['SaveRefused0', 'Save0']) {
        mounted.nativeElement.querySelector('button')!.click();
        expect(await tick(1)).toBe('SaveSaving0');
        expect(await tick(25)).toBe(settledText);
      }
    } finally {
      mounted.destroy();
    }
  } finally {
    vi.useRealTimers();
  }
});

it('shows mutation activity while retaining query data, including on the second attempt', async () => {
  vi.useFakeTimers();
  const root = craftComponent('linkedWrite', function* () {
    const { save, users, label } = yield* model();
    let n = 0;
    return div([
      button(
        {
          click: function* () {
            yield* save.mutate(`after${++n}`);
          },
        },
        'Save',
      ),
      slotted(asyncStateNode(save, { loading: () => p('Saving') })),
      slotted(asyncStateNode(users, { loading: fetching })),
      span(label).pipe(listPending),
    ]);
  });
  try {
    const mounted = await renderCraftComponent(root);
    try {
      const tick = async (ms: number) => {
        await vi.advanceTimersByTimeAsync(ms);
        await mounted.flush();
      };
      await tick(1);
      for (const previous of ['before', 'after1']) {
        mounted.nativeElement.querySelector('button')!.click();
        await tick(1);
        expect(mounted.nativeElement.textContent).toBe(`SaveSaving${previous}`);
        await tick(25);
        expect(mounted.nativeElement.textContent).toBe(
          previous === 'before' ? 'Saveafter1' : 'Saveafter2',
        );
      }
    } finally {
      mounted.destroy();
    }
  } finally {
    vi.useRealTimers();
  }
});
