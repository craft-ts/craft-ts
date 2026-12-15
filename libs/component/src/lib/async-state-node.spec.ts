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
  p,
  pendingNode,
  span,
  ul,
} from '../index';
import { renderCraftComponent } from './testing';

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
          asyncStateNode(users, {
            loading: () => p('Chargement…'),
            reloading: () => p('Actualisation…'),
            exception: { USERS_DOWN: () => p('Service indisponible') },
          }),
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
        params: () => true,
        loader: async () => {
          await delay(10);
          return craftException({ _tag: 'USERS_DOWN' });
        },
      });
      return div([
        header([
          asyncStateNode(users, {
            loading: () => p('Chargement…'),
            exception: { USERS_DOWN: () => p('Service indisponible') },
          }),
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
        params: () => true,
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
        div([asyncStateNode(users, { loading: () => p('Chargement…') })]),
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
          asyncStateNode(users, {
            idle: () => p('Saisissez un id'),
            loading: () => p('Chargement…'),
          }),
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
        params: () => true,
        loader: async () => {
          await delay(10);
          return [{ id: 1 }];
        },
      });
      const orders = yield* query('orders', {
        params: () => true,
        loader: async () => {
          await delay(20);
          return [{ id: 2 }];
        },
      });
      return div([
        header([
          asyncStateNode([users, orders], { loading: () => p('Chargement…') }),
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
        params: () => true,
        loader: async () => {
          await delay(10);
          return [{ id: 1 }];
        },
      });
      const orders = yield* query('orders', {
        params: () => true,
        loader: async () => {
          await delay(20);
          return [{ id: 2 }];
        },
      });
      return div([
        header([
          asyncStateNode(users, { loading: () => p('users…') }),
          asyncStateNode(orders, { loading: () => p('orders…') }),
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
          asyncStateNode(save, {
            idle: () => p('Rien à enregistrer'),
            loading: () => p('Enregistrement…'),
            exception: { SAVE_REFUSED: () => p('Refusé') },
          }),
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
            asyncStateNode.observe(save, { loading: () => span(' Saving…') }),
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
        asyncStateNode(users, {
          loading: () => p('Chargement…'),
          idle: () => (idleText ? p(idleText) : []),
        }),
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
          asyncStateNode(users, { loading: () => p('Chargement…') }),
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
});
