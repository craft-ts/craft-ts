// @vitest-environment jsdom
import { expectRouteToSettle, renderCraftComponent } from '@craft-ts/component';
import {
  LocalStoragePersister,
  provideLocalStoragePersister,
  provideStoragePersister,
} from '@craft-ts/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { demoRoutes } from '../../../app.routes';
import EntityCache from './entity-cache';
import { usersServer } from './fake-server';

const providers = [
  provideLocalStoragePersister(),
  provideStoragePersister(function* () {
    return yield* LocalStoragePersister();
  }),
] as const;

const text = (element: Element, testId: string) =>
  element.querySelector(`[data-testid="${testId}"]`)?.textContent;

const rows = (element: Element) =>
  Array.from(element.querySelectorAll('[data-testid="select-user"]'));

describe('entity cache demo', () => {
  beforeEach(() => {
    localStorage.clear();
    usersServer.reset();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  /** Opens the page and waits for the list (one second). */
  async function openWithList() {
    const page = await renderCraftComponent(EntityCache, { providers });
    await vi.advanceTimersByTimeAsync(1000);
    await page.flush();
    return page;
  }

  it('shows the listed user at once on its detail, then its email', async () => {
    const page = await openWithList();
    try {
      expect(rows(page.element).map((row) => row.textContent)).toEqual([
        'Leanne Graham',
        'Ervin Howell',
        'Clementine Bauch',
      ]);

      (rows(page.element)[1] as HTMLButtonElement).click();
      await page.flush();
      // The detail loader takes two seconds: the name comes from the list.
      expect(text(page.element, 'detail-name')).toBe('Ervin Howell');
      expect(text(page.element, 'detail-email')).toBe('…');

      await vi.advanceTimersByTimeAsync(2000);
      await page.flush();
      expect(text(page.element, 'detail-name')).toBe('Ervin Howell');
      expect(text(page.element, 'detail-email')).toBe('shanna@melissa.tv');
    } finally {
      page.destroy();
    }
  });

  it('renames on the detail and the list follows, without loading it again', async () => {
    const page = await openWithList();
    try {
      (rows(page.element)[1] as HTMLButtonElement).click();
      await vi.advanceTimersByTimeAsync(2000);
      await page.flush();

      page.element
        .querySelector<HTMLButtonElement>('[data-craft-name="RenameUser"]')!
        .click();
      await vi.advanceTimersByTimeAsync(1000);
      await page.flush();

      expect(text(page.element, 'detail-name')).toBe('Ervin Howell!');
      expect(rows(page.element).map((row) => row.textContent)).toEqual([
        'Leanne Graham',
        'Ervin Howell!',
        'Clementine Bauch',
      ]);
    } finally {
      page.destroy();
    }
  });

  it('shows at once on the next visit what the last one learned of a user', async () => {
    const first = await openWithList();
    (rows(first.element)[1] as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(2000);
    await first.flush();
    expect(text(first.element, 'detail-email')).toBe('shanna@melissa.tv');
    first.destroy();

    const next = await openWithList();
    try {
      (rows(next.element)[1] as HTMLButtonElement).click();
      await next.flush();
      // The list only knows names, and the detail loader is two seconds away:
      // the email is the one the storage kept.
      expect(text(next.element, 'detail-name')).toBe('Ervin Howell');
      expect(text(next.element, 'detail-email')).toBe('shanna@melissa.tv');
    } finally {
      next.destroy();
    }
  });

  it('settles: the page opened on its route neither loops nor reloads', async () => {
    await expectRouteToSettle(demoRoutes.toRoutes(), '/entity-cache', {
      providers,
      wait: async (ms) => {
        await vi.advanceTimersByTimeAsync(ms);
      },
    });
  });

  it('starts from nothing when no visit kept anything', async () => {
    const page = await openWithList();
    try {
      (rows(page.element)[1] as HTMLButtonElement).click();
      await page.flush();
      expect(text(page.element, 'detail-email')).toBe('…');
    } finally {
      page.destroy();
    }
  });
});
