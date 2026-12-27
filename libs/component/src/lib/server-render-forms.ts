/**
 * What a server render adds after the mount: field values where HTML expects
 * them, and the signed token of the forms that work without JavaScript.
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
  completeFieldValues(roots);
  const forms = roots
    .flatMap((root) => [...root.querySelectorAll('form')])
    .filter((form) => form.getAttribute(ɵCRAFT_FORM_ATTRIBUTE) !== null);
  for (const form of forms) {
    const id = form.getAttribute(ɵCRAFT_FORM_ATTRIBUTE) as string;
    if (!render) {
      throw new Error(
        `CRAFT_FORM_CONTEXT_MISSING: the form of "${id}" needs the token of a request. Give the render the form of serverForms.page(request). A prerendered page cannot hold such a form.`,
      );
    }
    const token = document.createElement('input');
    token.setAttribute('type', 'hidden');
    token.setAttribute('name', ɵCRAFT_FORM_TOKEN_FIELD);
    token.setAttribute('value', await render.token(id));
    // Unmarked: hydration leaves it where it is.
    form.insertBefore(token, form.firstChild);
  }
}

/**
 * HTML has no `value` attribute on a `<textarea>` or a `<select>`: written as
 * one, the field stays empty or shows its first option until the script runs.
 */
function completeFieldValues(roots: readonly Element[]): void {
  for (const root of roots) {
    for (const textarea of root.querySelectorAll('textarea')) {
      writeText(textarea);
    }
    for (const select of root.querySelectorAll('select')) markSelected(select);
  }
}

/** A textarea shows its content, not a `value` attribute. */
function writeText(textarea: Element): void {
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
    // Without a `value`, an option is worth its text, spaces collapsed.
    const own =
      option.getAttribute('value') ??
      (option.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (own === value) {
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
