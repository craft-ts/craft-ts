import { loadCraftComponent } from '@craft-ts/component';
import {
  assertExhaustiveRouteExceptions,
  craftRoutes,
  type CanRun,
  type ComponentDepsOf,
  type RouteCheckedDI,
} from '@craft-ts/core';

export const { undoRedoRoutes } = craftRoutes('undoRedo', [
  { path: '', redirectTo: '/editor' },
  {
    path: 'editor',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./undo-redo-page/undo-redo-page')).then(
        (entry) => entry.UndoRedoPage,
      ),
    ),
  },
  { path: '**', redirectTo: '/editor' },
]);

assertExhaustiveRouteExceptions(undoRedoRoutes);

type _CanRunEditor = CanRun<
  RouteCheckedDI<
    ComponentDepsOf<
      (typeof import('./undo-redo-page/undo-redo-page'))['UndoRedoPage']
    >,
    never,
    never,
    'component: editor'
  >
>;
