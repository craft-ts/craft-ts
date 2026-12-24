import { ɵsetCraftTestMounter } from '@craft-ts/core/internal';
import { mountCraftComponent } from './bridge';

// TODO: add a dynamic route recovery host that uses the failing route's injector.
// Until then core's fallback is null: a failed lazy load reports through
// CraftRouteLoadError and renders nothing, rather than throwing.

// Lets CraftTestBed.createComponent(...) mount a Craft component: only this package
// owns the renderer. For tests only: this module is loaded for its side effect, so
// a bundler drops it from an application (`sideEffects: false`).
ɵsetCraftTestMounter((component, host, injector) => {
  const mounted = mountCraftComponent(component as never, host, injector);
  return {
    instance: mounted,
    destroy: () => mounted.destroy(),
  };
});
