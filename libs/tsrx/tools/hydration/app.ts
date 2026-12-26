// Une application réduite à une page : la même configuration sert au rendu
// serveur et à l'hydratation, pour le `.tsrx` comme pour son hyperscript.
/// <reference types="vite/client" />
// oxlint-disable @nx/enforce-module-boundaries
import {
  provideCraftRootComponent,
  type CraftComponent,
} from '@craft-ts/component';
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

export const pages: Readonly<Record<string, CraftComponent<object>>> = {
  'orders-hyperscript': loadingOrders as CraftComponent<object>,
  'orders-tsrx': loadingOrdersTsrx as CraftComponent<object>,
  'tasks-hyperscript': TaskBoard as CraftComponent<object>,
  'tasks-tsrx': taskBoardTsrx as CraftComponent<object>,
};

export const config = (name: string) =>
  craftAppConfig().pipe(
    withProviders(() => [
      provideCraftRootComponent(pages[name]),
      provideAsyncTimings({ after: 0, minimum: 0 }),
      provideCraftSsrPolicy({ mode: 'block' }),
      provideStorageService(function* () {
        return yield* SessionStorageService();
      }),
    ]),
  );
