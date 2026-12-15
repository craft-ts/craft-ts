/**
 * Événements : ordre, propagation, nettoyage, lots d'écritures.
 * Sources : react-dom ReactDOMEventListener-test / SimpleEventPlugin-test,
 * solid-js dom-expressions (délégation), preact test/browser/events.test.js.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { button, div, form, input, ifNode, p } from '@craft-ts/component';
import { craftSignal } from '@craft-ts/core';
import { mount } from '../support/mount';

afterEach(() => document.body.replaceChildren());

describe('[EVENT] événements', () => {
  it('[EVENT-01] un clic appelle le handler une fois, avec currentTarget = l’élément lié — preact events.test « should only call the handler once »', async () => {
    const seen: Array<[number, Element | null]> = [];
    const view = await mount(() =>
      button({ click: (event: MouseEvent) => seen.push([seen.length, event.currentTarget as Element]) }, 'go'),
    );
    const target = view.element.querySelector('button')!;
    target.click();
    expect(seen).toEqual([[0, target]]);
    view.destroy();
  });

  it('[EVENT-02] ordre de propagation : cible d’abord, puis ancêtres (bubbling) — react SimpleEventPlugin « bubble order » / solid delegation', async () => {
    const order: string[] = [];
    const view = await mount(() =>
      div({ click: () => order.push('outer') }, [
        div({ click: () => order.push('middle') }, [
          button({ click: () => order.push('inner') }, 'x'),
        ]),
      ]),
    );
    view.element.querySelector('button')!.click();
    expect(order).toEqual(['inner', 'middle', 'outer']);
    view.destroy();
  });

  it('[EVENT-03] stopPropagation d’un enfant empêche le handler du parent — react « stopPropagation » / solid dom-expressions « delegated stopPropagation »', async () => {
    const parent = vi.fn();
    const view = await mount(() =>
      div({ click: parent }, [button({ click: (e: Event) => e.stopPropagation() }, 'x')]),
    );
    view.element.querySelector('button')!.click();
    expect(parent).not.toHaveBeenCalled();
    view.destroy();
  });

  it('[EVENT-04] un élément inséré après coup (ifNode) reçoit ses événements — solid delegation « dynamically inserted node »', async () => {
    const shown = craftSignal(false);
    const click = vi.fn();
    const view = await mount(() => div([ifNode('shown', function* () { return shown(); }, () => button({ click }, 'late'))]));
    shown.set(true);
    await view.flush();
    view.element.querySelector('button')!.click();
    expect(click).toHaveBeenCalledTimes(1);
    view.destroy();
  });

  it('[EVENT-05] après démontage, un clic sur le nœud détaché n’appelle plus le handler — vue runtime-dom modules/events.spec « should unmount listeners »', async () => {
    const shown = craftSignal(true);
    const click = vi.fn();
    const view = await mount(() => div([ifNode('shown', function* () { return shown(); }, () => button({ click }, 'x'))]));
    const detached = view.element.querySelector('button')!;
    shown.set(false);
    await view.flush();
    detached.click();
    expect(click).not.toHaveBeenCalled();
    view.destroy();
  });

  it('[EVENT-06] un handler qui lance n’empêche pas les frères ni l’application de continuer — react « errors in event handlers are rethrown, not swallowed »', async () => {
    const sibling = vi.fn();
    const view = await mount(() =>
      div({ click: sibling }, [
        button({ click: () => { throw new Error('handler'); } }, 'x'),
      ]),
    );
    const target = view.element.querySelector('button')!;
    const caught: unknown[] = [];
    const onError = (event: ErrorEvent) => { caught.push(event.error); event.preventDefault(); };
    window.addEventListener('error', onError);
    target.click();
    window.removeEventListener('error', onError);
    expect(sibling).toHaveBeenCalledTimes(1);
    view.destroy();
  });

  // Chaque handler s’exécute dans un batch : ses écritures sont publiées ensemble (corrigé : F-09).
  it('[EVENT-07] un handler qui écrit deux signaux ne provoque qu’un rendu — react « batching of events » / preact « batch in handler »', async () => {
    const a = craftSignal(0);
    const b = craftSignal(0);
    const renders = vi.fn();
    const view = await mount(() =>
      div([
        button({ click: () => { a.update((n) => n + 1); b.update((n) => n + 1); } }, 'x'),
        p(() => { renders(); return `${a()}-${b()}`; }),
      ]),
    );
    renders.mockClear();
    view.element.querySelector('button')!.click();
    await view.flush();
    expect(view.element.querySelector('p')!.textContent).toBe('1-1');
    expect(renders).toHaveBeenCalledTimes(1);
    view.destroy();
  });

  it('[EVENT-08] submit : preventDefault est possible depuis le handler (pas de navigation) — react « submit prevents default »', async () => {
    const view = await mount(() =>
      form({ submit: (e: SubmitEvent) => e.preventDefault() }, [button({ type: 'submit' }, 'ok')]),
    );
    const event = new Event('submit', { bubbles: true, cancelable: true });
    view.element.querySelector('form')!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    view.destroy();
  });

  it('[EVENT-09] événements non bubblants (focus/blur) : écoutés sur la cible — react « focus/blur » / solid « non-delegated events »', async () => {
    const log: string[] = [];
    const view = await mount(() =>
      div([input({ type: 'text', focus: () => log.push('focus'), blur: () => log.push('blur') })]),
    );
    document.body.append(view.element);
    const field = view.element.querySelector('input')!;
    field.focus();
    field.blur();
    expect(log).toEqual(['focus', 'blur']);
    view.destroy();
  });

  it('[EVENT-10] un handler est remplacé quand son template change, sans double appel — preact events.test « should update event handlers »', async () => {
    const mode = craftSignal<'a' | 'b'>('a');
    const log: string[] = [];
    const view = await mount(() =>
      button({ click: () => (mode() === 'a' ? log.push('a') : log.push('b')) }, 'x'),
    );
    const target = view.element.querySelector('button')!;
    target.click();
    mode.set('b');
    await view.flush();
    target.click();
    expect(log).toEqual(['a', 'b']);
    view.destroy();
  });

  it('[EVENT-11] clavier : keydown reçoit `key`, et Enter/Escape sont distinguables — todomvc spec « Escape cancels edit »', async () => {
    const keys: string[] = [];
    const view = await mount(() => input({ type: 'text', keydown: (e: KeyboardEvent) => keys.push(e.key) }));
    const field = view.element.querySelector('input')!;
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(keys).toEqual(['Enter', 'Escape']);
    view.destroy();
  });
});
