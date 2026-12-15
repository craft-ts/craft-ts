/**
 * Champs contrôlés : valeur, curseur, composition IME, checkbox, select,
 * attributs vs propriétés.
 * Sources : react-dom ReactDOMInput-test.js, preact test/browser/controlled inputs,
 * vue runtime-dom modules/props.spec.ts, solid dom-expressions.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { div, input, option, select, textarea, span, forNode } from '@craft-ts/component';
import { craftSignal } from '@craft-ts/core';
import { mount, type as typeInto } from '../support/mount';

afterEach(() => document.body.replaceChildren());

describe('[INPUT] champs contrôlés', () => {
  it('[INPUT-01] la valeur affichée vient de la propriété `value`, pas de l’attribut — vue runtime-dom props.spec « value » / react ReactDOMInput « should control a value in reentrant events »', async () => {
    const text = craftSignal('abc');
    const view = await mount(() => input({ type: 'text', value: () => text() }));
    const field = view.element.querySelector('input')!;
    expect(field.value).toBe('abc');
    expect(field.hasAttribute('value')).toBe(false);
    text.set('def');
    await view.flush();
    expect(field.value).toBe('def');
    view.destroy();
  });

  it('[INPUT-02] réécrire la même valeur ne déplace pas le curseur (insertion au milieu) — react ReactDOMInput « should not set a value if the input stays the same » / preact controlled « cursor position »', async () => {
    const text = craftSignal('helo');
    const view = await mount(() =>
      input({
        type: 'text',
        value: () => text(),
        input: (event: any) => text.set(event.currentTarget.value),
      }),
    );
    document.body.append(view.element);
    const field = view.element.querySelector('input')!;
    field.focus();
    field.value = 'hello';
    field.setSelectionRange(4, 4);
    field.dispatchEvent(new InputEvent('input', { bubbles: true, data: 'l' }));
    await view.flush();
    expect(text()).toBe('hello');
    expect([field.selectionStart, field.selectionEnd]).toEqual([4, 4]);
    view.destroy();
  });

  it('[INPUT-03] un handler qui transforme la saisie (majuscules) : le DOM reflète l’état transformé — react « should control a value that is transformed »', async () => {
    const text = craftSignal('');
    const view = await mount(() =>
      input({
        type: 'text',
        value: () => text(),
        input: (event: any) => text.set(String(event.currentTarget.value).toUpperCase()),
      }),
    );
    const field = view.element.querySelector('input')!;
    typeInto(field, 'abc');
    await view.flush();
    expect(field.value).toBe('ABC');
    view.destroy();
  });

  // l’état ne change pas, aucun effet ne se rejoue : la propriété est resynchronisée après l’événement (corrigé : F-07).
  it('[INPUT-04] un handler qui refuse la saisie : le champ revient à l’état (« controlled revert ») — react ReactDOMInput « should restore controlled state after a rejected change »', async () => {
    const text = craftSignal('12');
    const view = await mount(() =>
      input({
        type: 'text',
        value: () => text(),
        input: (event: any) => {
          const next = String(event.currentTarget.value);
          if (/^\d*$/.test(next)) text.set(next);
        },
      }),
    );
    const field = view.element.querySelector('input')!;
    typeInto(field, '12a');
    await view.flush();
    expect(text()).toBe('12');
    // L'état n'a pas changé : aucun effet ne se rejoue, le DOM doit pourtant être resynchronisé.
    expect(field.value).toBe('12');
    view.destroy();
  });

  // La valeur n’est pas réécrite pendant la composition IME (corrigé : F-06).
  it('[INPUT-05] pendant une composition IME, la valeur n’est pas réécrite par un handler qui reformate — react ReactDOMInput « composition » / preact « IME »', async () => {
    const text = craftSignal('');
    const view = await mount(() =>
      input({
        type: 'text',
        value: () => text(),
        input: (event: any) => text.set(String(event.currentTarget.value).toUpperCase()),
      }),
    );
    const field = view.element.querySelector('input')!;
    field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    typeInto(field, 'ni', { isComposing: true });
    await view.flush();
    // Le navigateur garde « ni » tant que la composition n'est pas validée.
    expect(field.value).toBe('ni');
    field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'ni' }));
    typeInto(field, 'ni');
    await view.flush();
    expect(field.value).toBe('NI');
    view.destroy();
  });

  // `checked` est resynchronisé quand l’état reste identique (corrigé : F-07).
  it('[INPUT-06] checkbox : la propriété `checked` suit l’état, et revient à l’état si le handler refuse — react ReactDOMInput « should control checked » / vue props.spec « checked »', async () => {
    const on = craftSignal(false);
    const allow = craftSignal(true);
    const view = await mount(() =>
      input({
        type: 'checkbox',
        checked: () => on(),
        change: (event: any) => {
          if (allow()) on.set(event.currentTarget.checked);
        },
      }),
    );
    const box = view.element.querySelector('input')!;
    box.click();
    await view.flush();
    expect(on()).toBe(true);
    expect(box.checked).toBe(true);
    allow.set(false);
    box.click();
    await view.flush();
    expect(on()).toBe(true);
    expect(box.checked).toBe(true);
    view.destroy();
  });

  it('[INPUT-07] textarea : valeur contrôlée par propriété — vue props.spec « textarea value »', async () => {
    const text = craftSignal('a\nb');
    const view = await mount(() => textarea({ value: () => text() }));
    const area = view.element.querySelector('textarea')!;
    expect(area.value).toBe('a\nb');
    text.set('c');
    await view.flush();
    expect(area.value).toBe('c');
    view.destroy();
  });

  // `value` est réappliqué quand les <option> arrivent après coup (corrigé : F-08).
  it('[INPUT-08] select : `value` appliqué quand les options sont rendues après coup — sigil examples/kitchen-sink FRICTION « <select value> after a remount » / react ReactDOMSelect', async () => {
    const choices = craftSignal<string[]>([]);
    const chosen = craftSignal('b');
    const view = await mount(() =>
      select({ value: () => chosen() }, [
        forNode(() => choices(), { track: (c: string) => c }, (c: any) =>
          option({ value: c }, function* () {
            return yield* c();
          }),
        ),
      ]),
    );
    choices.set(['a', 'b', 'c']);
    await view.flush();
    const box = view.element.querySelector('select')!;
    expect(box.value).toBe('b');
    chosen.set('c');
    await view.flush();
    expect(box.value).toBe('c');
    view.destroy();
  });

  it('[INPUT-09] changer le type d’input réactivement conserve la valeur — preact controlled « type change »', async () => {
    const reveal = craftSignal(false);
    const view = await mount(() =>
      input({ type: () => (reveal() ? 'text' : 'password'), value: () => 'secret' }),
    );
    const field = view.element.querySelector('input')!;
    expect(field.type).toBe('password');
    reveal.set(true);
    await view.flush();
    expect(field.type).toBe('text');
    expect(field.value).toBe('secret');
    view.destroy();
  });
});

describe('[ATTR] attributs, propriétés, class, style, innerHTML', () => {
  it('[ATTR-01] attribut booléen faux/null/undefined est retiré, vrai est présent — vue props.spec « boolean attributes » / solid dom-expressions', async () => {
    const disabled = craftSignal<boolean | null>(true);
    const view = await mount(() => span({ 'data-flag': () => disabled() }, 'x'));
    const node = view.element.querySelector('span')!;
    expect(node.getAttribute('data-flag')).toBe('');
    disabled.set(false);
    await view.flush();
    expect(node.hasAttribute('data-flag')).toBe(false);
    disabled.set(null);
    await view.flush();
    expect(node.hasAttribute('data-flag')).toBe(false);
    view.destroy();
  });

  it('[ATTR-02] `disabled` est une propriété : faux retire l’attribut — react ReactDOMComponent « should not set boolean attributes to false »', async () => {
    const off = craftSignal(true);
    const view = await mount(() => input({ type: 'text', disabled: () => off() }));
    const field = view.element.querySelector('input')!;
    expect(field.disabled).toBe(true);
    off.set(false);
    await view.flush();
    expect(field.disabled).toBe(false);
    expect(field.hasAttribute('disabled')).toBe(false);
    view.destroy();
  });

  it('[ATTR-03] aria-* booléen est sérialisé "true"/"false", pas supprimé — react « aria attributes »', async () => {
    const pressed = craftSignal(false);
    const view = await mount(() => div({ 'aria-pressed': () => pressed() }, 'x'));
    const node = view.element.querySelector('div > div, div')!;
    const target = view.element.querySelector('[aria-pressed]') ?? node;
    expect(target.getAttribute('aria-pressed')).toBe('false');
    pressed.set(true);
    await view.flush();
    expect(target.getAttribute('aria-pressed')).toBe('true');
    view.destroy();
  });

  it('[ATTR-04] class : chaîne, tableau et objet conditionnel — vue runtime-dom modules/class.spec / solid classList', async () => {
    const active = craftSignal(false);
    const view = await mount(() =>
      div({ class: () => ['row', { active: active() }, undefined, 'extra'] }, 'x'),
    );
    const node = (view.element.querySelector('.row') ?? view.element) as HTMLElement;
    expect(node.className).toBe('row extra');
    active.set(true);
    await view.flush();
    expect(node.className).toBe('row active extra');
    view.destroy();
  });

  it('[ATTR-05] style objet : valeur retirée quand elle devient null, mise à jour sans toucher aux autres — vue runtime-dom modules/style.spec « remove property »', async () => {
    const color = craftSignal<string | null>('red');
    const view = await mount(() =>
      div({ style: () => ({ color: color(), 'font-size': '12px' }) }, 'x'),
    );
    const node = view.element.querySelector('[style]') as HTMLElement;
    expect(node.style.color).toBe('red');
    color.set(null);
    await view.flush();
    expect(node.style.color).toBe('');
    expect(node.style.fontSize).toBe('12px');
    view.destroy();
  });

  it('[ATTR-06] innerHTML brut est refusé sans sanitizer explicite (sécurité par défaut) — react « dangerouslySetInnerHTML » / vue props.spec « innerHTML »', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let failure: unknown;
    try {
      await mount(() => div({ innerHTML: '<b>x</b>' } as never));
    } catch (e) {
      failure = e;
    }
    error.mockRestore();
    expect(String(failure)).toMatch(/RAW_HTML|sanitized|unsafeHtml/i);
  });

  it('[ATTR-07] un attribut `on*` en ligne est refusé (XSS) — react « should not allow inline event handler strings »', async () => {
    let failure: unknown;
    try {
      await mount(() => div({ onclick: 'alert(1)' } as never, 'x'));
    } catch (e) {
      failure = e;
    }
    expect(String(failure)).toMatch(/EVENT_ATTRIBUTE_BLOCKED|Inline event/i);
  });

  it('[ATTR-08] URL `javascript:` refusée dans href — react « should reject javascript: URLs » / vue « sanitize »', async () => {
    let failure: unknown;
    let view;
    try {
      view = await mount(() => div([span({ href: 'javascript:alert(1)' } as never, 'x')]));
    } catch (e) {
      failure = e;
    }
    const anchorHref = view?.element.querySelector('[href]')?.getAttribute('href');
    expect(failure !== undefined || !String(anchorHref).startsWith('javascript:')).toBe(true);
  });
});
