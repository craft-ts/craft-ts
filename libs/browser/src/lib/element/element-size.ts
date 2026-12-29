import {
  CRAFT_TEMPORAL_RUNTIME,
  craftNodeDirective,
  DestroyRef,
  type CraftCallbackYields,
  type CraftNodeDirective,
  type CraftNodeDirectiveYieldsCarrier,
  type TemporalTaskHandle,
} from '@craft-ts/core';
import {
  ɵattachWhenLive,
  ɵemit,
  ɵisServer,
  ɵobserverOf,
} from './element-directive';

/** The content box, in CSS pixels. */
export type CraftElementSize = Readonly<{ width: number; height: number }>;

type ResizeObserverConstructor = new (
  callback: (
    entries: readonly Readonly<{ contentRect: CraftElementSize }>[],
  ) => void,
) => Readonly<{
  observe(element: Element): void;
  disconnect(): void;
}>;

/**
 * Calls `onElementSize` with the size of its element, then each time it changes.
 *
 * The handler runs after the measurement, so writing the size back into the page
 * cannot make the observer loop. Only the last size of a burst is delivered, and
 * a size already delivered is not repeated.
 *
 * ```ts
 * div({}).pipe(elementSize({ onElementSize: ({ width }) => width }));
 * ```
 */
export function elementSize<SizeResult>(
  options: Readonly<{
    onElementSize: (size: CraftElementSize, element: Element) => SizeResult;
  }>,
): CraftNodeDirective<Readonly<Record<never, never>>> &
  CraftNodeDirectiveYieldsCarrier<CraftCallbackYields<SizeResult>> {
  return craftNodeDirective('elementSize', [], (context) => {
    if (ɵisServer()) return;
    const { element, injector } = context;
    const Observer = ɵobserverOf<ResizeObserverConstructor>(
      'ResizeObserver',
      element,
    );
    if (!Observer) return;
    const temporal = injector.get(CRAFT_TEMPORAL_RUNTIME);
    const destroyRef = injector.get(DestroyRef);
    let delivered: CraftElementSize | undefined;

    return ɵattachWhenLive(() => {
      let latest: CraftElementSize;
      let task: TemporalTaskHandle | undefined;
      const deliver = () => {
        task = undefined;
        const size = latest;
        if (delivered?.width === size.width && delivered.height === size.height)
          return;
        delivered = size;
        ɵemit(context, 'elementSize', size, options.onElementSize, [
          size,
          element,
        ]);
      };
      const observer = new Observer((entries) => {
        const rect = entries.at(-1)?.contentRect;
        if (!rect) return;
        latest = { width: rect.width, height: rect.height };
        task ??= temporal.schedule(deliver, 0, {
          kind: 'element-size',
          owner: 'elementSize',
          destroyRef,
        });
      });
      observer.observe(element);
      return () => {
        observer.disconnect();
        task?.cancel();
      };
    });
  });
}
