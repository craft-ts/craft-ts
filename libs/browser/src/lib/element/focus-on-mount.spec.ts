// @vitest-environment jsdom
import {
  craftComputed,
  craftSignal,
  type EmptyComponentDependencies,
} from '@craft-ts/core';
import { ɵsetCraftReplayMode } from '@craft-ts/core/internal';
import {
  craftComponent,
  div,
  ifNode,
  input,
  p,
  provideCraftRootComponent,
  renderCraft,
  startCraft,
  type CraftComponent,
} from '@craft-ts/component';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { focusOnMount } from '../../element';

const shown = craftSignal(false);

const Field = craftComponent('FocusField', function* () {
  const visible = yield* craftComputed('visible', () => shown());
  return div([
    input({ id: 'other' }),
    ifNode(
      visible,
      () => input({ id: 'target' }).pipe(focusOnMount),
      () => p('hidden'),
    ),
  ]);
});

const apps: { destroy(): void }[] = [];
const config = (root: CraftComponent<object, EmptyComponentDependencies>) => ({
  providers: [provideCraftRootComponent(root)],
});
const start = () => apps.push(startCraft({ config: config(Field) }));
const tick = () => new Promise((resolve) => setTimeout(resolve, 10));
const byId = (id: string) => document.getElementById(id)!;

beforeEach(() => {
  document.body.innerHTML = '<craft-root></craft-root>';
  shown.set(false);
});

afterEach(() => {
  for (const app of apps.splice(0)) app.destroy();
  ɵsetCraftReplayMode(false);
  vi.restoreAllMocks();
});

describe('focusOnMount', () => {
  it('focuses the element once it appears, even over another focus', async () => {
    start();
    byId('other').focus();

    shown.set(true);

    await vi.waitFor(() => expect(document.activeElement).toBe(byId('target')));
  });

  it('does nothing when the node is gone before it could be focused', async () => {
    start();
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');

    shown.set(true);
    await vi.waitFor(() => expect(byId('target')).not.toBeNull());
    focus.mockClear();
    shown.set(false);
    shown.set(true);
    shown.set(false);
    await tick();

    expect(focus).not.toHaveBeenCalled();
  });

  it('does not focus during a replay session', async () => {
    start();
    ɵsetCraftReplayMode(true);

    shown.set(true);
    await vi.waitFor(() => expect(byId('target')).not.toBeNull());
    await tick();

    expect(document.activeElement).toBe(document.body);
  });

  describe('when a server render is resumed', () => {
    async function serverPage() {
      shown.set(true);
      const { html } = await renderCraft({ config: config(Field) });
      document.body.innerHTML = html;
      return document.querySelector('craft-root')!;
    }
    const resume = (host: Element) =>
      apps.push(startCraft({ config: config(Field), host }));

    it('focuses the element when the person has focused nothing', async () => {
      const host = await serverPage();
      expect(document.activeElement).toBe(document.body);

      resume(host);

      await vi.waitFor(() =>
        expect(document.activeElement).toBe(byId('target')),
      );
    });

    it('leaves a focus the person already took', async () => {
      const host = await serverPage();
      byId('other').focus();

      resume(host);
      await tick();

      expect(document.activeElement).toBe(byId('other'));
    });
  });

  it('focuses nothing on the server', async () => {
    shown.set(true);
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');

    const { rootHtml } = await renderCraft({ config: config(Field) });
    await tick();

    expect(rootHtml).toContain('id="target"');
    expect(focus).not.toHaveBeenCalled();
  });
});
