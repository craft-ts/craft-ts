// @vitest-environment jsdom
import { describe, expect, expectTypeOf, it } from 'vitest';
import { craftComponent } from '../component';
import { div, type HostProps } from '../hyperscript';
import { renderCraftComponent } from '../testing';
import type { Input } from '../types';

describe('events bound by name', () => {
  it('binds `wheel` as an event, not as a reactive value', async () => {
    const deltas: number[] = [];
    const Scroller = craftComponent('WheelScroller', {}, () =>
      div(
        {
          wheel: (event) => {
            deltas.push(event.deltaY);
          },
        },
        'scroll me',
      ),
    );
    const view = await renderCraftComponent(Scroller);
    const target = view.element.querySelector('div') as HTMLDivElement;
    target.dispatchEvent(new WheelEvent('wheel', { deltaY: 3, bubbles: true }));
    expect(deltas).toEqual([3]);
    view.destroy();
  });

  it('binds the rest of the DOM events on an element: focusin, transitionend…', async () => {
    const seen: string[] = [];
    const Panel = craftComponent('EventPanel', {}, () =>
      div(
        {
          focusin: (event) => {
            seen.push(event.type);
          },
          transitionend: (event) => {
            seen.push(event.type);
          },
          toggle: (event) => {
            seen.push(event.type);
          },
        },
        'panel',
      ),
    );
    const view = await renderCraftComponent(Panel);
    // Handlers, not values: nothing runs until an event fires.
    expect(seen).toEqual([]);
    const target = view.element.querySelector('div') as HTMLDivElement;
    for (const type of ['focusin', 'transitionend', 'toggle']) {
      target.dispatchEvent(new Event(type, { bubbles: true }));
    }
    expect(seen).toEqual(['focusin', 'transitionend', 'toggle']);
    // Not written as attributes either.
    expect(target.getAttributeNames()).not.toContain('focusin');
    view.destroy();
  });

  it('keeps those names free for component inputs', async () => {
    const Meter = craftComponent(
      'ProgressMeter',
      {},
      function* (props: { readonly progress: Input<number> }) {
        return div(`${yield* props.progress()}%`);
      },
    );
    const Page = craftComponent('MeterPage', {}, () =>
      // `progress` is a DOM event the call does not forward to its root
      // element: it is the component's input, at run time and in the type.
      Meter({
        progress: function* () {
          return 40;
        },
      }),
    );
    const view = await renderCraftComponent(Page);
    expect(view.element.textContent).toBe('40%');
    view.destroy();
  });

  it('types a component call with the host props the run time forwards, no more', () => {
    // Forwarded: a handler, typed on a `div`.
    expectTypeOf<NonNullable<HostProps['click']>>().toBeFunction();
    expectTypeOf<NonNullable<HostProps['onWheel']>>().toBeFunction();
    // Not forwarded: left to the component's inputs.
    expectTypeOf<HostProps['progress']>().toBeUnknown();
    expectTypeOf<HostProps['toggle']>().toBeUnknown();
    expectTypeOf<HostProps['scrollTop']>().toBeUnknown();
    // Forwarded properties keep their DOM type.
    expectTypeOf<HostProps['hidden']>().not.toBeUnknown();
  });
});
