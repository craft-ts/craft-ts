/**
 * The HTML elements whose content the parser reads as text: a comment written
 * inside is not a comment, and raw text is not even unescaped. The server
 * writes their text without markers, and the browser renders their children
 * again when it hydrates.
 */
const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';
const TEXT_ONLY_ELEMENTS: ReadonlySet<string> = new Set([
  'script',
  'style',
  'textarea',
  'title',
]);

/** In SVG the same names are ordinary elements, parsed like the others. */
export function holdsTextOnly(namespace: string, localName: string): boolean {
  return namespace === HTML_NAMESPACE && TEXT_ONLY_ELEMENTS.has(localName);
}
