import { CraftInjector } from './host/craft-compat';
import { describe, expect, it, vi } from 'vitest';
import { executeGeneratorCompatibleFactoryAsync } from './craft-program-runtime';
import { craftUse } from './craft-use';
import { FN_WRAP_OBSERVER, FN_WRAPPER } from './fn-wrapper';
import {
  craftSleep,
  CraftTemporalRuntime,
  activateCraftTemporalRuntime,
  CRAFT_TEMPORAL_RUNTIME,
  exponentialTemporalSchedule,
  fixedTemporalSchedule,
  provideCraftTemporalRuntime,
  RealCraftTemporalRuntime,
  SuspendableCraftTemporalRuntime,
  sequenceTemporalSchedule,
  withCraftTimeout,
  VirtualCraftTemporalRuntime,
  ɵCraftReplayTemporalRuntime,
} from './temporal-runtime';

describe('VirtualCraftTemporalRuntime', () => {
  it('freezes pending deadlines while paused and resumes with the remaining delay', async () => {
    vi.useFakeTimers();
    try {
      const runtime = new SuspendableCraftTemporalRuntime();
      let ran = false;
      runtime.schedule(
        () => {
          ran = true;
        },
        100,
        { owner: 'resume' },
      );
      await vi.advanceTimersByTimeAsync(30);
      expect(runtime.pause()).toBe(true);
      await vi.advanceTimersByTimeAsync(500);
      expect(ran).toBe(false);
      expect(runtime.pendingTasks('resume')).toHaveLength(1);
      expect(runtime.resume()).toBe(true);
      await vi.advanceTimersByTimeAsync(69);
      expect(ran).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(ran).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('provides a cached real runtime when no runtime override is configured', () => {
    const injector = CraftInjector.create({ providers: [] });

    const runtime = injector.get(CRAFT_TEMPORAL_RUNTIME);

    expect(runtime).toBeInstanceOf(RealCraftTemporalRuntime);
    expect(injector.get(CRAFT_TEMPORAL_RUNTIME)).toBe(runtime);
  });

  it('routes previously captured real Craft runtimes through the active replay clock', async () => {
    const capturedRuntime = new RealCraftTemporalRuntime();
    const replayClock = new VirtualCraftTemporalRuntime(100);
    const restore = activateCraftTemporalRuntime(replayClock);
    let ran = false;
    capturedRuntime.schedule(() => {
      ran = true;
    }, 20);
    await replayClock.advanceBy(19);
    expect(ran).toBe(false);
    await replayClock.advanceBy(1);
    expect(ran).toBe(true);
    restore();
  });

  it('samples civil and monotonic time through generator helpers', async () => {
    const clock = new VirtualCraftTemporalRuntime(250, { dateOrigin: 1_000 });
    const restore = activateCraftTemporalRuntime(clock);
    try {
      expect(craftUse(CraftTemporalRuntime.dateNow())).toBe(1_000);
      expect(craftUse(CraftTemporalRuntime.now())).toBe(250);
    } finally {
      restore();
    }
  });

  it('reads civil time from a date origin, apart from the virtual time it advances', async () => {
    const clock = new VirtualCraftTemporalRuntime(250, {
      dateOrigin: 1_794_289_980_000,
    });
    expect([clock.now(), clock.dateNow()]).toEqual([250, 1_794_289_980_000]);
    await clock.advanceBy(1_000);
    expect([clock.now(), clock.dateNow()]).toEqual([1_250, 1_794_289_981_000]);
    clock.reset(250);
    expect(clock.dateNow()).toBe(1_794_289_980_000);
    // Without an origin, civil time is the virtual time.
    expect(new VirtualCraftTemporalRuntime(42).dateNow()).toBe(42);
  });

  it('executes tasks by deadline and creation order', async () => {
    const clock = new VirtualCraftTemporalRuntime();
    const events: string[] = [];

    clock.schedule(() => events.push('second'), 20, { kind: 'test' });
    clock.schedule(() => events.push('first'), 10, { kind: 'test' });
    clock.schedule(() => events.push('same-deadline'), 10, { kind: 'test' });

    expect(clock.pendingTasks()).toMatchObject([
      { dueAt: 10, id: 2 },
      { dueAt: 10, id: 3 },
      { dueAt: 20, id: 1 },
    ]);

    await clock.advanceBy(10);
    expect(events).toEqual(['first', 'same-deadline']);
    expect(clock.now()).toBe(10);

    await clock.advanceToNextTask();
    expect(events).toEqual(['first', 'same-deadline', 'second']);
    expect(clock.pendingTasks()).toEqual([]);
  });

  it('cancels a task idempotently and filters by owner', () => {
    const clock = new VirtualCraftTemporalRuntime();
    const callback = () => undefined;
    const owned = clock.schedule(callback, 10, { owner: 'component' });
    clock.schedule(callback, 10, { owner: 'service' });

    expect(clock.pendingTasks('component')).toHaveLength(1);
    expect(owned.cancel()).toBe(true);
    expect(owned.cancel()).toBe(false);
    expect(clock.pendingTasks('component')).toEqual([]);
    expect(clock.pendingTasks()).toHaveLength(1);
  });

  it('runs newly scheduled tasks at the same virtual time', async () => {
    const clock = new VirtualCraftTemporalRuntime();
    const events: string[] = [];

    clock.schedule(() => {
      events.push('parent');
      clock.schedule(() => events.push('child'), 0);
    }, 5);

    await clock.advanceBy(5);
    expect(events).toEqual(['parent', 'child']);
    expect(clock.pendingTasks()).toEqual([]);
  });

  it('runs a sleep request through the async Craft driver', async () => {
    const clock = new VirtualCraftTemporalRuntime();
    const injector = CraftInjector.create({
      providers: [
        provideCraftTemporalRuntime(clock),
        { provide: FN_WRAPPER, useValue: [] },
        { provide: FN_WRAP_OBSERVER, useValue: [] },
      ],
    });
    const events: string[] = [];

    const result = executeGeneratorCompatibleFactoryAsync({
      factory: function* () {
        events.push('started');
        yield* craftSleep(100, { owner: 'test-program' });
        events.push('resumed');
        return 42;
      },
      thisArg: undefined,
      getInjector: () => injector,
      args: [],
      invalidYieldErrorMessage: 'invalid',
    });

    await Promise.resolve();
    expect(events).toEqual(['started']);
    expect(clock.pendingTasks('test-program')).toMatchObject([
      { dueAt: 100, kind: 'sleep', owner: 'test-program' },
    ]);

    await clock.advanceBy(99);
    expect(events).toEqual(['started']);

    await clock.advanceBy(1);
    await expect(result).resolves.toMatchObject({ kind: 'done', value: 42 });
    expect(events).toEqual(['started', 'resumed']);
  });

  it('aborts a pending craftSleep when the program signal is aborted', async () => {
    const clock = new VirtualCraftTemporalRuntime();
    const abortController = new AbortController();
    const injector = CraftInjector.create({
      providers: [
        provideCraftTemporalRuntime(clock),
        { provide: FN_WRAPPER, useValue: [] },
        { provide: FN_WRAP_OBSERVER, useValue: [] },
      ],
    });
    const events: string[] = [];

    const result = executeGeneratorCompatibleFactoryAsync({
      factory: function* () {
        events.push('started');
        yield* craftSleep(100, { owner: 'query' });
        events.push('resumed');
        return 42;
      },
      thisArg: undefined,
      getInjector: () => injector,
      args: [],
      invalidYieldErrorMessage: 'invalid',
      abortSignal: abortController.signal,
    });

    await Promise.resolve();
    expect(clock.pendingTasks('query')).toHaveLength(1);

    abortController.abort();

    await expect(result).rejects.toMatchObject({
      name: 'TemporalCancelledError',
    });
    expect(events).toEqual(['started']);
    expect(clock.pendingTasks()).toEqual([]);
  });

  it('rejects a pending sleep when the runtime is reset', async () => {
    const clock = new VirtualCraftTemporalRuntime();
    const pending = clock.sleep(100);

    clock.reset();

    await expect(pending).rejects.toMatchObject({
      name: 'TemporalCancelledError',
    });
  });
});

describe('Craft temporal schedules', () => {
  it('computes fixed and exponential retry delays', () => {
    const fixed = fixedTemporalSchedule(25, { maxAttempts: 2 });
    expect(fixed.next({ attempt: 1, elapsedMs: 0 })).toEqual({
      done: false,
      delayMs: 25,
    });
    expect(fixed.next({ attempt: 3, elapsedMs: 50 })).toEqual({ done: true });

    expect(
      fixedTemporalSchedule(5).next({ attempt: 100, elapsedMs: 0 }),
    ).toEqual({
      done: false,
      delayMs: 5,
    });

    const exponential = exponentialTemporalSchedule(10, { maxAttempts: 3 });
    expect(
      [1, 2, 3].map((attempt) => exponential.next({ attempt, elapsedMs: 0 })),
    ).toEqual([
      { done: false, delayMs: 10 },
      { done: false, delayMs: 20 },
      { done: false, delayMs: 40 },
    ]);
  });

  it('stops a sequence schedule after its declared delays', () => {
    const schedule = sequenceTemporalSchedule([0, 50]);
    expect(schedule.next({ attempt: 1, elapsedMs: 0 })).toEqual({
      done: false,
      delayMs: 0,
    });
    expect(schedule.next({ attempt: 2, elapsedMs: 0 })).toEqual({
      done: false,
      delayMs: 50,
    });
    expect(schedule.next({ attempt: 3, elapsedMs: 50 })).toEqual({
      done: true,
    });
  });
});

describe('withCraftTimeout', () => {
  it('cancels the timeout when the operation resolves first', async () => {
    const clock = new VirtualCraftTemporalRuntime();
    const result = withCraftTimeout(Promise.resolve('ok'), 100, {
      runtime: clock,
      owner: 'operation',
    });

    await expect(result).resolves.toBe('ok');
    expect(clock.pendingTasks()).toEqual([]);
  });

  it('rejects when the virtual deadline is reached', async () => {
    const clock = new VirtualCraftTemporalRuntime();
    const result = withCraftTimeout(new Promise(() => undefined), 50, {
      runtime: clock,
      owner: 'operation',
    });

    await clock.advanceBy(50);
    await expect(result).rejects.toMatchObject({
      name: 'CraftTimeoutError',
      timeoutMs: 50,
    });
    expect(clock.pendingTasks()).toEqual([]);
  });
});

describe('ɵCraftReplayTemporalRuntime', () => {
  it('moves the clock and the pending deadlines to the recorded mount instant', async () => {
    const clock = new ɵCraftReplayTemporalRuntime(0);
    const fired: number[] = [];
    clock.schedule(() => fired.push(clock.now()), 700);

    clock.rebase(339, 1_000_000);

    expect(clock.now()).toBe(339);
    expect(clock.dateNow()).toBe(1_000_000);
    expect(clock.pendingTasks().map((task) => task.dueAt)).toEqual([1039]);
    await clock.advanceTo(1038);
    expect(fired).toEqual([]);
    await clock.advanceTo(1039);
    expect(fired).toEqual([1039]);
    expect(clock.dateNow()).toBe(1_000_700);
  });

  it('reads civil time as the virtual time when the recording has none', () => {
    const clock = new ɵCraftReplayTemporalRuntime(0, { dateOrigin: 5_000 });
    expect(clock.dateNow()).toBe(5_000);

    clock.rebase(339);

    expect(clock.dateNow()).toBe(339);
  });

  it('keeps cancellation and execution order across a rebase', async () => {
    const clock = new ɵCraftReplayTemporalRuntime(0);
    const fired: string[] = [];
    clock.schedule(() => fired.push('late'), 20);
    const cancelled = clock.schedule(() => fired.push('cancelled'), 5);
    clock.schedule(() => fired.push('first'), 10);
    clock.schedule(() => fired.push('second'), 10);

    clock.rebase(1_000);
    cancelled.cancel();
    await clock.advanceTo(1_020);

    expect(fired).toEqual(['first', 'second', 'late']);
  });

  it('runs the remaining tasks in real time once released', async () => {
    vi.useFakeTimers();
    try {
      const clock = new ɵCraftReplayTemporalRuntime(0);
      let ran = 0;
      let cancelledRan = false;
      clock.schedule(() => ran++, 700);
      const cancelled = clock.schedule(() => (cancelledRan = true), 800);
      clock.rebase(339);
      await clock.advanceTo(539);

      clock.release();
      await vi.advanceTimersByTimeAsync(499);
      expect(ran).toBe(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(ran).toBe(1);
      expect(clock.now()).toBe(1039);

      cancelled.cancel();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(cancelledRan).toBe(false);
      expect(clock.pendingTasks()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('behaves as a real clock for work scheduled after its release', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(2_000_000);
      const clock = new ɵCraftReplayTemporalRuntime(0);
      clock.release();

      let slept = false;
      void clock.sleep(50).then(() => (slept = true));
      expect(clock.dateNow()).toBe(2_000_000);
      // A replay that stopped may still ask to advance: nothing runs early.
      await clock.advanceTo(10_000);
      expect(await clock.advanceToNextTask()).toBe(false);
      expect(slept).toBe(false);
      await vi.advanceTimersByTimeAsync(50);
      expect(slept).toBe(true);

      const next = new VirtualCraftTemporalRuntime(42);
      const restore = activateCraftTemporalRuntime(next);
      try {
        expect(clock.now()).toBe(42);
        clock.schedule(() => undefined, 5);
        expect(next.pendingTasks()).toHaveLength(1);
      } finally {
        restore();
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
