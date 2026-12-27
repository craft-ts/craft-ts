/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { createBrowserDomAdapter } from './craft-dom';

describe('createBrowserDomAdapter', () => {
  it('creates, patches and removes a text node', () => {
    const dom = createBrowserDomAdapter(document);
    const p = dom.createElement('p');
    const text = dom.createText('a');
    dom.appendChild(p, text);
    dom.setValue(text, 'b');
    expect(p.textContent).toBe('b');
    dom.removeChild(p, text);
    expect(p.textContent).toBe('');
  });
});

describe('createBrowserDomAdapter select value', () => {
  const option = (
    dom: ReturnType<typeof createBrowserDomAdapter>,
    value: string,
  ) => {
    const element = dom.createElement('option');
    dom.setProperty(element, 'value', value);
    return element;
  };

  it('re-asserts a value written before its option exists, once the option arrives', () => {
    const dom = createBrowserDomAdapter(document);
    const select = dom.createElement('select') as HTMLSelectElement;
    dom.setProperty(select, 'value', 'b');
    dom.appendChild(select, option(dom, 'a'));
    expect(select.value).toBe('a');
    dom.appendChild(select, option(dom, 'b'));
    expect(select.value).toBe('b');
    dom.appendChild(select, option(dom, 'c'));
    expect(select.value).toBe('b');
  });

  it('follows later writes of the value, and leaves the selection alone while no option matches', () => {
    const dom = createBrowserDomAdapter(document);
    const select = dom.createElement('select') as HTMLSelectElement;
    dom.appendChild(select, option(dom, 'a'));
    dom.setProperty(select, 'value', 'missing');
    dom.appendChild(select, option(dom, 'b'));
    expect(select.selectedIndex).toBeGreaterThanOrEqual(0);
    dom.setProperty(select, 'value', 'b');
    expect(select.value).toBe('b');
  });
});

describe('createBrowserDomAdapter reordering', () => {
  function list(native: boolean) {
    const dom = createBrowserDomAdapter(document);
    const parent = dom.createElement('ul') as HTMLUListElement & {
      moveBefore?: (node: Node, child: Node | null) => void;
    };
    document.body.append(parent);
    const [a, b] = ['a', 'b'].map((text) => {
      const item = dom.createElement('li');
      item.textContent = text;
      dom.appendChild(parent, item);
      return item;
    });
    // jsdom has no `moveBefore`: a stand-in that says it was asked.
    const moveBefore = vi.fn((node: Node, child: Node | null) => {
      parent.insertBefore(node, child);
    });
    if (native) parent.moveBefore = moveBefore;
    return { dom, parent, a: a!, b: b!, moveBefore };
  }

  it('moves a child of the same connected parent with moveBefore, which keeps focus', () => {
    const { dom, parent, a, b, moveBefore } = list(true);
    dom.insertBefore(parent, b, a);
    expect(moveBefore).toHaveBeenCalledWith(b, a);
    expect(parent.textContent).toBe('ba');
    parent.remove();
  });

  it('inserts a new node, and a node of a disconnected parent, as before', () => {
    const { dom, parent, a, b, moveBefore } = list(true);
    dom.insertBefore(parent, dom.createElement('li'), a);
    parent.remove();
    dom.insertBefore(parent, b, a);
    expect(moveBefore).not.toHaveBeenCalled();
    expect(parent.children[1]).toBe(b);
  });

  it('falls back to insertBefore where moveBefore does not exist', () => {
    const { dom, parent, a, b } = list(false);
    dom.insertBefore(parent, b, a);
    expect(parent.textContent).toBe('ba');
    parent.remove();
  });
});
