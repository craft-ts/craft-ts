import {
  createServerForms,
  serverForm,
  type ServerForms,
} from '@craft-ts/core/server';
import { addAnimal } from './app/animal/add-animal.fn-serveur';
import { functions } from './server-functions';

/** The forms that work without JavaScript. The secret is never written here. */
export function createDemoForms(secret: string | undefined): ServerForms {
  const publicOrigin = process.env['PUBLIC_ORIGIN'];
  return createServerForms({
    server: functions,
    forms: [serverForm(addAnimal, { name: 'text' })],
    secret,
    // The demo signs nobody in.
    sessionId: 'none',
    // Behind a proxy that ends TLS, the request does not carry this origin.
    ...(publicOrigin ? { allowedOrigins: [publicOrigin] } : {}),
  });
}
