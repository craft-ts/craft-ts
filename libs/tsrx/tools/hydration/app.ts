// Une application réduite à une page : la même configuration sert au rendu
// serveur et à l'hydratation, pour le `.tsrx` comme pour son hyperscript.
/// <reference types="vite/client" />
// oxlint-disable @nx/enforce-module-boundaries
import { provideCraftRootComponent } from '@craft-ts/component';
import {
  craftAppConfig,
  provideAsyncTimings,
  provideCraftSsrPolicy,
  provideStorageService,
  SessionStorageService,
  withProviders,
} from '@craft-ts/core';
import { loadingOrders } from '../../../../apps/demo/src/app/examples/component/loading-orders';
import TaskBoard from '../../../../apps/demo/src/app/examples/primitives/state-machine-list/task-board';
import { loadingOrdersTsrx } from '../../../../apps/demo/src/app/examples/tsrx/loading-orders-tsrx.tsrx';
import { taskBoardTsrx } from '../../../../apps/demo/src/app/examples/tsrx/task-board-tsrx.tsrx';

export const pages = {
  'orders-hyperscript': loadingOrders,
  'orders-tsrx': loadingOrdersTsrx,
  'tasks-hyperscript': TaskBoard,
  'tasks-tsrx': taskBoardTsrx,
};

export type PageName = keyof typeof pages;

export const isPageName = (name: string): name is PageName =>
  Object.hasOwn(pages, name);

export const config = (name: PageName) =>
  craftAppConfig().pipe(
    withProviders(() => [
      provideCraftRootComponent(pages[name]),
      provideAsyncTimings({ after: 0, minimum: 0 }),
      // Typé `unknown` dans le cœur : erreur de types connue, laissée visible.
      provideCraftSsrPolicy({ mode: 'block' }),
      provideStorageService(function* () {
        return yield* SessionStorageService();
      }),
    ]),
  );
