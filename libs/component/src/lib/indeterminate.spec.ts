// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { craftMethod, state } from '@craft-ts/core';
import {
  craftComponent,
  div,
  input,
  provideCraftRootComponent,
  renderCraft,
} from '../index';
import { renderCraftComponent } from './testing';

describe('indeterminate', () => {
  it('is written as a property, never as an attribute', async () => {
    const root = craftComponent('indeterminateStatic', () =>
      div([input('all', { type: 'checkbox', indeterminate: true })]),
    );
    const { nativeElement, destroy } = await renderCraftComponent(root);
    const box = nativeElement.querySelector('input') as HTMLInputElement;
    expect(box.indeterminate).toBe(true);
    expect(box.hasAttribute('indeterminate')).toBe(false);
    destroy();
  });

  it('is not written in the server HTML', async () => {
    const root = craftComponent('indeterminateServer', () =>
      div([input('all', { type: 'checkbox', indeterminate: true })]),
    );
    const { rootHtml } = await renderCraft({
      config: { providers: [provideCraftRootComponent(root)] },
    });
    expect(rootHtml).toContain('type="checkbox"');
    expect(rootHtml).not.toContain('indeterminate=');
  });

  it('follows a reader', async () => {
    const root = craftComponent('indeterminateReader', function* () {
      const partial = yield* state('partial', true, function* ({ set }) {
        yield* craftMethod('settle', () => set(false));
      });
      return div([
        input('all', { type: 'checkbox', indeterminate: partial }),
        input('go', { type: 'button', click: partial.settle }),
      ]);
    });
    const view = await renderCraftComponent(root);
    const box = view.nativeElement.querySelector('input') as HTMLInputElement;
    expect(box.indeterminate).toBe(true);
    (
      view.nativeElement.querySelector('[type="button"]') as HTMLElement
    ).click();
    await view.flush();
    expect(box.indeterminate).toBe(false);
    view.destroy();
  });

  it('comes back after a click the state did not follow', async () => {
    const root = craftComponent('indeterminateClick', function* () {
      const partial = yield* state('partial', true);
      return div([
        input('all', {
          type: 'checkbox',
          indeterminate: partial,
          change: () => undefined,
        }),
      ]);
    });
    const view = await renderCraftComponent(root);
    const box = view.nativeElement.querySelector('input') as HTMLInputElement;
    box.click();
    await view.flush();
    expect(box.indeterminate).toBe(true);
    view.destroy();
  });
});

// Types only: a checkbox has the property, a text field does not.
void (() => {
  input('box', { type: 'checkbox', indeterminate: true });
  // @ts-expect-error a text field has no indeterminate state
  input({ type: 'text', indeterminate: true });
});
