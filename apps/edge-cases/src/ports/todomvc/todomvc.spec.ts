/**
 * TodoMVC — traduction fidèle de la suite officielle
 * https://github.com/tastejs/todomvc/blob/master/cypress/e2e/spec.cy.js
 * (qui reprend les tests Selenium historiques de tests/test.js).
 * Chaque `it` garde le titre d'origine ; l'id TODO-nn renvoie au CATALOG.md.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LocalStoragePersister,
  provideLocalStoragePersister,
  provideStoragePersister,
} from '@craft-ts/core';
import { mountRouter, settleRouter } from '../../support/router';
import { provideTodoStore } from './todo-store';
import { TodoPage } from './todo-app';

const ONE = 'buy some cheese';
const TWO = 'feed the cat';
const THREE = 'book a doctors appointment';

async function openApp() {
  const routes = [
    { path: '', redirectTo: 'all', pathMatch: 'full' },
    { path: ':filter', component: TodoPage as never },
  ];
  const app = await mountRouter(routes, '/#/all', {
    hash: true,
    providers: [
      provideLocalStoragePersister(),
      provideStoragePersister(function* () {
        return yield* LocalStoragePersister();
      }),
      provideTodoStore(),
    ],
  });
  document.body.append(app.rendered.element);
  await app.go(window.location.hash.replace('#', '') || '/all');
  const $ = (selector: string) => app.rendered.element.querySelector<HTMLElement>(selector);
  const $$ = (selector: string) => Array.from(app.rendered.element.querySelectorAll<HTMLElement>(selector));
  const flush = () => app.rendered.flush();
  return {
    ...app,
    $,
    $$,
    flush,
    items: () => $$('.todo-list li'),
    async createTodo(text: string) {
      const field = $('.new-todo') as HTMLInputElement;
      field.value = text;
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await flush();
      return this.items().at(-1)!;
    },
    async createDefaultTodos() {
      await this.createTodo(ONE);
      await this.createTodo(TWO);
      await this.createTodo(THREE);
    },
    async check(box: HTMLElement | null, checked = true) {
      const input = box as HTMLInputElement;
      if (input.checked !== checked) input.click();
      await flush();
    },
    async click(target: HTMLElement) {
      target.click();
      await settleRouter(flush);
    },
    async dblclick(target: HTMLElement) {
      target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await flush();
    },
    storage: () => {
      const raw = Object.entries(localStorage).map(([, value]) => value);
      return raw.join('\n');
    },
  };
}
type App = Awaited<ReturnType<typeof openApp>>;

let app: App;
beforeEach(async () => {
  localStorage.clear();
  document.body.replaceChildren();
  window.history.replaceState(null, '', '/#/all');
  app = await openApp();
});
afterEach(() => {
  app.rendered.destroy();
  vi.restoreAllMocks();
});

const labels = () => app.items().map((li) => li.querySelector('label')!.textContent);

describe('[TODO] TodoMVC — When page is initially opened', () => {
  it('[TODO-01] should focus on the todo input field', async () => {
    await vi.waitFor(() => expect(document.activeElement).toBe(app.$('.new-todo')));
  });
});

describe('[TODO] TodoMVC — No Todos', () => {
  it('[TODO-02] starts with nothing', () => {
    expect(app.items()).toHaveLength(0);
  });
  it('[TODO-03] should hide #main and #footer', () => {
    expect(app.$('.main')).toBeNull();
    expect(app.$('.footer')).toBeNull();
  });
});

describe('[TODO] TodoMVC — New Todo', () => {
  it('[TODO-04] should allow me to add todo items', async () => {
    await app.createTodo(ONE);
    expect(app.items()[0].querySelector('label')!.textContent).toContain(ONE);
    await app.createTodo(TWO);
    expect(app.items()[1].querySelector('label')!.textContent).toContain(TWO);
  });
  it('[TODO-05] should clear text input field when an item is added', async () => {
    await app.createTodo(ONE);
    expect((app.$('.new-todo') as HTMLInputElement).value).toBe('');
  });
  it('[TODO-06] should append new items to the bottom of the list', async () => {
    await app.createDefaultTodos();
    expect(app.$('.todo-count')!.textContent).toContain('3');
    expect(labels()).toEqual([ONE, TWO, THREE]);
  });
  it('[TODO-07] should trim text input', async () => {
    await app.createTodo(`    ${ONE}    `);
    expect(app.items()[0].querySelector('label')!.textContent).toBe(ONE);
  });
  it('[TODO-08] should show #main and #footer when items added', async () => {
    await app.createTodo(ONE);
    expect(app.$('.main')).not.toBeNull();
    expect(app.$('.footer')).not.toBeNull();
  });
});

describe('[TODO] TodoMVC — Mark all as completed', () => {
  beforeEach(() => app.createDefaultTodos());
  it('[TODO-09] should allow me to mark all items as completed', async () => {
    await app.check(app.$('.toggle-all'));
    expect(app.items().every((li) => li.classList.contains('completed'))).toBe(true);
  });
  it('[TODO-10] should allow me to clear the complete state of all items', async () => {
    await app.check(app.$('.toggle-all'));
    await app.check(app.$('.toggle-all'), false);
    expect(app.items().some((li) => li.classList.contains('completed'))).toBe(false);
  });
  it('[TODO-11] complete all checkbox should update state when items are completed / cleared', async () => {
    await app.check(app.$('.toggle-all'));
    expect((app.$('.toggle-all') as HTMLInputElement).checked).toBe(true);
    const first = () => app.items()[0].querySelector<HTMLElement>('.toggle');
    await app.check(first(), false);
    expect((app.$('.toggle-all') as HTMLInputElement).checked).toBe(false);
    await app.check(first(), true);
    expect((app.$('.toggle-all') as HTMLInputElement).checked).toBe(true);
  });
});

describe('[TODO] TodoMVC — Item', () => {
  it('[TODO-12] should allow me to mark items as complete', async () => {
    const first = await app.createTodo(ONE);
    const second = await app.createTodo(TWO);
    await app.check(first.querySelector('.toggle'));
    expect(first.classList.contains('completed')).toBe(true);
    expect(second.classList.contains('completed')).toBe(false);
    await app.check(second.querySelector('.toggle'));
    expect(first.classList.contains('completed')).toBe(true);
    expect(second.classList.contains('completed')).toBe(true);
  });
  it('[TODO-13] should allow me to un-mark items as complete', async () => {
    const first = await app.createTodo(ONE);
    const second = await app.createTodo(TWO);
    await app.check(first.querySelector('.toggle'));
    expect(first.classList.contains('completed')).toBe(true);
    expect(second.classList.contains('completed')).toBe(false);
    await app.check(first.querySelector('.toggle'), false);
    expect(first.classList.contains('completed')).toBe(false);
    expect(second.classList.contains('completed')).toBe(false);
  });
  it('[TODO-14] should allow me to edit an item', async () => {
    await app.createDefaultTodos();
    await app.dblclick(app.items()[1].querySelector('label')!);
    const edit = app.items()[1].querySelector<HTMLInputElement>('.edit')!;
    expect(edit.value).toBe(TWO);
    edit.value = 'buy some sausages';
    edit.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await app.flush();
    expect(labels()).toEqual([ONE, 'buy some sausages', THREE]);
  });
});

describe('[TODO] TodoMVC — Editing', () => {
  beforeEach(() => app.createDefaultTodos());
  const edit = () => app.items()[1].querySelector<HTMLInputElement>('.edit')!;
  const startEditing = () => app.dblclick(app.items()[1].querySelector('label')!);

  it('[TODO-15] should hide other controls when editing', async () => {
    await startEditing();
    // TodoMVC cache `.toggle` et `label` par CSS (`.editing .view {display:none}`) :
    // le contrat DOM est la classe `editing` sur l'item.
    expect(app.items()[1].classList.contains('editing')).toBe(true);
  });
  it('[TODO-16] should save edits on blur', async () => {
    await startEditing();
    edit().value = 'buy some sausages';
    edit().dispatchEvent(new FocusEvent('blur'));
    await app.flush();
    expect(labels()).toEqual([ONE, 'buy some sausages', THREE]);
  });
  it('[TODO-17] should trim entered text', async () => {
    await startEditing();
    edit().value = '    buy some sausages    ';
    edit().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await app.flush();
    expect(labels()).toEqual([ONE, 'buy some sausages', THREE]);
  });
  it('[TODO-18] should remove the item if an empty text string was entered', async () => {
    await startEditing();
    edit().value = '';
    edit().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await app.flush();
    expect(app.items()).toHaveLength(2);
  });
  it('[TODO-19] should cancel edits on escape', async () => {
    await startEditing();
    edit().value = 'foo';
    edit().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await app.flush();
    expect(labels()).toEqual([ONE, TWO, THREE]);
  });
});

describe('[TODO] TodoMVC — Counter', () => {
  it('[TODO-20] should display the current number of todo items', async () => {
    await app.createTodo(ONE);
    expect(app.$('.todo-count')!.textContent).toContain('1');
    await app.createTodo(TWO);
    expect(app.$('.todo-count')!.textContent).toContain('2');
  });
});

describe('[TODO] TodoMVC — Clear completed button', () => {
  beforeEach(() => app.createDefaultTodos());
  it('[TODO-21] should display the correct text', async () => {
    await app.check(app.items()[0].querySelector('.toggle'));
    expect(app.$('.clear-completed')!.textContent).toContain('Clear completed');
  });
  it('[TODO-22] should remove completed items when clicked', async () => {
    await app.check(app.items()[1].querySelector('.toggle'));
    app.$('.clear-completed')!.click();
    await app.flush();
    expect(app.items()).toHaveLength(2);
    expect(labels()).toEqual([ONE, THREE]);
  });
  it('[TODO-23] should be hidden when there are no items that are completed', async () => {
    await app.check(app.items()[1].querySelector('.toggle'));
    expect(app.$('.clear-completed')).not.toBeNull();
    app.$('.clear-completed')!.click();
    await app.flush();
    expect(app.$('.clear-completed')).toBeNull();
  });
});

describe('[TODO] TodoMVC — Persistence', () => {
  it('[TODO-24] should persist its data', async () => {
    const first = await app.createTodo(ONE);
    await app.createTodo(TWO);
    await app.check(first.querySelector('.toggle'));
    await vi.waitFor(() => expect(app.storage()).toContain(ONE));
    expect(app.storage()).toMatch(/"completed":\s*true/);
    // « Recharger » : on détruit l'application et on la remonte sur le même stockage.
    app.rendered.destroy();
    document.body.replaceChildren();
    app = await openApp();
    await vi.waitFor(() => expect(app.items()).toHaveLength(2));
    expect(app.items()[0].classList.contains('completed')).toBe(true);
    expect(app.items()[1].classList.contains('completed')).toBe(false);
  });
});

describe('[TODO] TodoMVC — Routing', () => {
  beforeEach(() => app.createDefaultTodos());
  const filterLink = (name: string) =>
    app.$$('.filters li a').find((a) => a.textContent === name)!;

  it('[TODO-25] should allow me to display active items', async () => {
    await app.check(app.items()[1].querySelector('.toggle'));
    await app.click(filterLink('Active'));
    expect(labels()).toEqual([ONE, THREE]);
  });
  it('[TODO-26] should respect the back button', async () => {
    await app.check(app.items()[1].querySelector('.toggle'));
    await app.click(filterLink('All'));
    expect(app.items()).toHaveLength(3);
    await app.click(filterLink('Active'));
    await app.click(filterLink('Completed'));
    expect(app.items()).toHaveLength(1);
    window.history.back();
    await vi.waitFor(() => expect(app.items()).toHaveLength(2));
    window.history.back();
    await vi.waitFor(() => expect(app.items()).toHaveLength(3));
  });
  it('[TODO-27] should allow me to display completed items', async () => {
    await app.check(app.items()[1].querySelector('.toggle'));
    await app.click(filterLink('Completed'));
    expect(app.items()).toHaveLength(1);
  });
  it('[TODO-28] should allow me to display all items', async () => {
    await app.check(app.items()[1].querySelector('.toggle'));
    await app.click(filterLink('Active'));
    await app.click(filterLink('Completed'));
    await app.click(filterLink('All'));
    expect(app.items()).toHaveLength(3);
  });
  it('[TODO-29] should highlight the currently applied filter', async () => {
    expect(filterLink('All').classList.contains('selected')).toBe(true);
    await app.click(filterLink('Active'));
    expect(filterLink('Active').classList.contains('selected')).toBe(true);
    await app.click(filterLink('Completed'));
    expect(filterLink('Completed').classList.contains('selected')).toBe(true);
  });
});
