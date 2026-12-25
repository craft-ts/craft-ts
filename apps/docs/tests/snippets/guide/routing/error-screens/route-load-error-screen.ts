// #region load-screen
import { button, craftComponent, div, heading, p } from '@craft-ts/component';
import {
  craftComputed,
  craftMethod,
  CraftRouteLoadError,
  CraftRouteLoadRecovery,
  craftService,
  withProviders,
} from '@craft-ts/core';

const { RouteLoadErrorView, provideRouteLoadErrorView } = craftService(
  { name: 'RouteLoadErrorView', providedIn: 'toProvide' },
  function* () {
    const recovery = yield* CraftRouteLoadRecovery();

    yield* craftComputed('message', function* () {
      const error = yield* CraftRouteLoadError();
      const current = error();
      return current
        ? `Failed to load ${current.payload.phase} for route "${current.payload.routePath}" after ${current.payload.attempt} attempts.`
        : 'The requested route chunk could not be loaded.';
    });
    yield* craftMethod('retry', function* () {
      void recovery.retry();
    });
    yield* craftMethod('reload', function* () {
      recovery.reload();
    });
  },
);

export const MyRouteLoadErrorScreen = craftComponent(
  'MyRouteLoadErrorScreen',
  () =>
    div([
      heading('Route could not be loaded'),
      p(RouteLoadErrorView.message),
      button(
        'retry',
        { type: 'button', click: RouteLoadErrorView.retry },
        'Retry route load',
      ),
      button(
        'reload',
        { type: 'button', click: RouteLoadErrorView.reload },
        'Reload app',
      ),
    ]),
).pipe(withProviders(() => [provideRouteLoadErrorView()]));
// #endregion load-screen
