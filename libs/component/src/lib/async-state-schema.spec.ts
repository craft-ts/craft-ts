// @vitest-environment jsdom
import {
  asyncProcess,
  craftException,
  craftSignal as signal,
  mutation,
  query,
} from '@craft-ts/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  asyncStateNode,
  craftComponent,
  div,
  ifNode,
  noFeedback,
  p,
} from '../index';
import { renderCraftComponent } from './testing';

/**
 * A value refused by a schema is answered like any other exception:
 * `SCHEMA_VALIDATION_ERROR` is one of the codes of the source that declares the
 * schema, and the handler is rendered.
 */

const Term = z.string().min(3);
const refused = () => p('[refused]');
const exception = { SCHEMA_VALIDATION_ERROR: refused };
const loading = noFeedback('These tests only observe the refusal.');
const handlers = { loading, reloading: loading, exception };
const idleHandlers = { ...handlers, idle: loading };

async function mount(root: unknown) {
  const mounted = await (
    renderCraftComponent as unknown as (component: unknown) => Promise<{
      nativeElement: HTMLElement;
      flush: () => Promise<void>;
      destroy: () => void;
    }>
  )(root);
  const settle = async () => {
    await vi.advanceTimersByTimeAsync(50);
    await mounted.flush();
  };
  await settle();
  return { ...mounted, settle };
}

type Trigger = { run: () => void };

/** Renders, runs the trigger, and tells whether the handler is on screen. */
async function shows(root: unknown, trigger?: Trigger) {
  const view = await mount(root);
  try {
    trigger?.run();
    await view.settle();
    return view.nativeElement.textContent?.includes('[refused]') ?? false;
  } finally {
    view.destroy();
  }
}

const accept = () => ({ action: 'accept' }) as const;

