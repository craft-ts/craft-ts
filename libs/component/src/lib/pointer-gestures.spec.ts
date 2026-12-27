// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { drag, swipe } from '@craft-ts/core';
import { a, button, craftComponent, div, span } from '../index';
import { renderCraftComponent } from './testing';

let names = 0;

function pointer(target: Element, type: string, x: number) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: x,
  });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  target.dispatchEvent(event);
}

function gesture(target: Element) {
  pointer(target, 'pointerdown', 0);
  pointer(target, 'pointermove', 100);
  pointer(target, 'pointerup', 100);
}

async function mount(template: () => unknown) {
  const view = await renderCraftComponent(
    craftComponent(`pointerGesture${++names}`, template as never),
  );
  document.body.append(view.nativeElement);
  return view;
}

describe.each([
  ['drag', (done: () => void) => drag({ onDrop: done })],
  ['swipe', (done: () => void) => swipe({ onSwipe: done })],
] as const)('%s', (_name, directive) => {
  it('starts on the icon of a button host', async () => {
    const done = vi.fn();
    const view = await mount(() =>
      div([button('go', {}, [span('icon')]).pipe(directive(done))]),
    );
    gesture(view.nativeElement.querySelector('span')!);
    expect(done).toHaveBeenCalledTimes(1);
    view.destroy();
  });

  it('starts from a child of a host placed inside an ignored element', async () => {
    const done = vi.fn();
    const view = await mount(() =>
      a('around', { href: '#around' }, [
        div([span('icon')]).pipe(directive(done)),
      ]),
    );
    gesture(view.nativeElement.querySelector('span')!);
    expect(done).toHaveBeenCalledTimes(1);
    view.destroy();
  });

  it('keeps a link host from being dragged by the browser during the gesture', async () => {
    const done = vi.fn();
    const view = await mount(() =>
      div([a('link', { href: '#link' }, [span('text')]).pipe(directive(done))]),
    );
    const target = view.nativeElement.querySelector('span')!;
    const nativeDrag = () => {
      const event = new Event('dragstart', { bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(nativeDrag()).toBe(false);
    pointer(target, 'pointerdown', 0);
    expect(nativeDrag()).toBe(true);
    pointer(target, 'pointermove', 100);
    pointer(target, 'pointerup', 100);
    expect(done).toHaveBeenCalledTimes(1);
    expect(nativeDrag()).toBe(false);
    view.destroy();
  });

  it('still ignores a control inside the host', async () => {
    const done = vi.fn();
    const view = await mount(() =>
      div([div([button('inner', {}, [span('icon')])]).pipe(directive(done))]),
    );
    gesture(view.nativeElement.querySelector('span')!);
    gesture(view.nativeElement.querySelector('button')!);
    expect(done).not.toHaveBeenCalled();
    view.destroy();
  });
});
