import { ɵcraftAppState } from './host/craft-app-state';
import { signal, type WritableSignal } from './host/craft-compat';

/**
 * Where the outlet publishes a value the running application produced for a
 * route. A compiled route is built once and shared by every application of the
 * process — on a server, by every request: it carries this key, never the
 * value. {@link CRAFT_ROUTE_SINKS} holds the signal behind it.
 */
export interface CraftRouteSink<T = unknown> {
  /** What the signal holds before the first value. */
  readonly initial: T;
}

/**
 * The signal behind a {@link CraftRouteSink} in one application. The routes
 * are compiled once and serve every request of a server: a signal kept on
 * them would show the guard data of one visitor in the page of another.
 */
export const CRAFT_ROUTE_SINKS = ɵcraftAppState('CraftRouteSinks', () => {
  const signals = new WeakMap<CraftRouteSink, WritableSignal<unknown>>();
  return (sink: CraftRouteSink): WritableSignal<unknown> => {
    let value = signals.get(sink);
    if (!value) signals.set(sink, (value = signal(sink.initial)));
    return value;
  };
});
