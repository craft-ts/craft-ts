import {
  renderCraftComponent,
  type CraftComponentMissingProviders,
} from './testing';
import type { CraftComponent, PropsOf } from './types';
import type { CraftServiceProvider } from '@craft-ts/core';

export type CraftSceneOptions = Readonly<{
  stablePasses?: number;
  maxAutoAdvanceMs?: number;
  advanceTimersByTimeAsync?: (milliseconds: number) => Promise<unknown>;
  pending?: () => readonly string[];
}>;

type SceneRenderOptions<Component, Providers> = {
  props?: PropsOf<Component>;
  providers?: Providers;
};

/**
 * The arguments of {@link renderCraftComponent}, then the scene options: the
 * services the component leaves to provide are refused the same way.
 */
type SceneArgs<Component, Providers> = [
  CraftComponentMissingProviders<Component, Providers>,
] extends [never]
  ? [
      renderOptions?: SceneRenderOptions<Component, Providers>,
      scene?: CraftSceneOptions,
    ]
  : [
      renderOptions: SceneRenderOptions<Component, Providers> & {
        readonly 'services to provide': CraftComponentMissingProviders<
          Component,
          Providers
        >;
      },
      scene?: CraftSceneOptions,
    ];

/** Render and drive a component using its data-craft-name controls. */
export async function craftScene<
  Component extends CraftComponent<object>,
  const Providers extends readonly CraftServiceProvider[] = [],
>(component: Component, ...args: SceneArgs<Component, Providers>) {
  const options: CraftSceneOptions = args[1] ?? {};
  const rendered = await renderCraftComponent(
    component,
    ...([args[0]] as never),
  );
  let disposed = false;
  const assertOpen = () => {
    if (disposed) throw new Error('craftScene has been disposed.');
  };
  const control = (name: string): HTMLElement => {
    assertOpen();
    const escaped = name.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
    const matches = rendered.nativeElement.querySelectorAll<HTMLElement>(
      `[data-craft-name="${escaped}"]`,
    );
    if (matches.length !== 1)
      throw new Error(
        `Expected one control named "${name}", found ${matches.length}.`,
      );
    return matches[0]!;
  };
  const stabilize = async ({
    running = [],
  }: { running?: readonly string[] } = {}) => {
    assertOpen();
    const maxAdvance = options.maxAutoAdvanceMs ?? 5_000;
    const limit = options.stablePasses ?? 10 + Math.ceil(maxAdvance / 50);
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      !Number.isSafeInteger(maxAdvance) ||
      maxAdvance < 0
    )
      throw new RangeError('Invalid craftScene stabilization budget');
    let advanced = 0;
    let previous = '';
    for (let pass = 0; pass < limit; pass += 1) {
      await rendered.flush();
      const current = rendered.nativeElement.innerHTML;
      const pending = (options.pending?.() ?? []).filter(
        (name) => !running.includes(name),
      );
      if (current === previous && pending.length === 0) return;
      previous = current;
      if (
        pending.length > 0 &&
        options.advanceTimersByTimeAsync &&
        advanced < maxAdvance
      ) {
        const step = Math.min(50, maxAdvance - advanced);
        await options.advanceTimersByTimeAsync(step);
        advanced += step;
      }
    }
    const pending = options.pending?.() ?? [];
    throw new Error(
      `craftScene did not stabilize after ${limit} passes${pending.length ? `; pending: ${pending.join(', ')}` : `; virtual time advanced ${advanced}ms`}.`,
    );
  };
  return {
    ...rendered,
    control,
    stabilize,
    async click(name: string, wait?: Parameters<typeof stabilize>[0]) {
      control(name).click();
      await stabilize(wait);
    },
    async type(
      name: string,
      value: string,
      wait?: Parameters<typeof stabilize>[0],
    ) {
      const element = control(name);
      if (
        !(
          element instanceof HTMLInputElement ||
          element instanceof HTMLTextAreaElement
        )
      )
        throw new Error(`Control "${name}" is not a text input.`);
      element.value = value;
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
      await stabilize(wait);
    },
    async advanceTime(milliseconds: number) {
      assertOpen();
      if (!options.advanceTimersByTimeAsync)
        throw new Error(
          'Pass vi.advanceTimersByTimeAsync to enable virtual time.',
        );
      if (!Number.isFinite(milliseconds) || milliseconds < 0)
        throw new RangeError('milliseconds must be non-negative.');
      await options.advanceTimersByTimeAsync(milliseconds);
      await rendered.flush();
    },
    pending() {
      return options.pending?.() ?? [];
    },
    async dispose() {
      if (!disposed) {
        disposed = true;
        await rendered.destroy();
      }
    },
  };
}
