/**
 * Montage/démontage conditionnel, fragments, portails, valeurs rendues,
 * cycle de vie des composants.
 * Sources : react-dom ReactDOMFragment-test / ReactDOMServerIntegrationElements,
 * vue runtime-core rendererFragment.spec, solid-js Show/Switch, preact render.test.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  button,
  craftComponent,
  div,
  ifNode,
  li,
  p,
  portalNode,
  renderCraftComponent,
  span,
  ul,
  forNode,
} from '@craft-ts/component';
import { craftSignal, DestroyRef } from '@craft-ts/core';
import { ɵinject as inject } from '@craft-ts/core/internal';
import { mount } from '../support/mount';

afterEach(() => document.body.replaceChildren());

describe('[COND] montage conditionnel', () => {
  it('[COND-01] ifNode : la branche fausse est démontée, ses effets et DestroyRef nettoyés — solid <Show> « disposes children » / vue v-if « unmount »', async () => {
    const shown = craftSignal(true);
    const released = vi.fn();
    const Child = craftComponent('CondChild', () => {
      inject(DestroyRef).onDestroy(released);
      return span({ id: 'child' }, 'enfant');
    });
    const view = await mount(() => div([ifNode('shown', function* () { return shown(); }, () => Child({}))]));
    expect(view.element.querySelector('#child')).not.toBeNull();
    shown.set(false);
    await view.flush();
    expect(view.element.querySelector('#child')).toBeNull();
    expect(released).toHaveBeenCalledTimes(1);
    view.destroy();
    expect(released).toHaveBeenCalledTimes(1);
  });

  it('[COND-02] ifNode : une écriture sans effet sur la condition ne remonte pas la branche — solid <Show> « keeps node identity »', async () => {
    const shown = craftSignal(true);
    const noise = craftSignal(0);
    const view = await mount(() =>
      div([
        p(() => String(noise())),
        ifNode('shown', function* () { return shown(); }, () => span({ id: 'stable' }, 'x')),
      ]),
    );
    const node = view.element.querySelector('#stable');
    noise.set(1);
    shown.set(true);
    await view.flush();
    expect(view.element.querySelector('#stable')).toBe(node);
    view.destroy();
  });

  it('[COND-03] l’état local d’un enfant est réinitialisé après démontage puis remontage — react « state is reset on remount »', async () => {
    const shown = craftSignal(true);
    const Counter = craftComponent('CondCounter', () => {
      const n = craftSignal(0);
      return button({ click: () => n.update((v) => v + 1) }, () => String(n()));
    });
    const view = await mount(() => div([ifNode('shown', function* () { return shown(); }, () => Counter({}))]));
    view.element.querySelector('button')!.click();
    await view.flush();
    expect(view.element.querySelector('button')!.textContent).toBe('1');
    shown.set(false);
    await view.flush();
    shown.set(true);
    await view.flush();
    expect(view.element.querySelector('button')!.textContent).toBe('0');
    view.destroy();
  });

  it('[COND-04] fragment : une branche conditionnelle au milieu de frères garde l’ordre des nœuds — vue rendererFragment.spec « patch fragment children »', async () => {
    const mid = craftSignal(false);
    const view = await mount(() => [
      span({ class: 'a' }, 'A'),
      ifNode('mid', function* () { return mid(); }, () => span({ class: 'm' }, 'M')),
      span({ class: 'c' }, 'C'),
    ]);
    expect(view.element.textContent).toBe('AC');
    mid.set(true);
    await view.flush();
    expect(view.element.textContent).toBe('AMC');
    mid.set(false);
    await view.flush();
    expect(view.element.textContent).toBe('AC');
    view.destroy();
  });

  it('[COND-05] valeurs rendues : 0 s’affiche, null/undefined/false ne rendent rien — react ReactDOMServerIntegrationElements « renders falsy values »', async () => {
    const value = craftSignal<unknown>(0);
    const view = await mount(() => p({ id: 'v' }, () => value() as string));
    const node = view.element.querySelector('#v')!;
    expect(node.textContent).toBe('0');
    for (const empty of [null, undefined, false]) {
      value.set(empty);
      await view.flush();
      expect(node.textContent).toBe('');
    }
    value.set('');
    await view.flush();
    expect(node.textContent).toBe('');
    view.destroy();
  });

  it('[COND-06] le texte est inséré comme texte (jamais interprété comme HTML) — react « escapes text content »', async () => {
    const view = await mount(() => p({ id: 'v' }, () => '<img src=x onerror=alert(1)>'));
    expect(view.element.querySelector('img')).toBeNull();
    expect(view.element.querySelector('#v')!.textContent).toBe('<img src=x onerror=alert(1)>');
    view.destroy();
  });

  it('[COND-07] ifNode imbriqué dans une liste : retirer la ligne démonte ses branches — vue « v-for + v-if cleanup »', async () => {
    const items = craftSignal([1, 2]);
    const released = vi.fn();
    const Inner = craftComponent('CondRowInner', () => {
      inject(DestroyRef).onDestroy(released);
      return span('x');
    });
    const view = await mount(() =>
      ul(
        forNode(
          () => items(),
          { track: (n: number) => n },
          () => li([ifNode('yes', function* () { return true; }, () => Inner({}))]),
        ),
      ),
    );
    expect(released).not.toHaveBeenCalled();
    items.set([1]);
    await view.flush();
    expect(released).toHaveBeenCalledTimes(1);
    view.destroy();
    expect(released).toHaveBeenCalledTimes(2);
  });
});

describe('[PORTAL] portails', () => {
  it('[PORTAL-01] le contenu est rendu sous <body>, hors de l’hôte, reste réactif et est retiré au démontage — react createPortal « renders into a different container » / solid <Portal>', async () => {
    const label = craftSignal('un');
    const Root = craftComponent('PortalRoot', () =>
      div({ id: 'host' }, portalNode('body', div({ role: 'dialog' }, () => label()))),
    );
    const view = await renderCraftComponent(Root);
    const dialog = document.body.querySelector('[role="dialog"]')!;
    expect(view.element.querySelector('#host')!.contains(dialog)).toBe(false);
    label.set('deux');
    await view.flush();
    expect(dialog.textContent).toBe('deux');
    view.destroy();
    expect(dialog.isConnected).toBe(false);
  });

  it('[PORTAL-02] portail conditionnel : retiré et recréé sans doublon — solid <Portal> « toggle »', async () => {
    const open = craftSignal(true);
    const Root = craftComponent('PortalToggle', () =>
      div(ifNode('open', function* () { return open(); }, () => portalNode('body', div({ role: 'menu' }, 'M')))),
    );
    const view = await renderCraftComponent(Root);
    for (const state of [false, true, false, true]) {
      open.set(state);
      await view.flush();
      expect(document.querySelectorAll('[role="menu"]')).toHaveLength(state ? 1 : 0);
    }
    view.destroy();
  });

  it('[PORTAL-03] un clic dans le portail atteint son handler (DOM hors de l’hôte) — react « events through portals »', async () => {
    const click = vi.fn();
    const Root = craftComponent('PortalClick', () =>
      div(portalNode('body', button({ click, id: 'in-portal' }, 'x'))),
    );
    const view = await renderCraftComponent(Root);
    (document.body.querySelector('#in-portal') as HTMLElement).click();
    expect(click).toHaveBeenCalledTimes(1);
    view.destroy();
  });
});

describe('[LIFE] cycle de vie', () => {
  it('[LIFE-01] destroy() libère une seule fois et est idempotent — craft lifecycle.spec « component destruction »', async () => {
    const released = vi.fn();
    const Root = craftComponent('LifeRoot', () => {
      inject(DestroyRef).onDestroy(released);
      return div('x');
    });
    const view = await renderCraftComponent(Root);
    view.destroy();
    view.destroy();
    expect(released).toHaveBeenCalledTimes(1);
    expect(view.element.isConnected).toBe(false);
  });
});
