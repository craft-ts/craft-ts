// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  craftEffect,
  craftNodeDirective,
  craftSignal,
  DestroyRef,
} from '@craft-ts/core';
import { ɵcraftBatch, ɵinject as inject } from '@craft-ts/core/internal';
import { craftComponent, div, forNode, span } from '../index';
import { renderCraftComponent } from './testing';

afterEach(() => document.body.replaceChildren());

describe('component destruction failures', () => {
  it('releases directive scopes, sibling views and the host after a directive cleanup throws', async () => {
    const failure = new Error('directive cleanup');
    const released = vi.fn();
    const returned = vi.fn();
    const failing = craftNodeDirective('failingCleanup', [], () => {
      inject(DestroyRef).onDestroy(released);
      return () => {
        returned();
        throw failure;
      };
    });
    const sibling = craftNodeDirective('siblingCleanup', [], () => {
      inject(DestroyRef).onDestroy(released);
      return released;
    });
    const view = craftComponent('CleanupView', () =>
      div([span('first').pipe(failing), span('second').pipe(sibling)]),
    );
    const fixture = await renderCraftComponent(view);
    const { destroy } = fixture;
    expect(() => destroy()).toThrow(failure);
    expect(released).toHaveBeenCalledTimes(3);
    expect(fixture.element.isConnected).toBe(false);
    expect(() => destroy()).not.toThrow();
    expect(returned).toHaveBeenCalledOnce();
  });
});

describe('component destroyed while its effect runs', () => {
  it('runs the cleanup of a row effect whose write drops the row', async () => {
    const rows = craftSignal([1]);
    const source = craftSignal(1);
    const written = craftSignal(0);
    const log: string[] = [];
    const Row = craftComponent('EffectDropsRow', function* () {
      yield* craftEffect('write', (onCleanup) => {
        const current = source();
        onCleanup(() => log.push(`cleanup ${current}`));
        // From the second run on, this write drains the queue: the list,
        // queued behind this effect, drops the row before the body ends.
        written.set(current * 10);
        log.push(`end ${current}`);
      });
      return span(() => `${written()}`);
    });
    const Page = craftComponent('EffectDropsRowPage', () =>
      div(
        forNode(
          () => rows(),
          { track: (row) => row },
          () => Row({}),
        ),
      ),
    );
    const fixture = await renderCraftComponent(Page);

    ɵcraftBatch(() => {
      source.set(2);
      rows.set([]);
    });

    expect(log).toEqual(['end 1', 'cleanup 1', 'end 2', 'cleanup 2']);
    fixture.destroy();
    expect(log).toHaveLength(4);
  });
});
