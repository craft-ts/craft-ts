// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { CraftDomSecurityError } from '../security';
import { createHydrationCursor } from './hydration';
import { setNodeHydrationKey } from './hydration-metadata';
import { createStringDomAdapter } from './string-dom';

const SVG = 'http://www.w3.org/2000/svg';

function setup() {
  const dom = createStringDomAdapter();
  const { adapter } = dom;
  const host = dom.createHost('craft-root');
  return { dom, adapter, host };
}

/** Parses server markup with a real HTML parser (jsdom). */
function parse(html: string): HTMLElement {
  const container = document.createElement('div');
  container.innerHTML = html;
  return container;
}

describe('string DOM serialization', () => {
  it('escapes text so it can never open markup', () => {
    const { dom, adapter, host } = setup();
    adapter.appendChild(
      host,
      adapter.createText('<script>alert("x")</script> & </p>'),
    );

    const html = dom.serialize(host);

    expect(html).toBe(
      '<craft-root>&lt;script&gt;alert("x")&lt;/script&gt; &amp; &lt;/p&gt;</craft-root>',
    );
    const parsed = parse(html);
    expect(parsed.querySelector('script')).toBeNull();
    expect(parsed.textContent).toBe('<script>alert("x")</script> & </p>');
  });

  it('escapes attribute values against both quote styles', () => {
    const { dom, adapter, host } = setup();
    const element = adapter.createElement('div');
    adapter.setAttribute(element, 'title', `a"b'c<d>&e`);
    adapter.setAttribute(element, 'data-x', '" onclick="alert(1)');
    adapter.appendChild(host, element);

    const html = dom.serialize(element);

    expect(html).toBe(
      '<div data-x="&quot; onclick=&quot;alert(1)" title="a&quot;b&#39;c&lt;d&gt;&amp;e"></div>',
    );
    const parsed = parse(html).firstElementChild!;
    expect(parsed.getAttribute('title')).toBe(`a"b'c<d>&e`);
    expect(parsed.getAttribute('data-x')).toBe('" onclick="alert(1)');
    expect(parsed.hasAttribute('onclick')).toBe(false);
  });

  it('serializes attributes in a stable order', () => {
    const { dom, adapter } = setup();
    const element = adapter.createElement('span');
    adapter.setAttribute(element, 'title', 't');
    adapter.setAttribute(element, 'class', 'c');
    adapter.setAttribute(element, 'aria-label', 'a');

    expect(dom.serialize(element)).toBe(
      '<span aria-label="a" class="c" title="t"></span>',
    );
  });

  it('renders boolean properties as bare attributes and drops false ones', () => {
    const { dom, adapter } = setup();
    const input = adapter.createElement('input');
    adapter.setProperty(input, 'disabled', true);
    adapter.setProperty(input, 'checked', false);
    adapter.setProperty(input, 'required', true);
    adapter.setProperty(input, 'value', 'v');

    expect(dom.serialize(input)).toBe('<input disabled required value="v">');

    adapter.setProperty(input, 'disabled', false);
    adapter.setProperty(input, 'required', null);
    adapter.setProperty(input, 'value', undefined);

    expect(dom.serialize(input)).toBe('<input>');
  });

  it('maps htmlFor to for and stringifies other property values', () => {
    const { dom, adapter } = setup();
    const label = adapter.createElement('label');
    adapter.setProperty(label, 'htmlFor', 'field');
    adapter.setProperty(label, 'tabIndex', 0);

    expect(dom.serialize(label)).toBe(
      '<label for="field" tabIndex="0"></label>',
    );
  });

  it('refuses prototype-polluting property names', () => {
    const { adapter } = setup();
    const element = adapter.createElement('div');
    for (const name of ['__proto__', 'constructor']) {
      expect(() => adapter.setProperty(element, name, {})).toThrow(
        CraftDomSecurityError,
      );
    }
  });

  it('emits innerHTML as already approved markup, not as an attribute', () => {
    const { dom, adapter } = setup();
    const element = adapter.createElement('div');
    adapter.appendChild(element, adapter.createText('replaced'));
    adapter.setProperty(element, 'innerHTML', '<b>bold</b>');

    expect(dom.serialize(element)).toBe('<div><b>bold</b></div>');

    adapter.setProperty(element, 'innerHTML', null);
    expect(dom.serialize(element)).toBe('<div></div>');
  });

  it('closes no void element and every other one, even when empty', () => {
    const { dom, adapter } = setup();
    const parent = adapter.createElement('div');
    for (const tag of ['br', 'hr', 'img', 'input', 'wbr', 'p', 'span', 'td']) {
      adapter.appendChild(parent, adapter.createElement(tag));
    }

    expect(dom.serialize(parent)).toBe(
      '<div><br><hr><img><input><wbr><p></p><span></span><td></td></div>',
    );
  });

  it('lowercases HTML tags and keeps the case of foreign ones', () => {
    const { dom, adapter } = setup();
    const div = adapter.createElement('DIV');
    const svg = adapter.createElementNS(SVG, 'svg');
    const gradient = adapter.createElementNS(SVG, 'linearGradient');
    adapter.setAttribute(svg, 'viewBox', '0 0 1 1');
    adapter.appendChild(svg, gradient);
    adapter.appendChild(div, svg);

    expect(adapter.tagOf(div)).toBe('div');
    expect(dom.serialize(div)).toBe(
      '<div><svg viewBox="0 0 1 1"><linearGradient></linearGradient></svg></div>',
    );
  });

  it('refuses tag and attribute names that would break out of their markup', () => {
    const { adapter } = setup();
    for (const tag of ['img src=x', 'a"', 'x>', '']) {
      expect(() => adapter.createElement(tag)).toThrow(CraftDomSecurityError);
    }
    const element = adapter.createElement('div');
    for (const name of ['x onload', 'a"', 'a>', 'a=b', '']) {
      expect(() => adapter.setAttribute(element, name, '1')).toThrow(
        CraftDomSecurityError,
      );
    }
  });

  it('serializes fragments without a wrapper and moves their children', () => {
    const { dom, adapter, host } = setup();
    const fragment = adapter.createFragment();
    adapter.appendChild(fragment, adapter.createText('a'));
    adapter.appendChild(fragment, adapter.createElement('br'));
    const anchor = adapter.createComment('anchor');
    adapter.appendChild(host, anchor);
    adapter.insertBefore(host, fragment, anchor);

    expect(dom.serialize(fragment)).toBe('');
    expect(dom.serialize(host)).toBe(
      '<craft-root>a<br><!--anchor--></craft-root>',
    );
  });

  describe('comments', () => {
    // Every data that could end the comment early, followed by markup that
    // would be live once the comment closed.
    const payload = '<img src=x onerror=alert(1)>';
    const vectors = [
      `-->${payload}`,
      `--->${payload}`,
      `---->${payload}`,
      `--!>${payload}`,
      `>${payload}`,
      `->${payload}`,
      `a-->${payload}`,
      `a--->${payload}`,
      `<!-- nested -->${payload}`,
    ];

    for (const data of vectors) {
      it(`keeps ${JSON.stringify(data)} inside a single comment`, () => {
        const { dom, adapter, host } = setup();
        adapter.appendChild(host, adapter.createComment(data));

        const html = dom.serialize(host);
        const parsed = parse(html).firstElementChild!;

        expect(parsed.childNodes).toHaveLength(1);
        expect(parsed.firstChild?.nodeType).toBe(Node.COMMENT_NODE);
        expect(parsed.querySelector('img')).toBeNull();
      });
    }

    it('leaves harmless comment data unchanged', () => {
      const { dom, adapter } = setup();
      expect(dom.serialize(adapter.createComment('craft-if|hk:App/0/1'))).toBe(
        '<!--craft-if|hk:App/0/1-->',
      );
      expect(dom.serialize(adapter.createComment('a - b -> c'))).toBe(
        '<!--a - b -> c-->',
      );
    });
  });

  describe('hydration anchors', () => {
    it('wraps a keyed text node in start/end anchors', () => {
      const { dom, adapter, host } = setup();
      const text = adapter.createText('a < b');
      setNodeHydrationKey(text, 'App/0/1');
      adapter.appendChild(host, text);
      adapter.appendChild(host, adapter.createText('plain'));

      expect(dom.serialize(host)).toBe(
        '<craft-root><!--craft-text:start|hk:App/0/1-->a &lt; b<!--craft-text:end|hk:App/0/1-->plain</craft-root>',
      );
    });

    it('keeps an empty keyed text addressable', () => {
      const { dom, adapter, host } = setup();
      const text = adapter.createText('');
      setNodeHydrationKey(text, 'App/0/2');
      adapter.appendChild(host, text);

      expect(dom.serialize(host)).toBe(
        '<craft-root><!--craft-text:start|hk:App/0/2--><!--craft-text:end|hk:App/0/2--></craft-root>',
      );
    });

    it('cannot be closed early by a crafted key', () => {
      const { dom, adapter, host } = setup();
      const text = adapter.createText('value');
      setNodeHydrationKey(text, 'k--><img src=x onerror=alert(1)>');
      adapter.appendChild(host, text);

      const parsed = parse(dom.serialize(host)).firstElementChild!;

      expect(parsed.querySelector('img')).toBeNull();
      expect(parsed.textContent).toBe('value');
    });

    it('round-trips through the browser parser into the hydration cursor', () => {
      const { dom, adapter, host } = setup();
      adapter.setAttribute(host, 'data-craft-hk', 'App/0');
      const paragraph = adapter.createElement('p');
      adapter.setAttribute(paragraph, 'data-craft-hk', 'App/0/0');
      const first = adapter.createText('first & <last>');
      const empty = adapter.createText('');
      setNodeHydrationKey(first, 'App/0/0/0');
      setNodeHydrationKey(empty, 'App/0/0/1');
      adapter.appendChild(paragraph, first);
      adapter.appendChild(paragraph, empty);
      adapter.appendChild(host, paragraph);

      document.body.innerHTML = dom.serialize(host);
      const browserHost = document.body.firstElementChild!;
      const cursor = createHydrationCursor(browserHost);

      expect(cursor.claimElement('App/0/0', 'p').tagName).toBe('P');
      expect(cursor.claimText('App/0/0/0', 'first & <last>').nodeValue).toBe(
        'first & <last>',
      );
      expect(cursor.claimText('App/0/0/1', '').nodeValue).toBe('');
      cursor.finish();
      expect(browserHost.innerHTML).toBe(
        '<p data-craft-hk="App/0/0">first &amp; &lt;last&gt;</p>',
      );
      document.body.replaceChildren();
    });
  });
});
