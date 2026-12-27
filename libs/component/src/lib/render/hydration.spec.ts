// @vitest-environment jsdom
import { craftSignal, markYieldableValue } from '@craft-ts/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  craftComponent,
  div,
  hydrateCraft,
  ifNode,
  p,
  provideCraftRootComponent,
  renderCraft,
  span,
  type CraftComponent,
} from '../../index';
import { createHydrationCursor, HydrationMismatchError } from './hydration';

/** Builds a server-rendered host from markup, as the browser would parse it. */
function serverHost(html: string): Element {
  document.body.innerHTML = html;
  return document.body.firstElementChild!;
}

function mismatchOf(run: () => unknown): HydrationMismatchError {
  try {
    run();
  } catch (error) {
    if (error instanceof HydrationMismatchError) return error;
    throw error;
  }
  throw new Error('Expected a hydration mismatch.');
}

describe('hydration cursor', () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  it('claims elements, texts and boundaries by key', () => {
    const host = serverHost(
      '<craft-root data-craft-hk="App/0"><p data-craft-hk="App/0/0"><!--craft-text:start|hk:App/0/0/0-->hello<!--craft-text:end|hk:App/0/0/0--></p><!--craft-if|hk:App/0/1--></craft-root>',
    );
    const cursor = createHydrationCursor(host);

    const paragraph = cursor.claimElement('App/0/0', 'P');
    const text = cursor.claimText('App/0/0/0', 'hello');
    const boundary = cursor.claimBoundary('App/0/1', 'craft-if');

    expect(paragraph).toBe(host.querySelector('p'));
    expect(text.parentNode).toBe(paragraph);
    expect(boundary.data).toBe('craft-if|hk:App/0/1');
    expect(cursor.finished).toBe(false);
    cursor.finish();
    expect(cursor.finished).toBe(true);
    // Les ancres de texte disparaissent, la frontière réclamée reste.
    expect(host.innerHTML).toBe(
      '<p data-craft-hk="App/0/0">hello</p><!--craft-if|hk:App/0/1-->',
    );
  });

  it('reports a missing element', () => {
    const host = serverHost('<craft-root data-craft-hk="App/0"></craft-root>');
    const cursor = createHydrationCursor(host);

    const error = mismatchOf(() => cursor.claimElement('App/0/0', 'p'));

    expect(error.reason).toBe('element-absent');
    expect(error.key).toBe('App/0/0');
    expect(error.expected).toBe('<p>');
    expect(error.actual).toBeNull();
    expect(error.actualNode).toBeNull();
    expect(error.message).toContain('received nothing');
  });

  it('reports an element whose tag differs and points at it', () => {
    const host = serverHost(
      '<craft-root data-craft-hk="App/0"><em data-craft-hk="App/0/0"></em></craft-root>',
    );
    const cursor = createHydrationCursor(host);

    const error = mismatchOf(() => cursor.claimElement('App/0/0', 'p'));

    expect(error.reason).toBe('tag-mismatch');
    expect(error.actual).toBe('<em>');
    expect(error.actualNode).toBe(host.querySelector('em'));
  });

  it('reports a missing text and a text whose value differs', () => {
    const host = serverHost(
      '<craft-root data-craft-hk="App/0"><!--craft-text:start|hk:App/0/0-->server<!--craft-text:end|hk:App/0/0--></craft-root>',
    );
    const cursor = createHydrationCursor(host);

    const absent = mismatchOf(() => cursor.claimText('App/0/1', 'x'));
    expect(absent.reason).toBe('text-absent');
    expect(absent.expected).toBe('"x"');

    const different = mismatchOf(() => cursor.claimText('App/0/0', 'client'));
    expect(different.reason).toBe('text-mismatch');
    expect(different.expected).toBe('"client"');
    expect(different.actual).toBe('"server"');
    expect(different.actualNode?.nodeValue).toBe('server');

    // Sans valeur attendue (texte réactif), le contenu serveur est accepté.
    expect(cursor.claimText('App/0/0').nodeValue).toBe('server');
  });

  it('ignores a text start anchor whose end anchor is missing', () => {
    const host = serverHost(
      '<craft-root data-craft-hk="App/0"><!--craft-text:start|hk:App/0/0-->orphan</craft-root>',
    );
    const cursor = createHydrationCursor(host);

    expect(mismatchOf(() => cursor.claimText('App/0/0')).reason).toBe(
      'text-absent',
    );
  });

  it('reports a missing boundary', () => {
    const host = serverHost(
      '<craft-root data-craft-hk="App/0"><!--craft-if|hk:App/0/1--></craft-root>',
    );
    const cursor = createHydrationCursor(host);

    // Même clé, autre étiquette : ce n'est pas la même frontière.
    const error = mismatchOf(() =>
      cursor.claimBoundary('App/0/1', 'craft-for'),
    );

    expect(error.reason).toBe('boundary-absent');
    expect(error.expected).toBe('<!--craft-for-->');
  });

  it('removes every server node nobody claimed when it finishes', () => {
    const host = serverHost(
      '<craft-root data-craft-hk="App/0"><p data-craft-hk="App/0/0">kept</p><p data-craft-hk="App/0/9">extra</p><!--craft-text:start|hk:App/0/8-->stray<!--craft-text:end|hk:App/0/8--><!--craft-if|hk:App/0/7--></craft-root>',
    );
    const cursor = createHydrationCursor(host);
    const kept = cursor.claimElement('App/0/0', 'p');

    cursor.finish();

    expect(host.firstChild).toBe(kept);
    expect(host.innerHTML).toBe('<p data-craft-hk="App/0/0">kept</p>');
  });

  it('records mismatches and forwards them to the listener', () => {
    const host = serverHost('<craft-root data-craft-hk="App/0"></craft-root>');
    const onMismatch = vi.fn();
    const cursor = createHydrationCursor(host, onMismatch);
    const error = mismatchOf(() => cursor.claimElement('App/0/0', 'p'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    cursor.recordMismatch(error);
    cursor.finish();

    expect(onMismatch).toHaveBeenCalledWith(error);
    expect(warn).toHaveBeenCalledWith('Craft hydrated with 1 local remount.', [
      error,
    ]);
    warn.mockRestore();
  });

  it('keeps the mismatch report for development', () => {
    const cursor = createHydrationCursor(
      serverHost('<craft-root data-craft-hk="App/0"></craft-root>'),
    );
    cursor.recordMismatch(
      mismatchOf(() => cursor.claimElement('App/0/0', 'p')),
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    // What a browser without a bundler looks like.
    vi.stubGlobal('process', undefined);
    cursor.finish();
    vi.unstubAllGlobals();

    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('indexes the portal ranges of this app only', () => {
    document.body.innerHTML =
      '<craft-root data-craft-hk="App/0"></craft-root>' +
      '<!--craft-portal-content:start|hk:App/0/3--><div data-craft-hk="App/0/3/0">mine</div><!--craft-portal-content:end|hk:App/0/3-->' +
      '<!--craft-portal-content:start|hk:Other/0/3--><div data-craft-hk="Other/0/3/0">theirs</div><!--craft-portal-content:end|hk:Other/0/3-->';
    const host = document.querySelector('craft-root')!;
    const cursor = createHydrationCursor(host);

    expect(cursor.claimElement('App/0/3/0', 'div').textContent).toBe('mine');
    expect(
      mismatchOf(() => cursor.claimElement('Other/0/3/0', 'div')).reason,
    ).toBe('element-absent');
    expect(
      cursor.claimBoundary('App/0/3', 'craft-portal-content:start').data,
    ).toBe('craft-portal-content:start|hk:App/0/3');
  });

  it('fails fast on a portal range that never ends', () => {
    document.body.innerHTML =
      '<craft-root data-craft-hk="App/0"></craft-root><!--craft-portal-content:start|hk:App/0/3--><div>unterminated</div>';
    const host = document.querySelector('craft-root')!;

    const error = mismatchOf(() => createHydrationCursor(host));

    expect(error.reason).toBe('boundary-absent');
    expect(error.expected).toBe('craft-portal-content:end');
  });
});

describe('hydrating a server DOM that does not match', () => {
  const app = craftComponent('HydrationMismatchApp', function* () {
    return div([
      p({ class: 'title' }, 'server value'),
      span({ class: 'sibling' }, 'kept'),
    ]);
  });
  const config = {
    providers: [provideCraftRootComponent(app as CraftComponent<object>)],
  };

  async function serverRendered(): Promise<Element> {
    const rendered = await renderCraft({ config });
    document.body.innerHTML = rendered.html;
    return document.querySelector('craft-root')!;
  }

  beforeEach(() => {
    document.head.replaceChildren();
    document.body.replaceChildren();
  });

  it('hydrates an untouched server DOM without a mismatch', async () => {
    const host = await serverRendered();
    const title = host.querySelector('.title');

    const hydrated = hydrateCraft({ config, host });

    expect(hydrated.mismatches).toEqual([]);
    expect(host.querySelector('.title')).toBe(title);
    expect(host.innerHTML).not.toContain('craft-text:');
    hydrated.destroy();
  });

  it('recreates a missing element and keeps its sibling', async () => {
    const host = await serverRendered();
    host.querySelector('.title')!.remove();
    const sibling = host.querySelector('.sibling');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const hydrated = hydrateCraft({ config, host });

    expect(hydrated.mismatches.map((error) => error.reason)).toEqual([
      'element-absent',
    ]);
    const title = host.querySelector('.title');
    expect(title?.textContent).toBe('server value');
    expect(title?.nextElementSibling).toBe(sibling);
    expect(host.querySelector('.sibling')).toBe(sibling);
    hydrated.destroy();
    warn.mockRestore();
  });

  it('recreates a missing element at its own position among its siblings', async () => {
    const ordered = craftComponent('HydrationOrderApp', function* () {
      return div([
        span({ class: 'a' }, 'a'),
        p({ class: 'b' }, 'b'),
        span({ class: 'c' }, 'c'),
      ]);
    });
    const orderedConfig = {
      providers: [provideCraftRootComponent(ordered as CraftComponent<object>)],
    };
    document.body.innerHTML = (
      await renderCraft({ config: orderedConfig })
    ).html;
    const host = document.querySelector('craft-root')!;
    host.querySelector('.b')!.remove();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const hydrated = hydrateCraft({ config: orderedConfig, host });

    expect(hydrated.mismatches.map((error) => error.reason)).toEqual([
      'element-absent',
    ]);
    expect(
      [...host.querySelector('div')!.children].map((child) => child.className),
    ).toEqual(['a', 'b', 'c']);
    hydrated.destroy();
    warn.mockRestore();
  });

  it('recreates the missing first node of a range after its start anchor', async () => {
    const show = markYieldableValue(craftSignal(true), 'show');
    const ranged = craftComponent('HydrationRangeApp', function* () {
      return div([
        ifNode(
          show,
          () => [span({ class: 'a' }, 'a'), span({ class: 'b' }, 'b')],
          () => span('hidden'),
        ),
      ]);
    });
    const rangedConfig = {
      providers: [provideCraftRootComponent(ranged as CraftComponent<object>)],
    };
    document.body.innerHTML = (
      await renderCraft({ config: rangedConfig })
    ).html;
    const host = document.querySelector('craft-root')!;
    host.querySelector('.a')!.remove();
    const kept = host.querySelector('.b');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const hydrated = hydrateCraft({ config: rangedConfig, host });

    const container = host.querySelector('div')!;
    expect([...container.children].map((child) => child.className)).toEqual([
      'a',
      'b',
    ]);
    expect(container.querySelector('.b')).toBe(kept);
    expect(container.textContent).toBe('ab');
    hydrated.destroy();
    warn.mockRestore();
  });

  it('replaces a text the server rendered differently', async () => {
    const host = await serverRendered();
    const title = host.querySelector('.title')!;
    const serverText = [...title.childNodes].find(
      (node) => node.nodeType === Node.TEXT_NODE,
    )!;
    serverText.nodeValue = 'tampered';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const hydrated = hydrateCraft({ config, host });

    expect(hydrated.mismatches.map((error) => error.reason)).toEqual([
      'text-mismatch',
    ]);
    expect(host.querySelector('.title')).toBe(title);
    expect(title.textContent).toBe('server value');
    expect(title.innerHTML).toBe('server value');
    hydrated.destroy();
    warn.mockRestore();
  });

  it('removes an element the client does not render', async () => {
    const host = await serverRendered();
    const container = host.querySelector('div')!;
    const extra = document.createElement('p');
    extra.setAttribute(
      'data-craft-hk',
      `${container.getAttribute('data-craft-hk')}/99`,
    );
    extra.textContent = 'extra';
    container.append(extra);

    const hydrated = hydrateCraft({ config, host });

    expect(hydrated.mismatches).toEqual([]);
    expect(extra.isConnected).toBe(false);
    expect(container.textContent).toBe('server valuekept');
    hydrated.destroy();
  });
});
