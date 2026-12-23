import { provideCraftRootComponent } from '@craft-ts/component';
import {
  provideCraftDebugReplayBridge,
  provideCraftDebugSessionCapture,
  provideCraftGuidedResumeChat,
  provideCraftGuidedResume,
  provideSendContextToAi,
} from '@craft-ts/ai';
import {
  craftAppConfig,
  provideCraftRouter,
  provideCorrelationIdTracking,
  provideGlobalPersisterHandlerService,
  provideLocalStoragePersister,
  provideSessionStoragePersister,
  provideStoragePersister,
  provideStorageService,
  LocalStoragePersister,
  SessionStorageService,
  withProviders,
  type AppProvidedDependencyValuesOf,
  type AppProvidedServiceNamesOf,
  type CanRun,
  type ValidateCascadeRoutesFile,
} from '@craft-ts/core';
import { provideCraftDevTools } from '@craft-ts/core/devtools';
import { AppShell } from './app-shell';
import { appRoutes } from './app.routes';
import { agentDemoSwitches } from './agent-demo-switches';
import { AGENT_DEMO_INBOX_PATH } from '../shared/agent-demo';

const localLogServerUrl =
  import.meta.env['VITE_CRAFT_LOG_SERVER_URL'] ?? 'http://127.0.0.1:4319';
const localReplayDashboardOrigin =
  import.meta.env['VITE_CRAFT_REPLAY_DASHBOARD_ORIGIN'] ??
  'http://localhost:4210';
const localSessionCaptureEnabled = isLoopbackUrl(localLogServerUrl);

export const appConfig = craftAppConfig().pipe(
  withProviders(() => [
    ...(import.meta.env.DEV
      ? [
          ...provideCraftDevTools({
            logServerUrl: `${localLogServerUrl}/logs`,
            ...(import.meta.env['VITE_CRAFT_MCP_BRIDGE_URL']
              ? { mcpBridgeUrl: import.meta.env['VITE_CRAFT_MCP_BRIDGE_URL'] }
              : {}),
          }),
          provideCraftDebugSessionCapture({
            webSocketUrl: `${localLogServerUrl.replace(/^http/, 'ws')}/sessions/ws`,
            captureInputValues: localSessionCaptureEnabled,
            captureSensitiveInputValues: localSessionCaptureEnabled,
            captureBrowserStorage: localSessionCaptureEnabled,
            captureReplayArguments: localSessionCaptureEnabled,
            captureReplaySnapshots: {
              appVersion: 'demo-ecommerce',
              debounceMs: 120,
            },
          }),
          // An AI resumes a recorded session through the registry MCP.
          ...provideCraftGuidedResume({ logServerUrl: localLogServerUrl }),
          ...provideCraftGuidedResumeChat({ logServerUrl: localLogServerUrl }),
          ...provideCraftDebugReplayBridge({
            parentOrigins: [
              localReplayDashboardOrigin,
              localReplayDashboardOrigin.replace('localhost', '127.0.0.1'),
            ],
          }),
          ...provideCorrelationIdTracking(),
          // The agent demo's « Signaler à l’IA » launcher: its reports go to
          // the dev server's inbox, the recording stays the one above.
          ...(agentDemoSwitches.overlay
            ? provideSendContextToAi({
                capture: false,
                endpoint: AGENT_DEMO_INBOX_PATH,
                launcherLabel: 'Signaler à l’IA',
                sendButtonLabel: 'Envoyer à l’agent',
              })
            : []),
        ]
      : []),
    provideGlobalPersisterHandlerService(),
    provideLocalStoragePersister(),
    provideSessionStoragePersister(),
    provideStoragePersister(function* () {
      return yield* LocalStoragePersister();
    }),
    provideStorageService(function* () {
      return yield* SessionStorageService();
    }),
    provideCraftRootComponent(AppShell),
    provideCraftRouter(appRoutes.toRoutes()),
  ]),
);

// Une seule preuve pour toutes les pages : chaque service qu'elles utilisent est
// fourni par cette configuration ou par la route elle-même. Elle est ici et non
// dans `app.routes.ts`, qui devrait sinon importer ce fichier en retour.
type _CanRunEcommerceRoutes = CanRun<
  ValidateCascadeRoutesFile<
    | AppProvidedServiceNamesOf<typeof appConfig>
    | 'CraftRouter'
    | 'CraftActivatedRoute',
    AppProvidedDependencyValuesOf<typeof appConfig>,
    typeof appRoutes
  >
>;

function isLoopbackUrl(value: string): boolean {
  try {
    const hostname = new URL(value).hostname.replace(/^\[|\]$/g, '');
    return (
      hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
    );
  } catch {
    return false;
  }
}
