// @vitest-environment jsdom
import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import {
  craftSignal,
  craftException,
  query,
  mutation,
  insertReactOnMutation,
} from '@craft-ts/core';
import {
  craftComponent,
  asyncStateNode,
  button,
  div,
  forNode,
  pendingNode,
  span,
  ifNode,
} from '../index';
import { renderCraftComponent } from './testing';
import { slotted } from './async-slot.fixture';

const wait = () => new Promise<void>((resolve) => setTimeout(resolve, 10));
const loading = () => span('busy');
const idle = () => span('idle');
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it('clears only the expired bindings and renders them again after idle', async () => {
  const id = craftSignal<string | undefined>('A');
  const app = craftComponent('remoteInvalidation', function* () {
    const rows = yield* query('rows', {
      params: () => id(),
      loader: async ({ params }) => {
        await wait();
        return [params];
      },
    });
    return div([
      span('static'),
      slotted(asyncStateNode(rows, { loading, reloading: loading, idle })),
      forNode(rows.settledValue, { track: (x) => x }, () => span('row')),
      span(function* () {
        return (yield* rows.settledValue())[0];
      }),
      ifNode(
        'exists',
        function* () {
          return (yield* rows.settledValue()).length > 0;
        },
        () => span('yes'),
        () => span('no'),
      ),
    ]);
  });
  const { nativeElement: el, destroy, flush } = await renderCraftComponent(app);
  try {
    await vi.runAllTimersAsync();
    await flush();
    expect(el.textContent).toBe('staticrowAyes');
    id.set(undefined);
    await flush();
    expect(el.textContent).toBe('staticidle');
    id.set('A');
    await vi.runAllTimersAsync();
    await flush();
    expect(el.textContent).toBe('staticrowAyes');
  } finally {
    destroy();
  }
});

it('does not render the empty block of a suspended collection', async () => {
  const id = craftSignal<string | undefined>('A');
  const app = craftComponent('suspendedEmpty', function* () {
    const rows = yield* query('rows', {
      params: () => id(),
      loader: async ({ params }) => {
        await wait();
        return params === 'none' ? [] : [params];
      },
    });
    return div([
      slotted(asyncStateNode(rows, { loading, reloading: loading, idle })),
      forNode(
        rows.settledValue,
        { track: (x) => x, empty: () => span('empty') },
        (x) => span(x),
      ),
    ]);
  });
  const { nativeElement: el, destroy, flush } = await renderCraftComponent(app);
  try {
    expect(el.textContent).toBe('busy');
    await vi.runAllTimersAsync();
    await flush();
    expect(el.textContent).toBe('A');
    id.set(undefined);
    await flush();
    expect(el.textContent).toBe('idle');
    id.set('none');
    await flush();
    expect(el.textContent).toBe('busy');
    await vi.runAllTimersAsync();
    await flush();
    expect(el.textContent).toBe('empty');
  } finally {
    destroy();
  }
});

it('moves the same source from idle to loading and back, with a boundary hiding the list', async () => {
  const id = craftSignal<string | undefined>(undefined);
  const app = craftComponent('nestedStateDelegation', function* () {
    const a = yield* query('a', {
      params: () => id(),
      loader: async () => {
        await wait();
        return [1];
      },
    });
    return div([
      slotted(asyncStateNode(a, { loading, reloading: loading, idle })),
      div([
        forNode(a.settledValue, { track: (x) => x }, () => span('row')),
      ]).pipe(pendingNode()),
    ]);
  });
  const { nativeElement: el, destroy, flush } = await renderCraftComponent(app);
  try {
    expect(el.textContent).toBe('idle');
    id.set('a');
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(el.textContent).toBe('busy');
    id.set(undefined);
    await flush();
    expect(el.textContent).toBe('idle');
    id.set('b');
    await vi.runAllTimersAsync();
    await flush();
    expect(el.textContent).toBe('row');
  } finally {
    destroy();
  }
});

it.each([true, false])(
  'prefers work over idle and restores idle after resolution (idle first: %s)',
  async (first) => {
    const id = craftSignal<string | undefined>(undefined);
    const app = craftComponent('parallelState' + first, function* () {
      const a = yield* query('a', {
        params: () => id(),
        loader: async () => [1],
      });
      const b = yield* query('b', {
        params: () => true as const,
        loader: async () => {
          await wait();
          return [2];
        },
      });
      const left = forNode(a.settledValue, { track: (x) => x }, () =>
        span('a'),
      );
      const right = forNode(b.settledValue, { track: (x) => x }, () =>
        span('b'),
      );
      return div([
        slotted(asyncStateNode([a, b], { idle, loading, reloading: loading })),
        div(first ? [left, right] : [right, left]).pipe(pendingNode()),
      ]);
    });
    const {
      nativeElement: el,
      destroy,
      flush,
    } = await renderCraftComponent(app);
    try {
      expect(el.textContent).toBe('busy');
      await vi.runAllTimersAsync();
      await flush();
      // Idle holds no boundary: only the read that has not started stays out.
      expect(el.textContent).toBe('idleb');
    } finally {
      destroy();
    }
  },
);

