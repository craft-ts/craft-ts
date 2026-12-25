// @vitest-environment jsdom
import { craftExpose, craftService, provideAsyncTimings } from '@craft-ts/core';
import { renderCraftComponent } from '@craft-ts/component/testing';
import { expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

const { TaskApi } = craftService(
  { name: 'TaskApi', providedIn: 'global' },
  function* () {
    yield* craftExpose('list', () =>
      Promise.resolve([{ id: 1, title: 'Write the docs' }]),
    );
  },
);

// #region tasks
import {
  asyncStateNode,
  craftComponent,
  div,
  forNode,
  li,
  p,
  ul,
} from '@craft-ts/component';
import { query } from '@craft-ts/core';
import { ui } from './tasks.style';

export const Tasks = craftComponent('Tasks', function* () {
  const tasks = yield* query('tasks', {
    params: () => true,
    loader: function* () {
      return yield* TaskApi.list();
    },
  });

  return div({ class: ui.status }, [
    asyncStateNode(tasks, { loading: () => p('Loading…') }),
    ul(
      forNode(
        tasks.settledValue,
        { track: (task) => task.id },
        (task) =>
          li(function* () {
            return (yield* task()).title;
          }),
      ),
    ),
  ]);
});
// #endregion tasks

it('guide/patterns/inject-at-point-of-use.md #tasks', async () => {
  const { element, flush, destroy } = await renderCraftComponent(Tasks, {
    providers: [provideAsyncTimings({ after: 0, minimum: 0 })],
  });
  try {
    await new Promise((resolve) => setTimeout(resolve, 10));
    await flush();
    expect(element.textContent).toBe('Write the docs');
  } finally {
    destroy();
  }
});