describe('asyncStateNode and a schema refusal', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('query', () => {
    it('methodSchema', async () => {
      const trigger: Trigger = { run: () => undefined };
      const root = craftComponent('queryMethod', function* () {
        const search = yield* query('search', {
          methodSchema: Term,
          method: (term: string) => term,
          loader: async () => 'a',
        });
        trigger.run = () => void search.call('a');
        return div([
          asyncStateNode(search, idleHandlers),
          p(function* () {
            return String(yield* search.settledValue());
          }),
        ]);
      });
      expect(await shows(root, trigger)).toBe(true);
    });

    it('paramsSchema beside a method', async () => {
      const trigger: Trigger = { run: () => undefined };
      const root = craftComponent('queryParamsMethod', function* () {
        const search = yield* query('search', {
          paramsSchema: Term,
          method: (term: string) => term,
          loader: async () => 'a',
        });
        trigger.run = () => void search.call('a');
        return div([
          asyncStateNode(search, idleHandlers),
          p(function* () {
            return String(yield* search.settledValue());
          }),
        ]);
      });
      expect(await shows(root, trigger)).toBe(true);
    });

    it('paramsSchema on reactive params, and its recovery', async () => {
      const term = signal('a');
      const root = craftComponent('queryParams', function* () {
        const search = yield* query('search', {
          paramsSchema: Term,
          params: () => term(),
          loader: async () => 'a',
        });
        return div([
          asyncStateNode(search, handlers),
          p(function* () {
            return String(yield* search.settledValue());
          }),
        ]);
      });
      const view = await mount(root);
      try {
        expect(view.nativeElement.textContent).toContain('[refused]');
        term.set('ada');
        await view.settle();
        expect(view.nativeElement.textContent).not.toContain('[refused]');
      } finally {
        view.destroy();
      }
    });

    it('stays idle while the params are undefined, if the schema allows it', async () => {
      const term = signal<string | undefined>(undefined);
      const root = craftComponent('queryIdle', function* () {
        const search = yield* query('search', {
          paramsSchema: Term.optional(),
          params: () => term(),
          loader: async () => 'a',
        });
        return div([
          asyncStateNode(search, idleHandlers),
          p(function* () {
            return String(yield* search.settledValue());
          }),
        ]);
      });
      expect(await shows(root)).toBe(false);
    });

    it('loaderSchema', async () => {
      const root = craftComponent('queryLoader', function* () {
        const search = yield* query('search', {
          loaderSchema: Term,
          params: () => 'ada',
          loader: async () => 'a',
        });
        return div([
          asyncStateNode(search, handlers),
          p(function* () {
            return String(yield* search.settledValue());
          }),
        ]);
      });
      expect(await shows(root)).toBe(true);
    });

    it('loaderSchema beside a method', async () => {
      const trigger: Trigger = { run: () => undefined };
      const root = craftComponent('queryLoaderMethod', function* () {
        const search = yield* query('search', {
          loaderSchema: Term,
          method: (term: string) => term,
          loader: async () => 'a',
        });
        trigger.run = () => void search.call('a');
        return div([
          asyncStateNode(search, idleHandlers),
          p(function* () {
            return String(yield* search.settledValue());
          }),
        ]);
      });
      expect(await shows(root, trigger)).toBe(true);
    });

    it('loaderSchema on a stream', async () => {
      const trigger: Trigger = { run: () => undefined };
      const root = craftComponent('mutationStream', function* () {
        const live = yield* mutation('live', {
          loaderSchema: Term,
          method: (channel: string) => channel,
          stream: async () => signal({ value: 'a' }),
        });
        trigger.run = () => void live.mutate('ada');
        return div([
          asyncStateNode(live, idleHandlers),
          p(function* () {
            return String(yield* live.settledValue());
          }),
        ]);
      });
      expect(await shows(root, trigger)).toBe(true);
    });

    it('loaderSchema with an identifier, answered key by key', async () => {
      const root = craftComponent('queryById', function* () {
        const users = yield* query('users', {
          loaderSchema: Term,
          params: () => 'u1',
          identifier: (id) => id,
          loader: async () => 'a',
        });
        return div([
          ifNode(
            'u1',
            function* () {
              return users.select('u1') !== undefined;
            },
            () =>
              div([
                asyncStateNode(users.select('u1')!, handlers),
                p(function* () {
                  return String(yield* users.select('u1')!.settledValue());
                }),
              ]),
          ),
        ]);
      });
      expect(await shows(root)).toBe(true);
    });

    it('methodSchema with an identifier, on a key already there', async () => {
      const trigger: Trigger = { run: () => undefined };
      let refuse: () => void = () => undefined;
      const root = craftComponent('queryByIdMethod', function* () {
        const users = yield* query('users', {
          methodSchema: Term,
          method: (id: string) => id,
          identifier: (id) => id,
          loader: async () => 'a',
        });
        trigger.run = () => void users.call('ada');
        refuse = () => void users.call('a');
        return div([
          ifNode(
            'ada',
            function* () {
              return users.select('ada') !== undefined;
            },
            () =>
              div([
                asyncStateNode(users.select('ada')!, idleHandlers),
                p(function* () {
                  return String(yield* users.select('ada')!.settledValue());
                }),
              ]),
          ),
        ]);
      });
      const view = await mount(root);
      try {
        trigger.run();
        await view.settle();
        expect(view.nativeElement.textContent).not.toContain('[refused]');
        refuse();
        await view.settle();
        expect(view.nativeElement.textContent).toContain('[refused]');
      } finally {
        view.destroy();
      }
    });

    it('beside an insertion', async () => {
      const root = craftComponent('queryInsertion', function* () {
        const search = yield* query(
          'search',
          {
            loaderSchema: Term,
            params: () => 'ada',
            loader: async () => 'a',
          },
          function* () {
            return;
          },
        );
        return div([
          asyncStateNode(search, handlers),
          p(function* () {
            return String(yield* search.settledValue());
          }),
        ]);
      });
      expect(await shows(root)).toBe(true);
    });
  });

  describe('mutation', () => {
    it('methodSchema', async () => {
      const trigger: Trigger = { run: () => undefined };
      const root = craftComponent('mutationMethod', function* () {
        const save = yield* mutation('save', {
          methodSchema: Term,
          method: (term: string) => term,
          loader: async () => 'a',
        });
        trigger.run = () => void save.mutate('a');
        return div([
          asyncStateNode(save, idleHandlers),
          p(function* () {
            return String(yield* save.settledValue());
          }),
        ]);
      });
      expect(await shows(root, trigger)).toBe(true);
    });

    it('paramsSchema', async () => {
      const root = craftComponent('mutationParams', function* () {
        const save = yield* mutation('save', {
          paramsSchema: Term,
          params: () => 'a',
          loader: async () => 'a',
        });
        return div([
          asyncStateNode(save, idleHandlers),
          p(function* () {
            return String(yield* save.settledValue());
          }),
        ]);
      });
      expect(await shows(root)).toBe(true);
    });

    it('loaderSchema', async () => {
      const trigger: Trigger = { run: () => undefined };
      const root = craftComponent('mutationLoader', function* () {
        const save = yield* mutation('save', {
          loaderSchema: Term,
          method: (term: string) => term,
          loader: async () => 'a',
        });
        trigger.run = () => void save.mutate('a');
        return div([
          asyncStateNode(save, idleHandlers),
          p(function* () {
            return String(yield* save.settledValue());
          }),
        ]);
      });
      expect(await shows(root, trigger)).toBe(true);
    });

    it('loaderSchema with an identifier', async () => {
      const trigger: Trigger = { run: () => undefined };
      const root = craftComponent('mutationById', function* () {
        const save = yield* mutation('save', {
          loaderSchema: Term,
          method: (id: string) => id,
          identifier: (id) => id,
          loader: async () => 'a',
        });
        trigger.run = () => void save.mutate('a');
        return div([
          ifNode(
            'a',
            function* () {
              return save.select('a') !== undefined;
            },
            () =>
              div([
                asyncStateNode(save.select('a')!, idleHandlers),
                p(function* () {
                  return String(yield* save.select('a')!.settledValue());
                }),
              ]),
          ),
        ]);
      });
      expect(await shows(root, trigger)).toBe(true);
    });
  });

  describe('asyncProcess', () => {
    it('methodSchema', async () => {
      const trigger: Trigger = { run: () => undefined };
      const root = craftComponent('processMethod', function* () {
        const run = yield* asyncProcess('run', {
          methodSchema: Term,
          method: (term: string) => term,
          loader: async () => 'a',
        });
        trigger.run = () => void run.method('a');
        return div([
          asyncStateNode(run, idleHandlers),
          p(function* () {
            return String(yield* run.settledValue());
          }),
        ]);
      });
      expect(await shows(root, trigger)).toBe(true);
    });

    it('paramsSchema', async () => {
      const root = craftComponent('processParams', function* () {
        const run = yield* asyncProcess('run', {
          paramsSchema: Term,
          params: () => 'a',
          loader: async () => 'a',
        });
        return div([
          asyncStateNode(run, idleHandlers),
          p(function* () {
            return String(yield* run.settledValue());
          }),
        ]);
      });
      expect(await shows(root)).toBe(true);
    });

    it('loaderSchema', async () => {
      const trigger: Trigger = { run: () => undefined };
      const root = craftComponent('processLoader', function* () {
        const run = yield* asyncProcess('run', {
          loaderSchema: Term,
          method: (term: string) => term,
          loader: async () => 'a',
        });
        trigger.run = () => void run.method('a');
        return div([
          asyncStateNode(run, idleHandlers),
          p(function* () {
            return String(yield* run.settledValue());
          }),
        ]);
      });
      expect(await shows(root, trigger)).toBe(true);
    });

    it('loaderSchema with an identifier', async () => {
      const trigger: Trigger = { run: () => undefined };
      const root = craftComponent('processById', function* () {
        const run = yield* asyncProcess('run', {
          loaderSchema: Term,
          method: (id: string) => id,
          identifier: (id) => id,
          loader: async () => 'a',
        });
        trigger.run = () => void run.method('a');
        return div([
          ifNode(
            'a',
            function* () {
              return run.select('a') !== undefined;
            },
            () =>
              div([
                asyncStateNode(run.select('a')!, idleHandlers),
                p(function* () {
                  return String(yield* run.select('a')!.settledValue());
                }),
              ]),
          ),
        ]);
      });
      expect(await shows(root, trigger)).toBe(true);
    });
  });

  it('never raises the code when the policy accepts the value', async () => {
    const trigger: Trigger = { run: () => undefined };
    const root = craftComponent('accepted', function* () {
      const save = yield* mutation('save', {
        methodSchema: Term,
        schemaValidationPolicy: accept,
        method: (term: string) => term,
        loader: async () => 'a',
      });
      trigger.run = () => void save.mutate('a');
      return div([
        asyncStateNode(save, idleHandlers),
        p(function* () {
          return String(yield* save.settledValue());
        }),
      ]);
    });
    expect(await shows(root, trigger)).toBe(false);
  });

  describe('types', () => {
    it('asks for the code beside the other codes of the source', () => {
      // @ts-expect-error and the template as a whole refuses the omission
      craftComponent('required', function* () {
        const save = yield* mutation('save', {
          methodSchema: Term,
          method: (term: string) => term,
          loader: async ({ params }) =>
            params === 'x' ? craftException({ _tag: 'DOWN' }) : params,
        });
        const search = yield* query('search', {
          loaderSchema: Term,
          params: () => 'ada',
          loader: async () => 'a',
        });
        const run = yield* asyncProcess('run', {
          paramsSchema: Term,
          params: () => 'a',
          loader: async () => 'a',
        });
        const inserted = yield* query(
          'inserted',
          { loaderSchema: Term, params: () => 'ada', loader: async () => 'a' },
          function* () {
            return;
          },
        );
        return div([
          asyncStateNode(save, {
            loading,
            idle: loading,
            // @ts-expect-error SCHEMA_VALIDATION_ERROR has no handler
            exception: {},
          }),
          p(function* () {
            return String(yield* save.settledValue());
          }),
          asyncStateNode(search, {
            loading,
            reloading: loading,
            // @ts-expect-error SCHEMA_VALIDATION_ERROR has no handler
            exception: {},
          }),
          p(function* () {
            return String(yield* search.settledValue());
          }),
          asyncStateNode(run, {
            loading,
            idle: loading,
            // @ts-expect-error SCHEMA_VALIDATION_ERROR has no handler
            exception: {},
          }),
          p(function* () {
            return String(yield* run.settledValue());
          }),
          asyncStateNode(inserted, {
            loading,
            reloading: loading,
            // @ts-expect-error SCHEMA_VALIDATION_ERROR has no handler
            exception: {},
          }),
          p(function* () {
            return String(yield* inserted.settledValue());
          }),
        ]);
      });
    });

    it('asks nothing of a source without a schema', () => {
      craftComponent('unchanged', function* () {
        const save = yield* mutation('save', {
          method: (term: string) => term,
          loader: async () => 'a',
        });
        const search = yield* query('search', {
          params: () => 'ada',
          loader: async () => 'a',
        });
        const run = yield* asyncProcess('run', {
          method: (term: string) => term,
          loader: async () => 'a',
        });
        return div([
          asyncStateNode(save, { loading, idle: loading, exception: {} }),
          p(function* () {
            return String(yield* save.settledValue());
          }),
          // @ts-expect-error a source without a schema never raises it
          asyncStateNode(search, {
            loading,
            reloading: loading,
            exception,
          }),
          p(function* () {
            return String(yield* search.settledValue());
          }),
          asyncStateNode(run, { loading, idle: loading, exception: {} }),
          p(function* () {
            return String(yield* run.settledValue());
          }),
        ]);
      });
    });
  });
});
