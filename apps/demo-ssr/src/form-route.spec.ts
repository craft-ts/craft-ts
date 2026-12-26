// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  developmentApplication,
  FORM_RETURN_PATH,
  formPageOf,
} from './form-route';
import { createDemoForms } from './server-forms';
import { renderPage } from './server';

const ORIGIN = 'http://localhost:4200';
const forms = createDemoForms('a-test-secret-that-is-long-enough-to-be-used');

describe('the demo form page', () => {
  it.each(['/form-without-js', '/form-without-js/'])(
    'has its form at %s',
    async (path) => {
      const url = new URL(path, ORIGIN);
      const page = await formPageOf(forms, url, '');

      const { status, html } = await renderPage(
        url,
        undefined,
        undefined,
        page?.form,
      );

      expect(status).toBe(200);
      expect(html).toContain('name="craft-token"');
    },
  );

  it('gives no form to another page', async () => {
    expect(
      await formPageOf(forms, new URL('/static', ORIGIN), ''),
    ).toBeUndefined();
  });

  it.each(['/form-without-js', FORM_RETURN_PATH])(
    'renders a refused post of %s without saying it succeeded',
    async (path) => {
      const url = new URL(path, ORIGIN);
      const page = await formPageOf(forms, url, '');
      const token = await page?.form.token('demo.add-animal');
      const cookie = page?.headers().get('set-cookie')?.split(';')[0] ?? '';
      const body = new FormData();
      body.append('craft-token', token ?? '');
      body.append('name', 'M');

      const response = await developmentApplication(forms).handle(
        new Request(`${ORIGIN}${forms.path}?craft-function=demo.add-animal`, {
          method: 'POST',
          headers: { cookie, origin: ORIGIN },
          body,
        }),
      );

      const html = await response.text();
      expect(response.status).toBe(422);
      // The address the browser puts back: the page, never the return path.
      expect(html).toContain(`data-path="${path}"`);
      expect(html).not.toContain('Votre animal est ajouté.');
    },
  );
});
