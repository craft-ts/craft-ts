import {
  craftComputed,
  mutation,
  query,
  insertReactOnMutation,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { asyncStateNode, button, div, p, span, ifNode } from '../index';
import type { ComponentTemplateErrors } from './component';

type Errors<Template> = ComponentTemplateErrors<Template>;
const note = () => p('…');

const saveOf = function* () {
  return yield* mutation('saveProfile', {
    method: (name: string) => name,
    loader: async ({ params }) => [{ label: params }],
  });
};
const usersOf = function* () {
  return yield* query('users', {
    params: () => 'a' as const,
    loader: async () => [{ label: 'x' }],
  });
};

describe('reading the phase to SHOW it answers the obligation', () => {
  it('a disabled button follows isLoading', () => {
    const _template = function* () {
      const save = yield* saveOf();
      return div([
        button({ type: 'submit', disabled: save.isLoading }, 'Enregistrer'),
      ]);
    };
    expectTypeOf<Errors<typeof _template>>().toEqualTypeOf<unknown>();
  });

  it('an aria-busy attribute follows isLoading', () => {
    const _template = function* () {
      const save = yield* saveOf();
      return div({ 'aria-busy': save.isLoading }, [p('Profil')]);
    };
    expectTypeOf<Errors<typeof _template>>().toEqualTypeOf<unknown>();
  });

  it('a rendered text child follows status', () => {
    const _template = function* () {
      const save = yield* saveOf();
      return div([p(save.status)]);
    };
    expectTypeOf<Errors<typeof _template>>().toEqualTypeOf<unknown>();

    const _generator = function* () {
      const save = yield* saveOf();
      return div([
        span(function* () {
          return (yield* save.isLoading()) ? 'Enregistrement…' : 'Enregistrer';
        }),
      ]);
    };
    expectTypeOf<Errors<typeof _generator>>().toEqualTypeOf<unknown>();
  });

  it('a read shown nowhere answers nothing', () => {
    const _notShown = function* () {
      const users = yield* usersOf();
      return div([
        // An `ifNode` condition and a `title` are not visible properties.
        ifNode('probe', users.isLoading, () => p('probe')),
        div({ title: users.status }),
        span(function* () {
          return (yield* users.value())?.[0]?.label ?? '';
        }),
      ]);
    };
    expectTypeOf<Errors<typeof _notShown>>().toEqualTypeOf<{
      readonly ERROR_async_source_loading_without_a_handler: 'users';
    }>();
  });

  it('keeps a data read answering its own obligation, an indicator elsewhere discharges it', () => {
    const _dataOnly = function* () {
      const users = yield* usersOf();
      return div([
        span(function* () {
          return (yield* users.value())?.[0]?.label ?? '';
        }),
      ]);
    };
    expectTypeOf<Errors<typeof _dataOnly>>().toEqualTypeOf<{
      readonly ERROR_async_source_loading_without_a_handler: 'users';
    }>();

    const _discharged = function* () {
      const users = yield* usersOf();
      return div([
        span(function* () {
          return (yield* users.value())?.[0]?.label ?? '';
        }),
        button({ type: 'button', disabled: users.isLoading }, 'Rafraîchir'),
      ]);
    };
    expectTypeOf<Errors<typeof _discharged>>().toEqualTypeOf<unknown>();
  });

  it('discharges reloading too for a reloadable source', () => {
    const _template = function* () {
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
        span(function* () {
          return (yield* users.value())?.[0]?.label ?? '';
        }),
        button({ type: 'button', disabled: users.isLoading }, 'Rafraîchir'),
      ]);
    };
    expectTypeOf<Errors<typeof _template>>().toEqualTypeOf<unknown>();
  });

  it('a derived computed that only reads the phase is shown like the phase', () => {
    const _template = function* () {
      const save = yield* saveOf();
      const busy = yield* craftComputed('busy', function* () {
        return yield* save.isLoading();
      });
      return div([button({ type: 'submit', disabled: busy }, 'Enregistrer')]);
    };
    expectTypeOf<Errors<typeof _template>>().toEqualTypeOf<unknown>();
  });

  it('accepts an asyncStateNode AND a disabled button on the same source', () => {
    const _template = function* () {
      const save = yield* saveOf();
      return div([
        asyncStateNode(save, { loading: note }),
        button({ type: 'submit', disabled: save.isLoading }, 'Enregistrer'),
      ]);
    };
    expectTypeOf<Errors<typeof _template>>().toEqualTypeOf<unknown>();

    const _withData = function* () {
      const users = yield* usersOf();
      return div([
        asyncStateNode(users, { loading: note }),
        span(function* () {
          return (yield* users.value())?.[0]?.label ?? '';
        }),
        button({ type: 'button', disabled: users.isLoading }, 'Rafraîchir'),
      ]);
    };
    expectTypeOf<Errors<typeof _withData>>().toEqualTypeOf<unknown>();
  });

  it('shows the phase through class and data-* properties', () => {
    const _template = function* () {
      const save = yield* saveOf();
      const tone = yield* craftComputed('tone', function* () {
        return (yield* save.isLoading()) ? 'busy' : 'calm';
      });
      return div({ class: tone, 'data-busy': save.status }, [p('Profil')]);
    };
    expectTypeOf<Errors<typeof _template>>().toEqualTypeOf<unknown>();
  });

  it('keeps the obligation of a computed that mixes data and phase', () => {
    const _template = function* () {
      const users = yield* usersOf();
      const summary = yield* craftComputed('summary', function* () {
        const first = (yield* users.value())?.[0]?.label ?? '';
        return `${first}:${yield* users.isLoading()}`;
      });
      return div([
        p(summary),
        button({ type: 'button', disabled: users.isLoading }, 'Rafraîchir'),
      ]);
    };
    expectTypeOf<Errors<typeof _template>>().toEqualTypeOf<unknown>();

    const _unshown = function* () {
      const users = yield* usersOf();
      const summary = yield* craftComputed('summary', function* () {
        return (yield* users.value())?.[0]?.label ?? '';
      });
      return div([p(summary)]);
    };
    expectTypeOf<Errors<typeof _unshown>>().toEqualTypeOf<{
      readonly ERROR_async_source_loading_without_a_handler: 'users';
    }>();
  });

  it('answers a computed with asyncStateNode', () => {
    const _template = function* () {
      const users = yield* usersOf();
      const summary = yield* craftComputed('summary', function* () {
        return (yield* users.value())?.[0]?.label ?? '';
      });
      return div([asyncStateNode(summary, { loading: note }), p(summary)]);
    };
    expectTypeOf<Errors<typeof _template>>().toEqualTypeOf<unknown>();
  });
});
