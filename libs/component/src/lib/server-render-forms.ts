/**
 * What a server render adds to the forms that work without JavaScript: the
 * signed token, and the texts of a refused post where HTML expects them.
 */
import type { CraftFormRender, CraftFormResult } from '@craft-ts/core';
import {
  ɵCRAFT_FORM_ATTRIBUTE,
  ɵCRAFT_FORM_RESULT_SCRIPT_ID,
  ɵCRAFT_FORM_TOKEN_FIELD,
} from '@craft-ts/core/internal';
import { escapeAttribute } from './render/string-dom';

export async function completeServerForms(
  roots: readonly Element[],
  document: Document,
  render: CraftFormRender | undefined,
): Promise<void> {
  const forms = roots
    .flatMap((root) => [...root.querySelectorAll('form')])
    .filter((form) => form.getAttribute(ɵCRAFT_FORM_ATTRIBUTE) !== null);
  for (const form of forms) {
    const id = form.getAttribute(ɵCRAFT_FORM_ATTRIBUTE) as string;
    if (!render) {
      throw new Error(
        `CRAFT_FORM_CONTEXT_MISSING: the form of "${id}" needs the token of a request. Pass renderCraft({ form: (await serverForms.page(request)).form }). A prerendered page cannot hold such a form.`,
      );
    }
    for (const textarea of form.querySelectorAll('textarea')) {
      writeText(textarea, document);
    }
    for (const select of form.querySelectorAll('select')) markSelected(select);
    const token = document.createElement('input');
    token.setAttribute('type', 'hidden');
    token.setAttribute('name', ɵCRAFT_FORM_TOKEN_FIELD);
    token.setAttribute('value', await render.token(id));
    // Unmarked: hydration leaves it where it is.
    form.insertBefore(token, form.firstChild);
  }
}

/** A textarea shows its content, not a `value` attribute. */
function writeText(textarea: Element, document: Document): void {
  const value = textarea.getAttribute('value');
  if (value === null) return;
  textarea.removeAttribute('value');
  if (value === '') return;
  // The HTML parser drops a line break that starts the content.
  textarea.textContent = value.startsWith('\n') ? `\n${value}` : value;
}

/** A select shows its `selected` option, not a `value` attribute. */
function markSelected(select: Element): void {
  const value = select.getAttribute('value');
  if (value === null) return;
  select.removeAttribute('value');
  for (const option of select.querySelectorAll('option')) {
    if ((option.getAttribute('value') ?? option.textContent) === value) {
      option.setAttribute('selected', '');
    }
  }
}

export function formResultScript(
  result: CraftFormResult | undefined,
  url: string | undefined,
): string {
  if (!result) return '';
  // The address of the page, for the browser: the post was answered elsewhere.
  const page = url ? new URL(url, 'http://craft.invalid') : undefined;
  const path = page
    ? ` data-path="${escapeAttribute(`${page.pathname}${page.search}`)}"`
    : '';
  // No "<" at all: nothing can close the script or open a comment in it.
  const json = JSON.stringify(result).replaceAll('<', '\\u003c');
  return `<script id="${ɵCRAFT_FORM_RESULT_SCRIPT_ID}" type="application/json"${path}>${json}</script>`;
}