it('keeps every failure visible next to a shared spinner despite a silent idle slot', async () => {
  const id = craftSignal<string | undefined>(undefined);
  const app = craftComponent('parallelFailures', function* () {
    const a = yield* query('a', {
      params: () => id(),
      loader: async () => [1],
    });
    const b = yield* query('b', {
      params: () => true as const,
      loader: async () => {
        await wait();
        return id() ? [2] : craftException({ _tag: 'B' });
      },
    });
    const c = yield* query('c', {
      params: () => true as const,
      loader: async () => {
        await wait();
        await wait();
        return id() ? [3] : craftException({ _tag: 'C' });
      },
    });
    return div([
      slotted(
        asyncStateNode([a, b, c], {
          idle: () => [],
          loading,
          reloading: loading,
          exception: { B: () => span('blocked'), C: () => span('closed') },
        }),
      ),
      forNode(a.settledValue, { track: (x) => x }, () => span('a')),
      forNode(b.settledValue, { track: (x) => x }, () => span('b')),
      forNode(c.settledValue, { track: (x) => x }, () => span('c')),
    ]);
  });
  const { nativeElement: el, destroy, flush } = await renderCraftComponent(app);
  try {
    expect(el.textContent).toBe('busy');
    await vi.advanceTimersByTimeAsync(12);
    await flush();
    expect(el.textContent).toBe('blockedbusy');
    await vi.runAllTimersAsync();
    await flush();
    expect(el.textContent).toBe('blockedclosed');
  } finally {
    destroy();
  }
});

it('announces repeated saves even with a retained value and only a dependent query rendered', async () => {
  const app = craftComponent('repeatSaveActivity', function* () {
    const save = yield* mutation('save', {
      method: (id: number) => id,
      loader: async ({ params }) => {
        await wait();
        return { id: params };
      },
    });
    const rows = yield* query(
      'rows',
      { params: () => true as const, loader: async () => [1] },
      insertReactOnMutation(save, { reload: { onMutationResolved: true } }),
    );
    return div([
      button(
        {
          click: function* () {
            yield* save.mutate(1);
          },
        },
        'save',
      ),
      slotted(asyncStateNode(save, { loading })),
      slotted(asyncStateNode(rows, { loading: () => [], reloading: () => [] })),
      div([
        forNode(rows.settledValue, { track: (x) => x }, () => span('row')),
      ]).pipe(pendingNode()),
    ]);
  });
  const { nativeElement: el, destroy, flush } = await renderCraftComponent(app);
  try {
    await vi.runAllTimersAsync();
    await flush();
    for (let i = 0; i < 2; i++) {
      el.querySelector('button')!.click();
      await vi.advanceTimersByTimeAsync(1);
      await flush();
      expect(el.textContent).toBe('savebusyrow');
      await vi.runAllTimersAsync();
      await flush();
      expect(el.textContent).toBe('saverow');
    }
  } finally {
    destroy();
  }
});

it('does not swallow a technical rendering failure as a business exception', async () => {
  const failure = new Error('render failed');
  const app = craftComponent('technicalFailure', function* () {
    const a = yield* query('a', {
      params: () => true as const,
      loader: async () => [1],
    });
    return div([
      slotted(asyncStateNode(a, { loading })),
      forNode(a.settledValue, { track: (x) => x }, () => span('row')),
      span(function* () {
        throw failure;
      }),
    ]);
  });
  await expect(renderCraftComponent(app)).rejects.toBe(failure);
});

it('does not discharge a same-name reader through another instance or a reload-only handler', async () => {
  const { AsyncStateScope } = await import(
    './render/interpreter/async-state-scope'
  );
  const { viewOf } = await import('./render/interpreter/async-state-view');
  const scope = new AsyncStateScope();
  const notice = {
    source: 'rows',
    value: craftSignal<unknown>(undefined),
    status: craftSignal('exception'),
  };
  const other = { ...notice };
  scope.register({
    notices: () => [notice],
    handlers: {
      loading,
      exception: { FAIL: () => span('fail') },
      reloadException: { STALE: () => span('stale') },
    },
  });
  expect(scope.answers(other, 'loading')).toBe(false);
  expect(scope.answersException(other, 'FAIL')).toBe(false);
  expect(scope.answersException(notice, 'FAIL')).toBe(true);
  expect(scope.answersException(notice, 'STALE')).toBe(false);
  expect(viewOf(notice).kind).toBe('technical');
  notice.value.set(1);
  expect(scope.answersException(notice, 'STALE')).toBe(true);
});

it('distinguishes a failed refresh from a first failure after returning to idle', async () => {
  const id = craftSignal<string | undefined>('ok');
  const app = craftComponent('failedRefreshStates', function* () {
    const a = yield* query('a', {
      params: () => id(),
      loader: async ({ params }) => {
        await wait();
        return params === 'ok' ? [1] : craftException({ _tag: 'DOWN' });
      },
    });
    return div([
      slotted(
        asyncStateNode(a, {
          idle,
          loading,
          reloading: () => span('refresh'),
          exception: { DOWN: () => span('offline') },
          reloadException: { DOWN: () => span('stale') },
        }),
      ),
      forNode(a.settledValue, { track: (x) => x }, () => span('row')),
    ]);
  });
  const { nativeElement: el, destroy, flush } = await renderCraftComponent(app);
  try {
    const settle = async () => {
      await vi.runAllTimersAsync();
      await flush();
    };
    await settle();
    expect(el.textContent).toBe('row');
    id.set('bad');
    await settle();
    expect(el.textContent).toBe('stalerow');
    id.set(undefined);
    await settle();
    expect(el.textContent).toBe('idle');
    id.set('bad');
    await settle();
    expect(el.textContent).toBe('offline');
  } finally {
    destroy();
  }
});
