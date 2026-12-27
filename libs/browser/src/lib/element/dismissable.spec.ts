// @vitest-environment jsdom
import { craftComputed, craftSignal } from '@craft-ts/core';
import { ɵsetCraftReplayMode } from '@craft-ts/core/internal';
import {
  button,
  craftComponent,
  div,
  ifNode,
  p,
  provideCraftRootComponent,
  renderCraft,
} from '@craft-ts/component';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { dismissable, type CraftDismissal } from '../../element';
import { startOnFakeBrowser } from './element-harness.fixture';

const outerOpen = craftSignal(true);
const innerOpen = craftSignal(true);
const enabled = craftSignal(true);
const dismissed: string[] = [];

const Menus = craftComponent('Menus', function* () {
  const outer = yield* craftComputed('outer', () => outerOpen());
  const inner = yield* craftComputed('inner', () => innerOpen());
  const outerEnabled = yield* craftComputed('outerEnabled', () => enabled());
  return div([
    button({ id: 'outside' }, 'outside'),
    ifNode(
      outer,
      () =>
        div({ id: 'outer' }, [
          button({ id: 'item' }, 'item'),
          ifNode(
            inner,
            () =>
              div({ id: 'inner' }, [button({ id: 'sub' }, 'sub')]).pipe(
                dismissable({
                  onDismiss: ({ reason }) => dismissed.push(`inner:${reason}`),
                }),
              ),
            () => p('no submenu'),
          ),
        ]).pipe(
          dismissable({
            dismissEnabled: outerEnabled,
            onDismiss: (dismissal) => {
              expectTypeOf(dismissal).toEqualTypeOf<CraftDismissal>();
              dismissed.push(`outer:${dismissal.reason}`);
            },
          }),
        ),
      () => p('closed'),
    ),
  ]);
});

const apps: { destroy(): void }[] = [];
const tick = () => new Promise((resolve) => setTimeout(resolve, 10));
const byId = (id: string) => document.getElementById(id)!;
const pointer = (target: EventTarget, type: string) =>
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true }));
const press = (target: Element) => {
  pointer(target, 'pointerdown');
  pointer(target, 'pointerup');
};
const escape = (init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', {
    key: 'Escape',
    bubbles: true,
    cancelable: true,
    ...init,
  });
  document.body.dispatchEvent(event);
  return event;
};

async function start() {
  const started = startOnFakeBrowser(Menus);
  apps.push(started.app);
  await tick();
  return started;
}

afterEach(() => {
  for (const app of apps.splice(0)) app.destroy();
  ɵsetCraftReplayMode(false);
  outerOpen.set(true);
  innerOpen.set(true);
  enabled.set(true);
  dismissed.length = 0;
  vi.restoreAllMocks();
});

describe('dismissable', () => {
  it('dismisses every layer above the one a press lands in', async () => {
    await start();

    press(byId('sub'));
    expect(dismissed).toEqual([]);
    press(byId('item'));
    expect(dismissed).toEqual(['inner:outside']);
    dismissed.length = 0;
    press(byId('outside'));
    expect(dismissed).toEqual(['inner:outside', 'outer:outside']);
  });

  it('gives Escape to the top layer only, then to the next', async () => {
    await start();

    expect(escape().defaultPrevented).toBe(true);
    expect(dismissed).toEqual(['inner:escape']);

    innerOpen.set(false);
    await vi.waitFor(() => expect(document.getElementById('sub')).toBeNull());
    escape();
    expect(dismissed).toEqual(['inner:escape', 'outer:escape']);
  });

  it('ignores an Escape that is taken, composed or repeated', async () => {
    await start();
    byId('sub').addEventListener('keydown', (event) => event.preventDefault());

    byId('sub').dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    );
    escape({ isComposing: true });
    escape({ repeat: true });

    expect(dismissed).toEqual([]);
  });

  it('decides where the press started, even if that node is removed', async () => {
    await start();
    const item = byId('item');

    pointer(item, 'pointerdown');
    item.remove();
    pointer(document.body, 'pointerup');

    // Inside the outer menu when pressed: only the submenu is dismissed.
    expect(dismissed).toEqual(['inner:outside']);
  });

  it('dismisses nothing when the press is cancelled, as by a scroll', async () => {
    await start();

    pointer(byId('outside'), 'pointerdown');
    pointer(byId('outside'), 'pointercancel');
    pointer(byId('outside'), 'pointerup');

    expect(dismissed).toEqual([]);
  });

  it('listens to the document only while a layer is active', async () => {
    const add = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    const types = (spy: typeof add | typeof remove) =>
      spy.mock.calls
        .map(([type]) => type)
        .filter((type) => /^(pointer|keydown)/.test(type));
    await start();
    expect(types(add)).toHaveLength(4);

    innerOpen.set(false);
    enabled.set(false);
    await vi.waitFor(() => expect(types(remove)).toHaveLength(4));
    press(byId('outside'));
    expect(escape().defaultPrevented).toBe(false);
    expect(dismissed).toEqual([]);

    enabled.set(true);
    await vi.waitFor(() => expect(types(add)).toHaveLength(8));
    escape();
    expect(dismissed).toEqual(['outer:escape']);
  });

  it('keeps a submenu on top of a menu activated after it', async () => {
    enabled.set(false);
    await start();

    enabled.set(true);
    await tick();
    escape();

    expect(dismissed).toEqual(['inner:escape']);
  });

  it('stops listening during a replay session', async () => {
    await start();

    ɵsetCraftReplayMode(true);
    escape();
    press(byId('outside'));

    expect(dismissed).toEqual([]);
  });

  it('listens to nothing on the server', async () => {
    const add = vi.spyOn(document, 'addEventListener');

    await renderCraft({
      config: { providers: [provideCraftRootComponent(Menus)] },
    });
    await tick();

    expect(add.mock.calls.map(([type]) => type)).not.toContain('pointerdown');
  });
});
