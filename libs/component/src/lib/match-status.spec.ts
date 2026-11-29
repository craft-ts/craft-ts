// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  craftComputed,
  craftService,
  insertQueryPipe,
  mutation,
  query,
} from '@craft-ts/core';
import { craftComponent, div, p, span } from '../index';
import { renderCraftComponent } from './testing';

const slowUser = async (): Promise<{ name: string }> => {
  await new Promise((resolve) => setTimeout(resolve, 1000));
  return { name: 'Ada' };
};

describe('source.matchStatus', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('renders loading then otherwise, from the instance in a template', async () => {
    const { StatusView, provideStatusView } = craftService(
      { name: 'statusView', providedIn: 'toProvide' },
      function* () {
        const users = yield* query('users', {
          params: () => true,
          loader: slowUser,
        });
        yield* craftComputed('firstName', function* () {
          return (yield* users.value())?.name ?? '';
        });
      },
    );

    const root = craftComponent(
      'statusMatchInstance',
      { providers: [provideStatusView()] },
      function* () {
        const { users, firstName } = yield* StatusView();
        return div([
          users.matchStatus({
            loading: () => p('chargement utilisateurs'),
            otherwise: () => span(firstName),
          }),
        ]);
      },
    );

    const { nativeElement: element, flush, destroy } =
      await renderCraftComponent(root);
    expect(element.textContent).toContain('chargement utilisateurs');

    await vi.runAllTimersAsync();
    await flush();
    expect(element.textContent).toContain('Ada');
    expect(element.textContent).not.toContain('chargement');
    destroy();
  });

  it('renders loading then otherwise, from a service shortcut in a direct template', async () => {
    const { ShortcutView, provideShortcutView } = craftService(
      { name: 'shortcutView', providedIn: 'toProvide' },
      function* () {
        const users = yield* query('users', {
          params: () => true,
          loader: slowUser,
        });
        yield* craftComputed('firstName', function* () {
          return (yield* users.value())?.name ?? '';
        });
      },
    );

    const root = craftComponent(
      'statusMatchShortcut',
      { providers: [provideShortcutView()] },
      () =>
        div([
          ShortcutView.users.matchStatus({
            loading: () => p('chargement raccourci'),
            otherwise: () => span(ShortcutView.firstName),
          }),
        ]),
    );

    const { nativeElement: element, flush, destroy } =
      await renderCraftComponent(root);
    expect(element.textContent).toContain('chargement raccourci');

    await vi.runAllTimersAsync();
    await flush();
    expect(element.textContent).toContain('Ada');
    expect(element.textContent).not.toContain('chargement');
    destroy();
  });

  it('drives with yield* in a computed, and from an insertion context', async () => {
    const { ComputedView, provideComputedView } = craftService(
      { name: 'computedView', providedIn: 'toProvide' },
      function* () {
        const users = yield* query(
          'users',
          { params: () => true, loader: slowUser },
          insertQueryPipe(
            function* ({ resource }) {
              return {
                fromInsertion: yield* craftComputed(
                  'fromInsertion',
                  function* () {
                    return yield* resource.matchStatus({
                      loading: () => '[ins: loading]',
                      otherwise: function* () {
                        return `[ins: ${(yield* resource.value())?.name}]`;
                      },
                    });
                  },
                ),
              };
            },
            function* ({ resource }) {
              return {
                hasIt: yield* craftComputed('hasIt', () => resource.hasValue()),
              };
            },
          ),
        );
        yield* craftComputed('label', function* () {
          return yield* users.matchStatus({
            loading: () => '[cmp: loading]',
            otherwise: function* () {
              return `[cmp: ${(yield* users.value())?.name}]`;
            },
          });
        });
      },
    );

    const root = craftComponent(
      'statusMatchComputed',
      { providers: [provideComputedView()] },
      () =>
        div([
          span(ComputedView.label),
          span(ComputedView.users.fromInsertion),
        ]),
    );

    const { nativeElement: element, flush, destroy } =
      await renderCraftComponent(root);
    expect(element.textContent).toContain('[cmp: loading]');
    expect(element.textContent).toContain('[ins: loading]');

    await vi.runAllTimersAsync();
    await flush();
    expect(element.textContent).toContain('[cmp: Ada]');
    expect(element.textContent).toContain('[ins: Ada]');
    destroy();
  });

  it('covers a mutation (idle falls to otherwise)', async () => {
    const { SaveView, provideSaveView } = craftService(
      { name: 'saveView', providedIn: 'toProvide' },
      function* () {
        const save = yield* mutation('save', {
          method: (name: string) => name,
          loader: async ({ params }) => {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            return { name: params };
          },
        });
        yield* craftComputed('saveLabel', function* () {
          return yield* save.matchStatus({
            loading: () => 'saving',
            idle: () => 'idle',
            otherwise: function* () {
              return `saved ${(yield* save.value())?.name}`;
            },
          });
        });
      },
    );

    let trigger: (() => void) | undefined;
    const root = craftComponent(
      'statusMatchMutation',
      { providers: [provideSaveView()] },
      function* () {
        const view = yield* SaveView();
        trigger = () => view.save.mutate('Ada');
        return div([span(view.saveLabel)]);
      },
    );

    const { nativeElement: element, flush, destroy } =
      await renderCraftComponent(root);
    expect(element.textContent).toBe('idle');
    trigger!();
    await flush();
    expect(element.textContent).toBe('saving');
    await vi.runAllTimersAsync();
    await flush();
    expect(element.textContent).toBe('saved Ada');
    destroy();
  });
});

