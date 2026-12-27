import { escapeText } from './escape-text';

/** A rendered text, or markup the security layer already approved. */
export type TextPart = Readonly<{ text: string }> | Readonly<{ html: string }>;

/**
 * Raw text cannot be escaped, so the sequences that would end the element are
 * rewritten in a form its own language reads back: `<\/style` in CSS,
 * `\u003C` in the strings of JavaScript and JSON. `<!--` is one of them in a
 * script, where it changes what the next `</script>` closes.
 */
const RAW_TEXT_GUARDS: ReadonlyMap<string, (content: string) => string> =
  new Map([
    ['style', (content) => content.replace(/<\/(?=style)/gi, '<\\/')],
    ['script', (content) => content.replace(/<(?=\/script|!--)/gi, '\\u003C')],
  ]);

export function serializeTextContent(
  localName: string,
  parts: readonly TextPart[],
): string {
  const guard = RAW_TEXT_GUARDS.get(localName);
  if (guard) {
    // Guarded as a whole: a closing tag can be cut across two texts.
    return guard(
      parts.map((part) => ('html' in part ? part.html : part.text)).join(''),
    );
  }
  const content = parts
    .map((part) =>
      'html' in part
        ? part.html.replace(/<(?=\/(?:textarea|title))/gi, '&lt;')
        : escapeText(part.text),
    )
    .join('');
  // The parser drops a first line break of a textarea.
  return localName === 'textarea' && content.startsWith('\n')
    ? `\n${content}`
    : content;
}
