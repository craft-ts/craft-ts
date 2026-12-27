import {
  maskElementForAi,
  type SendContextMaskOptions,
} from './send-context-mask';

const STYLE_WHITELIST = [
  'display',
  'position',
  'z-index',
  'inset',
  'top',
  'right',
  'bottom',
  'left',
  'width',
  'height',
  'min-width',
  'min-height',
  'max-width',
  'max-height',
  'box-sizing',
  'margin',
  'padding',
  'border',
  'border-radius',
  'box-shadow',
  'overflow',
  'overflow-x',
  'overflow-y',
  'pointer-events',
  'transform',
  'transform-origin',
  'isolation',
  'visibility',
  'opacity',
  'color',
  'background-color',
  'font-family',
  'font-size',
  'font-weight',
  'line-height',
  'text-align',
  'white-space',
] as const;

/**
 * Captures a DOM subtree as a compact tree, including text, attributes and
 * computed CSS values useful for reproducing a visual/layout issue.
 */
export function captureAiDomStyles(
  root: Element,
  options: SendContextMaskOptions = {},
): unknown {
  return serializeDom(root, maskElementForAi(root, options), STYLE_WHITELIST);
}

function serializeDom(
  element: Element,
  /** The same element in the masked copy: all text and attributes come from it. */
  masked: Element,
  whitelist: readonly string[],
): Readonly<{
  tag: string;
  id?: string;
  attributes?: Readonly<Record<string, string>>;
  text?: string;
  rect: Readonly<{ x: number; y: number; width: number; height: number }>;
  styles: Readonly<Record<string, string>>;
  hidden?: boolean;
  children: readonly unknown[];
}> {
  const computed = getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  const craftName = masked.getAttribute('data-craft-name');
  const attributes = Object.fromEntries(
    Array.from(masked.attributes, ({ name, value }) => [name, value]),
  );
  const text = directText(masked);
  return {
    tag: element.tagName.toLowerCase(),
    ...(craftName === null ? {} : { id: craftName }),
    ...(Object.keys(attributes).length === 0 ? {} : { attributes }),
    ...(text === undefined ? {} : { text }),
    rect: {
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
    },
    styles: pickStyles(computed, whitelist),
    ...(computed.display === 'none' ? { hidden: true } : {}),
    children: Array.from(element.children).flatMap((child, index) => {
      const copy = masked.children[index];
      return copy && !child.hasAttribute('data-craft-ai-overlay')
        ? [serializeDom(child, copy, whitelist)]
        : [];
    }),
  };
}

function directText(element: Element): string | undefined {
  const text = Array.from(element.childNodes)
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join('');
  return text.trim().length === 0 ? undefined : text;
}

function pickStyles(
  computed: CSSStyleDeclaration,
  whitelist: readonly string[],
): Record<string, string> {
  const styles: Record<string, string> = {};
  for (const name of whitelist) {
    styles[name] = computed.getPropertyValue(name);
  }
  return styles;
}
