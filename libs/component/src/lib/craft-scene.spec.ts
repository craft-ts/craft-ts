// @vitest-environment jsdom
import { craftExpose, craftService } from '@craft-ts/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftComponent } from './component';
import { button, input, p } from './hyperscript';
import { craftScene } from './craft-scene';

describe('craftScene', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it('finds and clicks uniquely named controls, and cleans up', async () => {
    const clicked = vi.fn();
    const Counter = craftComponent('sceneCounter', function* () {
      return button({ type: 'button', click: clicked }, 'Add');
    });
    const scene = await craftScene(Counter);
    scene.nativeElement
      .querySelector('button')!
      .setAttribute('data-craft-name', 'increment');
    await scene.click('increment');
    expect(clicked).toHaveBeenCalledOnce();
    await scene.dispose();
    expect(document.body.contains(scene.nativeElement)).toBe(false);
    await expect(scene.click('increment')).rejects.toThrow('disposed');
  });

  it('types into named controls and diagnoses missing or ambiguous names', async () => {
    const Form = craftComponent('sceneForm', function* () {
      return [
        input({ type: 'text' }),
        input({ type: 'text' }),
        input({ type: 'text' }),
      ];
    });
    const scene = await craftScene(Form);
    const controls = scene.nativeElement.querySelectorAll('input');
    controls[0]!.setAttribute('data-craft-name', 'query');
    controls[1]!.setAttribute('data-craft-name', 'duplicate');
    controls[2]!.setAttribute('data-craft-name', 'duplicate');
    await scene.type('query', 'craft');
    expect(scene.control('query')).toHaveProperty('value', 'craft');
    expect(() => scene.control('unknown')).toThrow('found 0');
    expect(() => scene.control('duplicate')).toThrow('found 2');
    await scene.dispose();
  });

  it('advances a pending 1000ms delay until settled, but not when nothing is pending', async () => {
    vi.useFakeTimers();
    const advance = vi.fn(vi.advanceTimersByTimeAsync);
    let pending = ['delay'];
    setTimeout(() => {
      pending = [];
    }, 1_000);
    const scene = await craftScene(
      craftComponent('clockScene', function* () {
        return p('clock');
      }),
      {},
      {
        advanceTimersByTimeAsync: advance,
        maxAutoAdvanceMs: 1_200,

        pending: () => pending,
      },
    );
    await scene.stabilize();
    expect(vi.getTimerCount()).toBe(0);
    expect(advance).toHaveBeenCalled();
    expect(
      advance.mock.calls.reduce((sum, [ms]) => sum + ms, 0),
    ).toBeGreaterThanOrEqual(1_000);
    pending = [];
    advance.mockClear();
    await scene.stabilize();
    expect(advance).not.toHaveBeenCalled();
    await scene.dispose();
  });

  it('returns a stable intermediate state with named pending work and reports pending on instability', async () => {
    let pending = ['save'];
    const scene = await craftScene(
      craftComponent('pendingScene', function* () {
        return p('Saving');
      }),
      {},
      {
        pending: () => pending,
        stablePasses: 3,
      },
    );
    await scene.stabilize({ running: ['save'] });
    expect(scene.pending()).toEqual(['save']);
    pending = [];
    await scene.stabilize();
    pending = ['never-finishes'];
    // Force instability without changing application code through the configured bound.
    const unstable = await craftScene(
      craftComponent('unstableScene', function* () {
        return p('steady');
      }),
      {},
      {
        stablePasses: 3,
        pending: () => pending,
      },
    );
    await expect(unstable.stabilize()).rejects.toThrow('never-finishes');
    await scene.dispose();
    await unstable.dispose();
  });

  it('refuses a scene that leaves a service unprovided, like renderCraftComponent', async () => {
    const { Greeter, provideGreeter } = craftService(
      { name: 'Greeter', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('word', 'hello');
      },
    );
    const Greeting = craftComponent('sceneGreeting', function* () {
      const greeter = yield* Greeter();
      return p(greeter.word);
    });
    await expect(
      // @ts-expect-error - Greeter is not provided: the options name it.
      craftScene(Greeting, {}),
    ).rejects.toThrow();
    const scene = await craftScene(Greeting, {
      providers: [provideGreeter()],
    });
    expect(scene.nativeElement.textContent).toBe('hello');
    await scene.dispose();
  });
});
