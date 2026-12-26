import {
  createHttpServer,
  type ServerFormPage,
  type ServerForms,
  type ServerRoute,
} from '@craft-ts/core/server';
import { renderPage, type RenderAssets } from './server';
import { serverFunctionRoute } from './server-functions';

/** The page of the form, rendered again when it refuses an input. */
export const FORM_PAGE_PATH = '/form-without-js';

/** Where the form sends the visitor once the function ran. */
export const FORM_RETURN_PATH = `${FORM_PAGE_PATH}?envoye=1`;

/** The form of a page, the same in development and in production. */
export async function formPageOf(
  forms: ServerForms,
  url: URL,
  cookie: string,
): Promise<ServerFormPage | undefined> {
  // `renderPage` serves the page with a final slash too.
  if (url.pathname.replace(/\/$/, '') !== FORM_PAGE_PATH) return undefined;
  return forms.page(new Request(url, { headers: { cookie } }), {
    returnPath: FORM_RETURN_PATH,
  });
}

export function formRoute(forms: ServerForms, assets?: RenderAssets) {
  return {
    method: 'POST',
    path: forms.path,
    maxBodyBytes: (request) => forms.bodyLimit(request),
    refuseBeforeBody: forms.refuseBeforeBody,
    handler: async (request, context) => {
      const outcome = await forms.handle(request);
      if (outcome.type !== 'invalid') return outcome.response;
      const { html } = await renderPage(
        new URL(outcome.path, request.url),
        assets,
        context.cspNonce,
        outcome.page.form,
      );
      return new Response(html, {
        status: outcome.status,
        headers: outcome.page.headers({
          'content-type': 'text/html; charset=utf-8',
        }),
      });
    },
  } satisfies ServerRoute;
}

/** The POST routes of the development server; production adds them to its API. */
export function developmentApplication(forms: ServerForms) {
  return createHttpServer({
    routes: [serverFunctionRoute, formRoute(forms)],
  });
}
