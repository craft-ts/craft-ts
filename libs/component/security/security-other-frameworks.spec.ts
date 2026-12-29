// @vitest-environment jsdom
/**
 * Attacks the public test suites of other frameworks cover, replayed here.
 * Each title names its source.
 */
import { provideCraftSecurityPolicy } from '@craft-ts/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftComponent } from '../src/lib/component';
import { provideCraftRootComponent } from '../src/lib/bridge';
import { div, h } from '../src/lib/hyperscript';
import { ɵsafeResourceUrlWithin } from '../src/lib/security';
import { renderCraft } from '../src/lib/server-render';
import { renderCraftComponent } from '../src/lib/testing';

type Child = Parameters<typeof div>[0];

let count = 0;
const providers = [provideCraftSecurityPolicy({})];
/** A response is untyped at run time: the cast is what a wrong type hides. */
const fromServer = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as string;
const element = h as unknown as (
  tag: string,
  props: object,
  children?: unknown,
) => Child;

async function inBrowser(template: () => Child): Promise<string> {
  const component = craftComponent(`Attack${++count}`, () =>
    div([template() as never]),
  );
  const { nativeElement, destroy } = await renderCraftComponent(component, {
    providers,
  });
  const html = nativeElement.innerHTML;
  destroy();
  return html;
}

async function onServer(template: () => Child): Promise<string> {
  const component = craftComponent(`Attack${++count}`, () =>
    div([template() as never]),
  );
  const { html } = await renderCraft({
    config: {
      providers: [provideCraftRootComponent(component), ...providers] as const,
    },
  });
  // The transfer script is the framework's own: only the page is judged.
  return html.slice(0, html.indexOf('<script id="__CRAFT_TRANSFER__"'));
}

const renders = [
  ['in the browser', inBrowser],
  ['on the server', onServer],
] as const;

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe.each(renders)('data is never a node, %s', (_place, render) => {
  const script = { kind: 'element', tag: 'script', props: {}, children: 'x()' };

  it.each([
    ['an element', script],
    [
      'an element in a heading',
      { kind: 'heading', props: {}, children: [script] },
    ],
    [
      'an element in a section',
      { kind: 'heading-section', children: [script] },
    ],
    [
      'an element under a directive',
      { kind: 'directive', node: script, directives: [] },
    ],
    ['an element under a boundary', { kind: 'pending', source: script }],
    ['a node that claims the mark', { ...script, 'craft-ts.node': true }],
  ])('%s — react ReactElement « $$typeof »', async (_name, payload) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const html = await render(() => fromServer(payload));

    expect(html).not.toContain('<script');
    expect(html).not.toContain('x()');
  });

  it('inside a list — react ReactElement « $$typeof »', async () => {
    const html = await render(() => fromServer([script, [script]]));

    expect(html).not.toContain('<script');
  });
});

describe.each(renders)(
  'what a template may not write, %s',
  (_place, render) => {
    it.each([
      ['animate', { attributeName: 'href', to: 'javascript:alert(1)' }],
      ['set', { to: 'javascript:alert(1)', attributeName: 'xlink:href' }],
      ['animate', { values: 'javascript:alert(1)', attributeName: ' HREF ' }],
      ['set', { attributeName: 'onclick', to: 'alert(1)' }],
    ])(
      'an SVG <%s> that writes %o — angular dom_security_schema « animation attributeName »',
      async (tag, props) => {
        await expect(
          render(() =>
            element('svg', {}, [element('a', {}, [element(tag, props)])]),
          ),
        ).rejects.toThrow('CRAFT_DOM_ANIMATED_URL_BLOCKED');
      },
    );

    it('keeps an SVG animation of a drawing', async () => {
      const html = await render(() =>
        element('svg', {}, [
          element('animate', { attributeName: 'opacity', to: '0' }),
        ]),
      );

      expect(html).toContain('attributeName="opacity"');
    });

    it('a <base> — angular dom_security_schema « base|href »', async () => {
      await expect(
        render(() => element('BASE', { href: 'https://evil.test/' })),
      ).rejects.toThrow('CRAFT_DOM_BASE_BLOCKED');
    });

    it('a <meta http-equiv="refresh"> — vue-meta and next.js head', async () => {
      await expect(
        render(() =>
          element('meta', { 'http-equiv': 'refresh', content: '0;url=/x' }),
        ),
      ).rejects.toThrow('CRAFT_DOM_HTTP_EQUIV_BLOCKED');
    });

    it('keeps the <meta> of microdata', async () => {
      const html = await render(() =>
        element('meta', { itemprop: 'price', content: '12' }),
      );

      expect(html).toContain('itemprop="price"');
    });
  },
);

describe('a scheme hidden by what URL parsers strip — react ReactDOMServerIntegrationUntrustedURL', () => {
  it.each([
    '\u0001https:evil.test/a.js',
    '\u001f https:evil.test/a.js',
    'ht\ntps:evil.test/a.js',
    'h\tttps:evil.test/a.js',
    'https\r:evil.test/a.js',
    '\u0001https://evil.test/a.js',
  ])('%j does not pass for a relative resource', (url) => {
    expect(() => ɵsafeResourceUrlWithin(url, [])).toThrow('CRAFT_DOM_');
  });

  it.each(['/a.js', 'a.js', './a.js?x=https:b', '#https:x', 'images/a:b.png'])(
    'keeps %j',
    (url) => {
      expect(ɵsafeResourceUrlWithin(url, [])).toBe(url);
    },
  );
});
