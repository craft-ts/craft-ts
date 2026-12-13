import { renderCraftComponent, type RenderArgs } from './testing';
import type { CraftComponent } from './types';
import type { CraftServiceProvider } from '@craft-ts/core';

export type CraftSceneOptions = Readonly<{
  stablePasses?: number;
  maxAutoAdvanceMs?: number;
  advanceTimersByTimeAsync?: (milliseconds: number) => Promise<unknown>;
  pending?: () => readonly string[];
}>;

/** Render and drive a component using its data-craft-name controls. */
export async function craftScene<
  Component extends CraftComponent<any>,
  const Providers extends readonly CraftServiceProvider[] = [],
>(component: Component, ...args: [...RenderArgs<Component, Providers>, CraftSceneOptions?]) {
  const maybeOptions = args[1] as CraftSceneOptions | undefined;
  const renderArgs = args[0] as RenderArgs<Component, Providers>[0];
  const rendered = await renderCraftComponent(component, renderArgs as never);
  const options = maybeOptions ?? {};
  let disposed = false;
  const assertOpen = () => { if (disposed) throw new Error('craftScene has been disposed.'); };
  const control = (name: string): HTMLElement => {
    assertOpen();
    const escaped = name.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
    const matches = rendered.nativeElement.querySelectorAll<HTMLElement>(`[data-craft-name="${escaped}"]`);
    if (matches.length !== 1) throw new Error(`Expected one control named "${name}", found ${matches.length}.`);
    return matches[0]!;
  };
  const stabilize = async () => {
    assertOpen();
    const limit = options.stablePasses ?? 10;
    const maxAdvance = options.maxAutoAdvanceMs ?? 5_000;
    let advanced = 0;
    let previous = '';
    for (let pass = 0; pass < limit; pass += 1) {
      await rendered.flush();
      const current = rendered.nativeElement.innerHTML;
      if (current === previous && !(options.pending?.().length)) return;
      previous = current;
      if (options.pending?.().length) continue;
      if (options.advanceTimersByTimeAsync && advanced < maxAdvance) {
        const step = Math.min(50, maxAdvance - advanced);
        await options.advanceTimersByTimeAsync(step);
        advanced += step;
      }
    }
    const pending = options.pending?.() ?? [];
    throw new Error(`craftScene did not stabilize after ${limit} passes${pending.length ? `; pending: ${pending.join(', ')}` : `; virtual time advanced ${advanced}ms`}.`);
  };
  return {
    ...rendered,
    control,
    async click(name: string) { control(name).click(); await stabilize(); },
    async type(name: string, value: string) {
      const element = control(name);
      if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) throw new Error(`Control "${name}" is not a text input.`);
      element.value = value;
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
      await stabilize();
    },
    async advanceTime(milliseconds: number) {
      assertOpen();
      if (!options.advanceTimersByTimeAsync) throw new Error('Pass vi.advanceTimersByTimeAsync to enable virtual time.');
      if (!Number.isFinite(milliseconds) || milliseconds < 0) throw new RangeError('milliseconds must be non-negative.');
      await options.advanceTimersByTimeAsync(milliseconds);
      await rendered.flush();
    },
    pending() { return options.pending?.() ?? []; },
    async dispose() { if (!disposed) { disposed = true; await rendered.destroy(); } },
  };
}
