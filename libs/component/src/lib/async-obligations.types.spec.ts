import {
  asyncProcess,
  craftComputed,
  craftSignal as signal,
  insertReactOnMutation,
  mutation,
  query,
  settled,
  state,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { asyncStateNode, div, noFeedback, p, span } from '../index';
import type { ComponentTemplateErrors } from './component';

type Errors<Template> = ComponentTemplateErrors<Template>;
const note = () => p('…');

describe('async obligations travel through every read of the phase', () => {
  describe('hole 1 — raw reads', () => {
    it('requires a loading handler when a binding reads `.value()`', () => {
      const _rawValue = function* () {
        const users = yield* query('users', {
          params: () => 'a' as const,
          loader: async () => [{ label: 'x' }],
        });
        return div([
          p(function* () {
            return (yield* users.value())?.[0]?.label ?? '';
          }),
        ]);
      };
      expectTypeOf<Errors<typeof _rawValue>>().toEqualTypeOf<{
        readonly ERROR_async_source_loading_without_a_handler: 'users';
      }>();
    });
  });

  describe('hole 1 — every raw read of a phase', () => {
    const usersOf = function* () {
      return yield* query('users', {
        params: () => 'a' as const,
        loader: async () => [{ label: 'x' }],
      });
    };
    type Loading = {
      readonly ERROR_async_source_loading_without_a_handler: 'users';
    };

    it('covers resource.value(); status() and isLoading() answer for themselves when shown', () => {
      // The phase is what a template reads to SHOW it: rendered as text, it is
      // already the feedback (see async-shown-phase.types.spec.ts).
      const _status = function* () {
        const users = yield* usersOf();
        return div([
          p(function* () {
            return String(yield* users.status());
          }),
        ]);
      };
      expectTypeOf<Errors<typeof _status>>().toEqualTypeOf<unknown>();
      const _isLoading = function* () {
        const users = yield* usersOf();
        return div([
          p(function* () {
            return String(yield* users.isLoading());
          }),
        ]);
      };
      expectTypeOf<Errors<typeof _isLoading>>().toEqualTypeOf<unknown>();
      const _resourceValue = function* () {
        const users = yield* usersOf();
        return div([
          p(function* () {
            return String(yield* users.resource.value());
          }),
        ]);
      };
      expectTypeOf<Errors<typeof _resourceValue>>().toEqualTypeOf<Loading>();
    });

    it('is carried by a generator craftComputed, and by a computed of a computed', () => {
      const _computed = function* () {
        const users = yield* usersOf();
        const label = yield* craftComputed('label', function* () {
          return (yield* users.value())?.[0]?.label ?? '';
        });
        return div([span(label)]);
      };
      expectTypeOf<Errors<typeof _computed>>().toEqualTypeOf<Loading>();

      const _transitive = function* () {
        const users = yield* usersOf();
        const label = yield* craftComputed('label', function* () {
          return (yield* users.value())?.[0]?.label ?? '';
        });
        const upper = yield* craftComputed('upper', function* () {
          return (yield* label()).toUpperCase();
        });
        return div([span(upper)]);
      };
      expectTypeOf<Errors<typeof _transitive>>().toEqualTypeOf<Loading>();
    });

    it('is lifted by the handler of the phase', () => {
      const _answered = function* () {
        const users = yield* usersOf();
        const label = yield* craftComputed('label', function* () {
          return (yield* users.value())?.[0]?.label ?? '';
        });
        return div([
          asyncStateNode(users, { loading: note }),
          span(label),
          p(function* () {
            return (yield* users.value())?.[0]?.label ?? '';
          }),
        ]);
      };
      expectTypeOf<Errors<typeof _answered>>().toEqualTypeOf<unknown>();
    });

    it('asks for reloading too when the source is reloadable', () => {
      const _save = function* () {
        const rename = yield* mutation('rename', {
          method: (name: string) => name,
          loader: async ({ params }) => [{ label: params }],
        });
        const users = yield* query(
          'users',
          {
            params: () => 'a' as const,
            loader: async () => [{ label: 'x' }],
          },
          insertReactOnMutation(rename, {
            reload: { onMutationResolved: true },
          }),
        );
        return div([
          asyncStateNode.observe(rename, { busy: note }),
          asyncStateNode(users, { loading: note }),
          p(function* () {
            return (yield* users.value())?.[0]?.label ?? '';
          }),
        ]);
      };
      expectTypeOf<Errors<typeof _save>>().toEqualTypeOf<{
        readonly ERROR_async_source_reloaded_without_a_reloading_handler: 'users';
      }>();
    });
  });

  describe('hole 2 — reloading lost', () => {
    it('requires reloading for a query inserted with a computed and preservePreviousValue', () => {
      const _missing = function* () {
        const revision = yield* state('revision', 0);
        const sales = yield* query(
          'sales',
          {
            params: function* () {
              return yield* revision();
            },
            preservePreviousValue: () => true,
            loader: async ({ params }) => ({ euros: params }),
          },
          function* ({ settledState }) {
            yield* craftComputed('label', function* () {
              return (yield* settledState()).euros + ' €';
            });
          },
        );
        return div([
          asyncStateNode(sales, { loading: note }),
          span(sales.label),
        ]);
      };
      expectTypeOf<Errors<typeof _missing>>().toEqualTypeOf<{
        readonly ERROR_async_source_reloaded_without_a_reloading_handler: 'sales';
      }>();
    });
  });

  describe('hole 3 — a process run again keeps its previous value', () => {
    it('requires reloading when the previous value is preserved', () => {
      const _missing = function* () {
        const report = yield* asyncProcess('report', {
          method: (id: number) => id,
          preservePreviousValue: () => true,
          loader: async ({ params }) => ({ total: params }),
        });
        return div([
          asyncStateNode(report, { idle: note, loading: note }),
          span(function* () {
            return String((yield* settled(report)).total);
          }),
        ]);
      };
      expectTypeOf<Errors<typeof _missing>>().toEqualTypeOf<{
        readonly ERROR_async_source_reloaded_without_a_reloading_handler: 'report';
      }>();

      const _answered = function* () {
        const report = yield* asyncProcess('report', {
          method: (id: number) => id,
          preservePreviousValue: () => true,
          loader: async ({ params }) => ({ total: params }),
        });
        return div([
          asyncStateNode(report, {
            idle: note,
            loading: note,
            reloading: noFeedback('Le bilan précédent reste affiché.'),
          }),
          span(function* () {
            return String((yield* settled(report)).total);
          }),
        ]);
      };
      expectTypeOf<Errors<typeof _answered>>().toEqualTypeOf<unknown>();

      const _busy = function* () {
        const report = yield* asyncProcess('report', {
          method: (id: number) => id,
          preservePreviousValue: () => true,
          loader: async ({ params }) => ({ total: params }),
        });
        return div([
          asyncStateNode(report, { idle: note, busy: note }),
          span(function* () {
            return String((yield* settled(report)).total);
          }),
        ]);
      };
      expectTypeOf<Errors<typeof _busy>>().toEqualTypeOf<unknown>();
    });

    it('keeps a process that drops its value on a second run unchanged', () => {
      const _dropped = function* () {
        const report = yield* asyncProcess('report', {
          method: (id: number) => id,
          loader: async ({ params }) => ({ total: params }),
        });
        return div([
          asyncStateNode(report, { idle: note, loading: note }),
          span(function* () {
            return String((yield* settled(report)).total);
          }),
        ]);
      };
      expectTypeOf<Errors<typeof _dropped>>().toEqualTypeOf<unknown>();
    });

    it('carries the obligation into a computed of the insertion', () => {
      const _missing = function* () {
        const report = yield* asyncProcess(
          'report',
          {
            method: (id: number) => id,
            preservePreviousValue: () => true,
            loader: async ({ params }) => ({ total: params }),
          },
          function* ({ settledState }) {
            yield* craftComputed('label', function* () {
              return (yield* settledState()).total + ' €';
            });
          },
        );
        return div([
          asyncStateNode(report, { idle: note, loading: note }),
          span(report.label),
        ]);
      };
      expectTypeOf<Errors<typeof _missing>>().toEqualTypeOf<{
        readonly ERROR_async_source_reloaded_without_a_reloading_handler: 'report';
      }>();
    });

    it('accepts loading alone for a mutation: a repeated save is announced as loading', () => {
      const _saved = function* () {
        const save = yield* mutation('save', {
          method: (id: number) => id,
          preservePreviousValue: () => true,
          loader: async ({ params }) => [params],
        });
        return div([
          asyncStateNode(save, { idle: note, loading: note }),
          span(function* () {
            return String((yield* settled(save))[0]);
          }),
        ]);
      };
      expectTypeOf<Errors<typeof _saved>>().toEqualTypeOf<unknown>();
    });
  });
  describe('hole 4 — a query run again by its method or a plain params function', () => {
    type Reloaded = {
      readonly ERROR_async_source_reloaded_without_a_reloading_handler: 'users';
    };

    it('requires reloading for a query run again by its method', () => {
      const _missing = function* () {
        const users = yield* query('users', {
          method: (term: string) => term,
          loader: async ({ params }) => [{ label: params }],
        });
        return div([
          asyncStateNode(users, { idle: note, loading: note }),
          span(function* () {
            return (yield* settled(users))[0].label;
          }),
        ]);
      };
      expectTypeOf<Errors<typeof _missing>>().toEqualTypeOf<Reloaded>();

      const _answered = function* () {
        const users = yield* query('users', {
          method: (term: string) => term,
          loader: async ({ params }) => [{ label: params }],
        });
        return div([
          asyncStateNode(users, { idle: note, busy: note }),
          span(function* () {
            return (yield* settled(users))[0].label;
          }),
        ]);
      };
      expectTypeOf<Errors<typeof _answered>>().toEqualTypeOf<unknown>();
    });

    it('requires reloading for a plain function params that depends on a signal', () => {
      const _missing = function* () {
        const term = signal<string>('a');
        const users = yield* query('users', {
          params: () => term(),
          loader: async ({ params }) => [{ label: params }],
        });
        return div([
          asyncStateNode(users, { loading: note }),
          span(function* () {
            return (yield* settled(users))[0].label;
          }),
        ]);
      };
      expectTypeOf<Errors<typeof _missing>>().toEqualTypeOf<Reloaded>();

      const _answered = function* () {
        const term = signal<string>('a');
        const users = yield* query('users', {
          params: () => term(),
          loader: async ({ params }) => [{ label: params }],
        });
        return div([
          asyncStateNode(users, {
            loading: note,
            reloading: noFeedback('La liste précédente reste affichée.'),
          }),
          span(function* () {
            return (yield* settled(users))[0].label;
          }),
        ]);
      };
      expectTypeOf<Errors<typeof _answered>>().toEqualTypeOf<unknown>();
    });

    it('asks nothing of a query that can never run twice', () => {
      const _never = function* () {
        const users = yield* query('users', {
          params: function* () {
            return 'a';
          },
          loader: async ({ params }) => [{ label: params }],
        });
        return div([
          asyncStateNode(users, { loading: note }),
          span(function* () {
            return (yield* settled(users))[0].label;
          }),
        ]);
      };
      expectTypeOf<Errors<typeof _never>>().toEqualTypeOf<unknown>();
    });
  });
});
