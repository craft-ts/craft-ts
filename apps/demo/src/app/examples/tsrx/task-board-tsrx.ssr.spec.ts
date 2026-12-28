// @vitest-environment node
import { renderToString } from '@craft-ts/component';
import { provideStorageService, SessionStorageService } from '@craft-ts/core';
import { expect, it } from 'vitest';
import TaskBoard from '../primitives/state-machine-list/task-board';
import { taskBoardTsrx } from './task-board-tsrx.tsrx';

// Ce que l'application fournirait : l'historique des machines est persisté.
const providers = () => [
  provideStorageService(function* () {
    return yield* SessionStorageService();
  }),
];

it('rend côté serveur le même HTML que la page hyperscript', async () => {
  const expected = await renderToString(TaskBoard, { providers: providers() });
  const actual = await renderToString(taskBoardTsrx, {
    providers: providers(),
  });

  expect(expected).toContain('Type the transitions record');
  console.log(
    `HTML serveur : ${actual.length} / ${expected.length} caractères`,
  );
  // Seuls écarts attendus : les noms des deux composants.
  expect(actual).toContain('taskBoardTsrx');
  expect(
    actual
      .replaceAll('taskBoardTsrx', 'TaskBoardStateMachineList')
      .replaceAll('taskRowTsrx', 'TaskRow'),
  ).toBe(expected);
});
