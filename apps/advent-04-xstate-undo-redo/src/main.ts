import {
  craftComponent,
  CraftRouterOutlet,
  provideCraftRootComponent,
  startCraft,
} from '@craft-ts/component';
import {
  craftAppConfig,
  provideCraftRouter,
  withHashLocation,
} from '@craft-ts/core';
import { undoRedoRoutes } from './app/app.routes';
import 'virtual:craft-style.css';

const UndoRedoApp = craftComponent('UndoRedoApp', () => CraftRouterOutlet());

startCraft({
  config: craftAppConfig({
    providers: [
      provideCraftRootComponent(UndoRedoApp),
      provideCraftRouter(undoRedoRoutes.toRoutes(), withHashLocation()),
    ],
  }),
  mode: import.meta.env.DEV ? 'development' : 'production',
});
