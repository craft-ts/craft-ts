import { craftSignal, craftUse, query } from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { Data, Effect } from 'effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  asyncProcessEffect,
  effectLoader,
  mutationEffect,
  queryEffect,
} from './effect-adapter';
import { installCraftEffectBridge, runEffect } from './run-effect';

// What an Effect loader still executes once aborted: the facts behind the
// `queryEffect` half of the `no-dead-abort-check-in-query-loader` ESLint rule.

let dispose: () => void;

beforeEach(() => {
  dispose = installCraftEffectBridge();
});

afterEach(() => {
  dispose();
  CraftTestBed.resetTestingModule();
});

const macrotask = () => new Promise((resolve) => setTimeout(resolve));

function tracedEffect() {
  const steps: string[] = [];
  const requests: ((value: string) => void)[] = [];
  const load = () =>
    Effect.gen(function* () {
      const request = new Promise<string>((done) => requests.push(done));
      try {
        const id = yield* Effect.promise(() => request);
        steps.push('after yield*');
        return { id };
      } finally {
        steps.push('finally');
      }
    }).pipe(Effect.ensuring(Effect.sync(() => steps.push('Effect.ensuring'))));

  /** Waits for the load to start, destroys its owner, then settles it. */
  async function abortInFlight() {
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    CraftTestBed.resetTestingModule();
    requests[0]('late');
    await macrotask();
    return steps;
  }

  return { load, abortInFlight };
}

describe('an aborted query interrupts its Effect', () => {
  it.each([
    [
      'queryEffect',
      (load: ReturnType<typeof tracedEffect>['load']) =>
        craftUse(
          queryEffect('adapted', { params: () => true, loader: () => load() }),
        ),
    ],
    [
      'query with effectLoader',
      (load: ReturnType<typeof tracedEffect>['load']) =>
        craftUse(
          query('composed', {
            params: () => true,
            loader: effectLoader(() => load()),
          }),
        ),
    ],
    [
      'query with yield* runEffect',
      (load: ReturnType<typeof tracedEffect>['load']) =>
        craftUse(
          query('yielded', {
            params: () => true,
            loader: function* () {
              return yield* runEffect(load());
            },
          }),
        ),
    ],
  ])('%s: only Effect finalizers run', async (_, declare) => {
    const { load, abortInFlight } = tracedEffect();
    CraftTestBed.runInCraftContext(() => declare(load));

    expect(await abortInFlight()).toEqual(['Effect.ensuring']);
  });
});

it('acquireUseRelease releases what arrives after the query is aborted', async () => {
  const released: string[] = [];
  const requests: ((value: string) => void)[] = [];
  CraftTestBed.runInCraftContext(() =>
    craftUse(
      queryEffect('held', {
        params: () => true,
        loader: () =>
          Effect.acquireUseRelease(
            Effect.promise(
              () => new Promise<string>((done) => requests.push(done)),
            ),
            (id) => Effect.succeed({ id }),
            (id) => Effect.sync(() => released.push(id)),
          ),
      }),
    ),
  );
  await vi.waitFor(() => expect(requests).toHaveLength(1));

  CraftTestBed.resetTestingModule();
  requests[0]('late');
  await macrotask();

  expect(released).toEqual(['late']);
});

describe('an aborted mutation or asyncProcess keeps its Effect running', () => {
  it.each([
    [
      'mutationEffect',
      (load: ReturnType<typeof tracedEffect>['load']) => {
        const ref = craftUse(
          mutationEffect('adaptedSave', {
            method: (id: string) => id,
            loader: () => load(),
          }),
        );
        craftUse(ref.mutate('id'));
      },
    ],
    [
      'asyncProcessEffect',
      (load: ReturnType<typeof tracedEffect>['load']) => {
        const ref = craftUse(
          asyncProcessEffect('adaptedRun', {
            method: (id: string) => id,
            loader: () => load(),
          }),
        );
        craftUse(ref.method('id'));
      },
    ],
  ])('%s: the generator finishes', async (_, declare) => {
    const { load, abortInFlight } = tracedEffect();
    CraftTestBed.runInCraftContext(() => declare(load));

    expect(await abortInFlight()).toEqual([
      'after yield*',
      'finally',
      'Effect.ensuring',
    ]);
  });
});

// Not an abort: the other way a loader frame is currently left behind. The pump
// short-circuits without going back into the generator. Pinned so that the
// guide, which says so, is revisited when the runtime changes.
describe('an Effect failure abandons the frame that yielded it', () => {
  class Refused extends Data.TaggedError('Refused')<object> {}

  it.each([
    ['typed failure', Effect.fail(new Refused())],
    ['defect', Effect.die(new Error('boom'))],
  ])('%s: neither catch nor finally runs', async (_, failing) => {
    const steps: string[] = [];
    const params = craftSignal('first');
    const ref = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query('failing', {
          params,
          loader: function* () {
            try {
              return yield* runEffect(failing);
            } catch (error) {
              steps.push('catch');
              throw error;
            } finally {
              steps.push('finally');
            }
          },
        }),
      ),
    );

    await vi.waitFor(() => expect(craftUse(ref.status())).toBe('exception'));
    expect(steps).toEqual([]);
  });
});
