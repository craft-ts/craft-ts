// @vitest-environment jsdom
import {
  craftException,
  craftSignal as signal,
  mutation,
  query,
} from '@craft-ts/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  asyncStateNode,
  CraftUnhandledPendingError,
  button,
  craftComponent,
  div,
  forNode,
  header,
  noFeedback,
  p,
  pendingNode,
  span,
  ul,
} from '../index';
import type { CraftNodeChildren } from './render/vnode';
import { renderCraftComponent } from './testing';
import { slotted } from './async-slot.fixture';

const delay = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

async function mount(root: unknown) {
  const mounted = await (
    renderCraftComponent as unknown as (component: unknown) => Promise<{
      nativeElement: HTMLElement;
      flush: () => Promise<void>;
      destroy: () => void;
    }>
  )(root);
  const settle = async (ms = 100) => {
    await vi.advanceTimersByTimeAsync(ms);
    await mounted.flush();
  };
  return { ...mounted, settle };
}

const text = (element: Element, selector: string) =>
  element.querySelector(selector)?.textContent ?? null;

describe('asyncStateNode runtime', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports the states of a list at the header, away from the data', async () => {
    const search = signal('ada');
    const fail = signal(false);
    const root = craftComponent('headerIndicator', function* () {
      const users = yield* query('users', {
        params: () => search(),
        loader: async ({ params }) => {
          await delay(100);
          return fail()
            ? craftException({ _tag: 'USERS_DOWN' })
            : [{ id: params, name: `user ${params}` }];
        },
      });
      return div([
        header([
          slotted(
            asyncStateNode(users, {
              loading: () => p('Chargement…'),
              reloading: () => p('Actualisation…'),
              exception: { USERS_DOWN: () => p('Service indisponible') },
            }),
          ),
        ]),
        ul([
          forNode(users.settledValue, { track: (user) => user.id }, (user) =>
            span(function* () {
              return (yield* user()).name;
            }),
          ),
        ]),
      ]);
    });
    const { nativeElement, settle, destroy } = await mount(root);
    try {
      expect(text(nativeElement, 'header')).toBe('Chargement…');
      expect(text(nativeElement, 'ul')).toBe('');
      expect(nativeElement.querySelector('header [aria-busy="true"]')).not.toBe(
        null,
      );

      await settle();
      expect(text(nativeElement, 'header')).toBe('');
      expect(text(nativeElement, 'ul')).toBe('user ada');

      // A new search refetches: the old rows stay, the header reports it.
      search.set('grace');
      await settle(1);
      expect(text(nativeElement, 'header')).toBe('Actualisation…');
      expect(text(nativeElement, 'ul')).toBe('user ada');
      await settle();
      expect(text(nativeElement, 'header')).toBe('');
      expect(text(nativeElement, 'ul')).toBe('user grace');

      // A failing refetch keeps the rows and shows the exception.
      fail.set(true);
      search.set('linus');
      await settle();
      expect(text(nativeElement, 'header')).toBe('Service indisponible');
      expect(nativeElement.querySelector('header [role="alert"]')).not.toBe(
        null,
      );
      expect(text(nativeElement, 'ul')).toBe('user grace');

      // Recovery clears the exception.
      fail.set(false);
      search.set('barbara');
      await settle();
      expect(text(nativeElement, 'header')).toBe('');
      expect(text(nativeElement, 'ul')).toBe('user barbara');
    } finally {
      destroy();
    }
  });

  it('shows an initial exception at the node and nothing at the data', async () => {
    const root = craftComponent('initialException', function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: async () => {
          await delay(10);
          return craftException({ _tag: 'USERS_DOWN' });
        },
      });
      return div([
        header([
          slotted(
            asyncStateNode(users, {
              loading: () => p('Chargement…'),
              exception: { USERS_DOWN: () => p('Service indisponible') },
            }),
          ),
        ]),
        ul([
          forNode(
            users.settledValue,
            { track: (user: { id: number }) => user.id },
            () => span('row'),
          ),
        ]),
      ]);
    });
    const { nativeElement, settle, destroy } = await mount(root);
    try {
      expect(text(nativeElement, 'header')).toBe('Chargement…');
      await settle();
      expect(text(nativeElement, 'header')).toBe('Service indisponible');
      expect(text(nativeElement, 'ul')).toBe('');
    } finally {
      destroy();
    }
  });

  it('works when the node comes after the data it reports on', async () => {
    const root = craftComponent('nodeAfterData', function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: async () => {
          await delay(10);
          return [{ id: 1 }];
        },
      });
      return div([
        ul([
          forNode(users.settledValue, { track: (user) => user.id }, () =>
            span('row'),
          ),
        ]),
        div([
          slotted(asyncStateNode(users, { loading: () => p('Chargement…') })),
        ]),
      ]);
    });
    const { nativeElement, settle, destroy } = await mount(root);
    try {
      expect(nativeElement.textContent).toBe('Chargement…');
      await settle();
      expect(nativeElement.textContent).toBe('row');
    } finally {
      destroy();
    }
  });

  it('answers idle and loading from one node while a boundary hides the list', async () => {
    const id = signal<string | undefined>(undefined);
    const root = craftComponent('mixedStates', function* () {
      const users = yield* query('users', {
        params: () => id(),
        loader: async ({ params }) => {
          await delay(10);
          return [{ id: params }];
        },
      });
      return div([
        header([
          slotted(
            asyncStateNode(users, {
              idle: () => p('Saisissez un id'),
              loading: () => p('Chargement…'),
              reloading: () => p('Chargement…'),
            }),
          ),
        ]),
        ul([
          forNode(users.settledValue, { track: (user) => user.id }, () =>
            span('row'),
          ),
        ]).pipe(pendingNode()),
      ]);
    });
    const { nativeElement, settle, destroy } = await mount(root);
    try {
      // Idle: the header says so, and the boundary holds nothing back.
      expect(text(nativeElement, 'header')).toBe('Saisissez un id');
      expect(nativeElement.textContent).not.toContain('Chargement…');
      id.set('a');
      await settle(1);
      expect(text(nativeElement, 'header')).toBe('Chargement…');
      // The boundary detaches the list from the document while it loads.
      expect(nativeElement.querySelector('ul')).toBeNull();
      await settle();
      expect(text(nativeElement, 'header')).toBe('');
      expect(text(nativeElement, 'ul')).toBe('row');
      id.set(undefined);
      await settle(1);
      expect(text(nativeElement, 'header')).toBe('Saisissez un id');
    } finally {
      destroy();
    }
  });

  it('shows one indicator for several sources in the same state', async () => {
    const root = craftComponent('sharedIndicator', function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: async () => {
          await delay(10);
          return [{ id: 1 }];
        },
      });
      const orders = yield* query('orders', {
        params: () => true as const,
        loader: async () => {
          await delay(20);
          return [{ id: 2 }];
        },
      });
      return div([
        header([
          slotted(
            asyncStateNode([users, orders], {
              loading: () => p('Chargement…'),
            }),
          ),
        ]),
        forNode(users.settledValue, { track: (user) => user.id }, () =>
          span('u'),
        ),
        forNode(orders.settledValue, { track: (order) => order.id }, () =>
          span('o'),
        ),
      ]);
    });
    const { nativeElement, settle, destroy } = await mount(root);
    try {
      expect(nativeElement.querySelectorAll('header p')).toHaveLength(1);
      await settle(15);
      // users is done, orders still loads: still one indicator.
      expect(nativeElement.querySelectorAll('header p')).toHaveLength(1);
      await settle(20);
      expect(text(nativeElement, 'header')).toBe('');
      expect(nativeElement.textContent).toBe('uo');
    } finally {
      destroy();
    }
  });

  it('answers each source with its own handlers', async () => {
    const root = craftComponent('eachSource', function* () {
      const users = yield* query('users', {
        params: () => true as const,
        loader: async () => {
          await delay(10);
          return [{ id: 1 }];
        },
      });
      const orders = yield* query('orders', {
        params: () => true as const,
        loader: async () => {
          await delay(20);
          return [{ id: 2 }];
        },
      });
      return div([
        header([
          slotted(asyncStateNode(users, { loading: () => p('users…') })),
          slotted(asyncStateNode(orders, { loading: () => p('orders…') })),
        ]),
        forNode(users.settledValue, { track: (user) => user.id }, () =>
          span('u'),
        ),
        forNode(orders.settledValue, { track: (order) => order.id }, () =>
          span('o'),
        ),
      ]);
    });
    const { nativeElement, settle, destroy } = await mount(root);
    try {
      expect(text(nativeElement, 'header')).toBe('users…orders…');
      await settle(15);
      expect(text(nativeElement, 'header')).toBe('orders…');
      await settle(20);
      expect(text(nativeElement, 'header')).toBe('');
    } finally {
      destroy();
    }
  });

  it('tracks a mutation from idle to its result, and to its exception', async () => {
    const fail = signal(false);
    const root = craftComponent('mutationStates', function* () {
      const save = yield* mutation('save', {
        method: (name: string) => name,
        loader: async ({ params }) => {
          await delay(10);
          return fail()
            ? craftException({ _tag: 'SAVE_REFUSED' })
            : [{ id: params, name: params }];
        },
      });
      return div([
        button(
          {
            click: function* () {
              yield* save.mutate('ada');
            },
          },
          'Save',
        ),
        header([
          slotted(
            asyncStateNode(save, {
              idle: () => p('Rien à enregistrer'),
              loading: () => p('Enregistrement…'),
              exception: { SAVE_REFUSED: () => p('Refusé') },
            }),
          ),
        ]),
        ul([
          forNode(save.settledValue, { track: (item) => item.id }, (item) =>
            span(function* () {
              return (yield* item()).name;
            }),
          ),
        ]),
      ]);
    });
    const { nativeElement, settle, destroy } = await mount(root);
    const click = async () => {
      nativeElement.querySelector('button')!.click();
      await settle(1);
    };
    try {
      expect(text(nativeElement, 'header')).toBe('Rien à enregistrer');
      expect(text(nativeElement, 'ul')).toBe('');
      await click();
      expect(text(nativeElement, 'header')).toBe('Enregistrement…');
      await settle();
      expect(text(nativeElement, 'header')).toBe('');
      expect(text(nativeElement, 'ul')).toBe('ada');
      fail.set(true);
      await click();
      await settle();
      expect(text(nativeElement, 'header')).toBe('Refusé');
    } finally {
      destroy();
    }
  });

  it('observes a mutation without owing it anything', async () => {
    const root = craftComponent('observeMutation', function* () {
      const save = yield* mutation('save', {
        method: (name: string) => name,
        loader: async ({ params }) => {
          await delay(10);
          return { name: params };
        },
      });
      return div([
        button(
          {
            click: function* () {
              yield* save.mutate('ada');
            },
          },
          [
            'Save',
            slotted(
              asyncStateNode.observe(save, { loading: () => span(' Saving…') }),
            ),
          ],
        ),
      ]);
    });
    const { nativeElement, settle, destroy } = await mount(root);
    try {
      expect(nativeElement.textContent).toBe('Save');
      nativeElement.querySelector('button')!.click();
      await settle(1);
      expect(nativeElement.textContent).toBe('Save Saving…');
      await settle();
      expect(nativeElement.textContent).toBe('Save');
    } finally {
      destroy();
    }
  });
});

