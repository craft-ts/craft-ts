// @vitest-environment jsdom
import { mountCraftComponent } from '@craft-ts/component';
import { CraftTestBed } from '@craft-ts/core/testing';
import { installCraftEffectBridge, provideLayer } from '@craft-ts/effect';
import { Cause, Effect } from 'effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EffectPlaygroundComponent from './effect-playground';
import {
  TodoNotFound,
  TodoStore,
  TodoStoreLive,
} from './effect-playground-domain';

describe('demo: Effect playground', () => {
  let disposeBridge: () => void;

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    document.body.replaceChildren();
    disposeBridge = installCraftEffectBridge();
  });

  afterEach(() => {
    disposeBridge();
    CraftTestBed.resetTestingModule();
  });

  it('loads and adds a todo through Effect resources', async () => {
    const element = document.createElement('div');
    document.body.append(element);
    const injector = CraftTestBed.rootInjector.createChild([
      provideLayer(TodoStoreLive),
    ]);
    const mounted = mountCraftComponent(
      EffectPlaygroundComponent,
      element,
      injector,
    );
    CraftTestBed.tick();

    await vi.waitFor(() => {
      expect(element.textContent).toContain('Learn @craft-ts/effect');
    });

    const title = element.querySelector<HTMLInputElement>(
      '[data-craft-name="title"]',
    );
    const add = element.querySelector<HTMLButtonElement>(
      '[data-craft-name="add"]',
    );
    expect(title).not.toBeNull();
    expect(add).not.toBeNull();

    title!.value = 'Try mutationEffect';
    title!.dispatchEvent(new Event('input', { bubbles: true }));
    CraftTestBed.tick();
    add!.click();
    CraftTestBed.tick();

    await vi.waitFor(() => {
      expect(element.textContent).toContain('Try mutationEffect');
    });

    mounted.destroy();
    injector.destroy();
  });

  it('toggles a todo, then deletes it', async () => {
    const element = document.createElement('div');
    document.body.append(element);
    const injector = CraftTestBed.rootInjector.createChild([
      provideLayer(TodoStoreLive),
    ]);
    const mounted = mountCraftComponent(
      EffectPlaygroundComponent,
      element,
      injector,
    );
    CraftTestBed.tick();
    const control = (label: string) =>
      vi.waitFor(() => {
        const found = element.querySelector<HTMLButtonElement>(
          `button[aria-label="${label}"]:not([disabled])`,
        );
        expect(found).not.toBeNull();
        return found!;
      });
    const titleOf = (text: string) =>
      [...element.querySelectorAll('[data-exampleTodo], span')].find(
        (node) => node.textContent === text,
      );

    (await control('Toggle Learn @craft-ts/effect')).click();
    CraftTestBed.tick();
    await vi.waitFor(() => {
      expect(
        titleOf('Learn @craft-ts/effect')?.getAttribute('data-exampleTodo'),
      ).toBe('done');
    });

    (await control('Delete Learn @craft-ts/effect')).click();
    CraftTestBed.tick();
    await vi.waitFor(() => {
      expect(element.textContent).not.toContain('Learn @craft-ts/effect');
      expect(element.textContent).toContain('Share it on StackBlitz');
    });

    mounted.destroy();
    injector.destroy();
  });

  it('returns TodoNotFound without deleting another todo', async () => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const todoStore = yield* TodoStore;
        const before = yield* todoStore.list;
        const removal = yield* Effect.exit(todoStore.remove(999));
        const after = yield* todoStore.list;
        return { after, before, removal };
      }).pipe(Effect.provide(TodoStoreLive)),
    );

    expect(result.removal._tag).toBe('Failure');
    if (result.removal._tag !== 'Failure') return;
    const reason = result.removal.cause.reasons[0];
    expect(reason).toBeDefined();
    if (!reason || !Cause.isFailReason(reason)) return;
    expect(reason.error).toBeInstanceOf(TodoNotFound);
    expect(reason.error.id).toBe(999);
    expect(result.after).toEqual(result.before);
  });
});
