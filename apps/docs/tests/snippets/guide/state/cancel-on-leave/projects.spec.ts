// @vitest-environment jsdom
import { CraftTestBed } from '@craft-ts/core/testing';
import { craftUse } from '@craft-ts/core';
// The snippet drives the page from outside, as an address would.
// oxlint-disable-next-line craft-ts/no-direct-craft-reactivity
import { craftSignal } from '@craft-ts/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// #region cancel-on-leave
import {
  craftGen,
  insertCancelOnLeave,
  insertPaginationPlaceholderData,
  insertQueryPipe,
  query,
} from '@craft-ts/core';

type ProjectPage = { readonly rows: readonly string[] };
const emptyProjectPage: ProjectPage = { rows: [] };

export const projects = craftGen(function* (
  page: () => number,
  loadProjects: (
    page: number,
    abortSignal: AbortSignal,
  ) => Promise<ProjectPage>,
) {
  return yield* query(
    'projects',
    {
      params: () => ({ page: page() }),
      identifier: ({ page }) => String(page),
      loader: ({ params, abortSignal }) =>
        loadProjects(params.page, abortSignal),
    },
    insertQueryPipe(
      // Leaving a page whose answer is pending drops its request; coming back
      // to it asks again.
      insertCancelOnLeave(),
      insertPaginationPlaceholderData({ initialValue: emptyProjectPage }),
    ),
  );
});
// #endregion cancel-on-leave

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('guide/state/pagination-placeholder.md #cancel-on-leave', () => {
  it('drops the request of the page it leaves and asks again when it comes back', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const page = craftSignal(1);
      const asked: Array<{ page: number; aborted: () => boolean }> = [];
      const list = craftUse(
        projects(
          page,
          (requested, abortSignal) =>
            new Promise<ProjectPage>((resolve) => {
              asked.push({
                page: requested,
                aborted: () => abortSignal.aborted,
              });
              setTimeout(
                () => resolve({ rows: [`project of page ${requested}`] }),
                100,
              );
            }),
        ),
      );

      page.set(2);
      expect(asked.map((entry) => [entry.page, entry.aborted()])).toEqual([
        [1, true],
        [2, false],
      ]);

      await vi.advanceTimersByTimeAsync(100);
      expect(craftUse(list.currentPageData()).rows).toEqual([
        'project of page 2',
      ]);

      page.set(1);
      await vi.advanceTimersByTimeAsync(100);
      expect(asked.map((entry) => entry.page)).toEqual([1, 2, 1]);
      expect(craftUse(list.currentPageData()).rows).toEqual([
        'project of page 1',
      ]);
    });
  });
});