/**
 * Type-level contract, checked by the compiler and never run: rendering a
 * source's value needs `matchStatus` (or `loadingIgnored`), `loading` cannot be
 * left out, a key must be a status, and `status` is gone.
 */
export function matchStatusTypeContract(): void {
  type Item = { text: string };
  const loader = async (): Promise<Item> => ({ text: '' });

  // 1. Gabarit, instance : users.matchStatus(...) -> OK
  craftComponent('instanceOk', {}, function* () {
    const users = yield* query('users', { params: () => true, loader });
    const label = yield* craftComputed('label', function* () {
      return (yield* users.value())?.text ?? '';
    });
    return div([
      users.matchStatus({
        loading: () => p('Chargement…'),
        otherwise: () => span(label),
      }),
    ]);
  });

  // 2. Gabarit, instance : rien sur le loading -> ERREUR
  // @ts-expect-error value rendue sans loading
  craftComponent('instanceKo', {}, function* () {
    const users = yield* query('users', { params: () => true, loader });
    const label = yield* craftComputed('label', function* () {
      return (yield* users.value())?.text ?? '';
    });
    return div([span(label)]);
  });

  // 3. Computed : yield* users.matchStatus(...) -> OK, sortie typée string
  craftComponent('computedOk', {}, function* () {
    const users = yield* query('users', { params: () => true, loader });
    const label = yield* craftComputed('label', function* () {
      const text = yield* users.matchStatus({
        loading: () => 'Chargement…',
        otherwise: function* () {
          return (yield* users.value())?.text ?? '';
        },
      });
      const check: string = text;
      return check;
    });
    return div([span(label)]);
  });

  // 4. `loading` oublié -> ERREUR
  craftComponent('missingLoading', {}, function* () {
    const users = yield* query('users', { params: () => true, loader });
    return div([
      // @ts-expect-error loading manquant
      users.matchStatus({ otherwise: () => p('ok') }),
    ]);
  });

  // 5. Clé inconnue (faute de frappe) -> ERREUR
  craftComponent('typo', {}, function* () {
    const users = yield* query('users', { params: () => true, loader });
    return div([
      users.matchStatus({
        loading: () => p('…'),
        otherwise: () => p('ok'),
        // @ts-expect-error clé qui n'est pas un statut
        resolvd: () => p('typo'),
      }),
    ]);
  });

  // 6. `status` n'existe plus
  craftComponent('noStatus', {}, function* () {
    const users = yield* query('users', { params: () => true, loader });
    // @ts-expect-error status retiré
    void users.status;
    return div([]);
  });

  // 7. Service + raccourcis (style de la démo)
  const { UsersView } = craftService(
    { name: 'usersView', providedIn: 'global' },
    function* () {
      yield* query(
        'usersQ',
        { params: () => true, loader },
        insertQueryPipe(function* ({ resource }) {
          return {
            label: yield* craftComputed('label', function* () {
              return (yield* resource.value())?.text ?? '';
            }),
            // 7a. Insertion : resource.matchStatus dans un computed -> décharge
            statusText: yield* craftComputed('statusText', function* () {
              return yield* resource.matchStatus({
                loading: () => 'Chargement…',
                exception: () => 'Erreur',
                otherwise: function* () {
                  return (yield* resource.value())?.text ?? '';
                },
              });
            }),
          };
        }, function* ({ resource }) {
          return { hasIt: yield* craftComputed('hasIt', () => resource.hasValue()) };
        }),
      );
    },
  );

  // 7b. Raccourci en gabarit direct : View.usersQ.matchStatus(...) -> OK
  craftComponent('shortcutOk', {}, () =>
    div([
      UsersView.usersQ.matchStatus({
        loading: () => p('Chargement…'),
        otherwise: () => span(UsersView.usersQ.label),
      }),
    ]),
  );

  // 7c. Raccourci sans gestion du loading -> ERREUR
  // @ts-expect-error value rendue sans loading
  craftComponent('shortcutKo', {}, () =>
    div([span(UsersView.usersQ.label)]),
  );

  // 7d. Le computed d'insertion qui matche le statut se rend seul -> OK
  craftComponent('insertionOk', {}, () =>
    div([span(UsersView.usersQ.statusText)]),
  );
}
