import {
  createHttpServer,
  createServer,
  type ServerRoute,
} from '@craft-ts/core/server';
import { uploadAvatar } from './app/upload/avatar.fn-serveur';

export const SERVER_FUNCTIONS_PATH = '/__server-functions';

export const functions = createServer({
  functions: [uploadAvatar],
  runtimeOptions: { maxBodyBytes: 65_536, timeoutMs: 10_000 },
});

/** The limit of each function comes from its own `files` declaration. */
export const serverFunctionRoute = {
  method: 'POST',
  path: SERVER_FUNCTIONS_PATH,
  maxBodyBytes: (request: Request) => functions.bodyLimit(request),
  handler: (request: Request) => functions.handle(request),
} satisfies ServerRoute;

/** The endpoint of the development server; production adds the route to its API. */
export const developmentApplication = createHttpServer({
  routes: [serverFunctionRoute],
});
