/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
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
