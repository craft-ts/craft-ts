import { loadCraftComponent } from '@craft-ts/component';
import {
  assertExhaustiveRouteExceptions,
  craftExceptionHandler,
  craftRoutes,
  type CanRun,
  type ComponentDepsOf,
  type CraftRouteExceptionType,
  type RouteCheckedDI,
} from '@craft-ts/core';

export const { adventChatRoutes } = craftRoutes('adventChat', [
  { path: '', redirectTo: '/chat' },
  {
    path: 'chat',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./chat-page/chat-page')).then(
        (entry) => entry.ChatPage,
      ),
    ),
    // ◆ The send/delete loaders raise these codes when a write is refused;
    // the page shows them next to the form. The route still has to name them
    // because a service carries its loaders' exceptions as provider
    // exceptions (see README, « Lacunes »). Reaching one here is a bug.
    handleExceptions: {
      STORAGE_FULL: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
      NOT_LOGGED_IN: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
    },
  },
  { path: '**', redirectTo: '/chat' },
]);

assertExhaustiveRouteExceptions(adventChatRoutes);

type _CanRunChat = CanRun<
  RouteCheckedDI<
    ComponentDepsOf<(typeof import('./chat-page/chat-page'))['ChatPage']>,
    never,
    never,
    'component: chat'
  >
>;

declare module '@craft-ts/core' {
  interface CraftGlobalExceptionRegistry {
    chat: {
      STORAGE_FULL: CraftRouteExceptionType<
        typeof adventChatRoutes,
        'chat',
        'STORAGE_FULL'
      >;
      NOT_LOGGED_IN: CraftRouteExceptionType<
        typeof adventChatRoutes,
        'chat',
        'NOT_LOGGED_IN'
      >;
    };
  }
}