describe('idle next to a pendingNode boundary', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const idleComponent = (
    name: string,
    idleText: string | undefined,
    id: ReturnType<typeof signal<string | undefined>>,
  ) =>
    craftComponent(name, function* () {
      const users = yield* query('users', {
        params: () => id(),
        loader: async ({ params }) => {
          await delay(10);
          return [{ id: params }];
        },
      });
      return div([
        slotted(
          asyncStateNode(users, {
            loading: () => p('Chargement…'),
            reloading: () => p('Chargement…'),
            idle: () => (idleText ? p(idleText) : []),
          }),
        ),
        ul([
          forNode(users.settledValue, { track: (user) => user.id }, () =>
            span('row'),
          ),
        ]).pipe(pendingNode()),
      ]);
    });

  it('renders the idle answer, then the loading one, then the data', async () => {
    const id = signal<string | undefined>(undefined);
    const root = idleComponent('boundaryIdle', 'Rien à charger', id);
    const { nativeElement, settle, destroy } = await mount(root);
    try {
      expect(nativeElement.textContent).toBe('Rien à charger');
      id.set('a');
      await settle(1);
      expect(nativeElement.textContent).toBe('Chargement…');
      await settle();
      expect(nativeElement.textContent).toBe('row');
    } finally {
      destroy();
    }
  });

  it('lets idle show nothing on purpose', async () => {
    const id = signal<string | undefined>(undefined);
    const root = idleComponent('emptyIdle', undefined, id);
    const { nativeElement, destroy } = await mount(root);
    try {
      expect(nativeElement.textContent).toBe('');
    } finally {
      destroy();
    }
  });

  it('does not let a boundary answer idle: nothing answers it', async () => {
    const id = signal<string | undefined>(undefined);
    const root = craftComponent(
      'noIdleAnswer',
      // @ts-expect-error ERROR_async_source_idle_without_a_handler: users
      function* () {
        const users = yield* query('users', {
          params: () => id(),
          loader: async ({ params }) => [{ id: params }],
        });
        return div([
          slotted(asyncStateNode(users, { loading: () => p('Chargement…') })),
          ul([
            forNode(users.settledValue, { track: (user) => user.id }, () =>
              span('row'),
            ),
          ]).pipe(pendingNode()),
        ]);
      },
    );
    await expect(mount(root)).rejects.toBeInstanceOf(
      CraftUnhandledPendingError,
    );
  });
  describe('busy and noFeedback', () => {
    const build = (
      handlers: (...sources: never[]) => Record<string, unknown> = () => ({}),
      name = 'busyLab',
    ) => {
      const search = signal('ada');
      // Handlers are dynamic here: the typed contract lives in the types spec.
      const untyped = craftComponent as unknown as (
        name: string,
        template: () => Generator<unknown, unknown, never>,
      ) => unknown;
      const root = untyped(name, function* () {
        const users = yield* query('users', {
          params: () => search(),
          loader: async ({ params }) => {
            await delay(100);
            return [{ id: params, name: `user ${params}` }];
          },
        });
        return div([
          header([
            (
              asyncStateNode as unknown as (
                s: unknown,
                h: unknown,
              ) => CraftNodeChildren
            )(users, handlers()),
          ]),
          ul([
            forNode(users.settledValue, { track: (user) => user.id }, (user) =>
              span(function* () {
                return (yield* user()).name;
              }),
            ),
          ]),
        ]);
      });
      return { search, root };
    };

    it('renders busy at first load and on reload', async () => {
      const { search, root } = build(() => ({ busy: () => p('Occupé…') }));
      const { nativeElement, settle, destroy } = await mount(root);
      try {
        expect(text(nativeElement, 'header')).toBe('Occupé…');
        await settle();
        expect(text(nativeElement, 'header')).toBe('');
        search.set('grace');
        await settle(1);
        expect(text(nativeElement, 'header')).toBe('Occupé…');
        expect(text(nativeElement, 'ul')).toBe('user ada');
        await settle();
        expect(text(nativeElement, 'header')).toBe('');
      } finally {
        destroy();
      }
    });

    it('prefers an explicit loading over busy', async () => {
      const { search, root } = build(
        () => ({ busy: () => p('Occupé…'), loading: () => p('Squelette') }),
        'busyPriority',
      );
      const { nativeElement, settle, destroy } = await mount(root);
      try {
        expect(text(nativeElement, 'header')).toBe('Squelette');
        await settle();
        search.set('grace');
        await settle(1);
        expect(text(nativeElement, 'header')).toBe('Occupé…');
        await settle();
      } finally {
        destroy();
      }
    });

    it('renders nothing for noFeedback, as busy or as a phase', async () => {
      const { search, root } = build(
        () => ({
          loading: () => p('Chargement…'),
          reloading: noFeedback('Les lignes restent valables.'),
        }),
        'noFeedbackReload',
      );
      const { nativeElement, settle, destroy } = await mount(root);
      try {
        expect(text(nativeElement, 'header')).toBe('Chargement…');
        await settle();
        search.set('grace');
        await settle(1);
        expect(text(nativeElement, 'header')).toBe('');
        expect(text(nativeElement, 'ul')).toBe('user ada');
        await settle();
        expect(text(nativeElement, 'ul')).toBe('user grace');
      } finally {
        destroy();
      }

      const silent = build(
        () => ({ busy: noFeedback('Rien à montrer.') }),
        'noFeedbackBusy',
      );
      const second = await mount(silent.root);
      try {
        expect(text(second.nativeElement, 'header')).toBe('');
        await second.settle();
        expect(text(second.nativeElement, 'ul')).toBe('user ada');
      } finally {
        second.destroy();
      }
    });

    it('shares busy between several sources', async () => {
      const root = craftComponent('busyArray', function* () {
        const a = yield* query('a', {
          params: () => true as const,
          loader: async () => {
            await delay(100);
            return [{ id: 'a' }];
          },
        });
        const b = yield* query('b', {
          params: () => true as const,
          loader: async () => {
            await delay(200);
            return [{ id: 'b' }];
          },
        });
        return div([
          header([
            slotted(asyncStateNode([a, b], { busy: () => p('Occupé…') })),
          ]),
          ul([
            forNode(a.settledValue, { track: (x) => x.id }, (x) =>
              span(function* () {
                return (yield* x()).id;
              }),
            ),
            forNode(b.settledValue, { track: (x) => x.id }, (x) =>
              span(function* () {
                return (yield* x()).id;
              }),
            ),
          ]),
        ]);
      });
      const { nativeElement, settle, destroy } = await mount(root);
      try {
        expect(text(nativeElement, 'header')).toBe('Occupé…');
        await settle(150);
        expect(text(nativeElement, 'header')).toBe('Occupé…');
        await settle(100);
        expect(text(nativeElement, 'header')).toBe('');
      } finally {
        destroy();
      }
    });
  });
});
