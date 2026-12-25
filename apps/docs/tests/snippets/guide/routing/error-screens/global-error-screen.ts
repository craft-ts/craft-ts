// #region global-screen
import { craftComponent, div, heading } from '@craft-ts/component';
import {
  craftComputed,
  CraftGlobalError,
  craftService,
  withProviders,
} from '@craft-ts/core';

const { GlobalErrorView, provideGlobalErrorView } = craftService(
  { name: 'GlobalErrorView', providedIn: 'toProvide' },
  function* () {
    yield* craftComputed('message', function* () {
      // A signal of the active exception, or null.
      const error = yield* CraftGlobalError();
      switch (error()?._tag) {
        case 'USER_DISABLED':
          return 'This account is disabled.';
        default:
          return 'Something went wrong.';
      }
    });
  },
);

export const MyGlobalErrorScreen = craftComponent('MyGlobalErrorScreen', () =>
  div(heading(GlobalErrorView.message)),
).pipe(withProviders(() => [provideGlobalErrorView()]));
// #endregion global-screen
