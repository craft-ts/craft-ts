import {
  assertInCraftContext,
  DestroyRef,
  inject,
  ValueEqualityFn,
} from './host/craft-compat';
import { SignalSource, signalSource } from './signal-source';

export type SourceFromEvent<T> = SignalSource<T> & {
  dispose: () => void;
};

/**
 * Creates a source from DOM events with automatic cleanup on component destruction.
 *
 * This function bridges DOM events with craft-ts's reactive system by:
 * - Converting native DOM events to source emissions
 * - Automatically removing event listeners on component destruction
 * - Supporting optional event payload transformation
 * - Providing manual disposal capability
 * - Enabling event-driven query/mutation triggering
 *
 * @remarks
 * **Automatic Cleanup:**
 * - Event listeners are automatically removed when the injection context is destroyed
 * - Uses Craft `DestroyRef` for lifecycle management
 * - Manual cleanup available via `dispose()` method
 * - Prevents memory leaks from dangling event listeners
 *
 * **Use Cases:**
 * - **User interactions**: Click, input, scroll, keyboard events
 * - **Window events**: Resize, scroll, focus, online/offline
 * - **Document events**: Visibility changes, custom events
 * - **Media events**: Video/audio play, pause, ended
 * - **Form events**: Submit, change, input
 * - **Custom events**: Application-specific DOM events
 *
 * **Event Transformation:**
 * - Without `computedValue`: Emits the raw event object
 * - With `computedValue`: Transforms event before emission
 * - Useful for extracting specific event properties
 * - Reduces payload size and improves type safety
 *
 * **Integration with Stores:**
 * - Use source in queries/mutations via `afterRecomputation()`
 * - Trigger async operations on DOM events
 * - Coordinate multiple components via event sources
 *
 * **Injection Context:**
 * - Must be called within a Craft injection context
 * - Typically called in component constructor or class fields
 * - Uses `assertInCraftContext()` for safety
 *
 * @template T - The type of the event object
 * @template ComputedValue - The type after optional transformation
 *
 * @param target - The DOM element or event target to listen to.
 *   Can be any EventTarget (HTMLElement, Window, Document, etc.)
 *
 * @param eventName - The name of the event to listen for.
 *   Standard DOM event names: 'click', 'input', 'scroll', etc.
 *
 * @param options - Optional configuration:
 *   - `event`: Event listener options (capture, passive, once, etc.)
 *   - `computedValue`: Function to transform event before emission
 *   - `source`: Source options (equal)
 *
 * @returns A source that emits on DOM events with:
 *   - All standard source capabilities (set, preserveLastValue)
 *   - `dispose()`: Method to manually remove event listener
 *   - Automatic cleanup on component destruction
 *
 * @example
 * Basic click event source
 * ```ts
 * export const Clicker = craftComponent(
 *   'Clicker',
 *   { providers: [provideClickTrackerStore()] },
 *   function* () {
 *     // The mutation runs on every click on the tracked element.
 *     yield* ClickTrackerStore();
 *     return button({ id: 'clicker' }, 'Click me');
 *   },
 * );
 *
 * const { ClickTrackerStore, provideClickTrackerStore } = craftService(
 *   { name: 'ClickTrackerStore', providedIn: 'toProvide' },
 *   function* () {
 *     const clickSource = sourceFromEvent<MouseEvent>(document, 'click');
 *
 *     const trackClick = yield* mutation({
 *       method: afterRecomputation(clickSource, (event) => ({
 *         x: event.clientX,
 *         y: event.clientY,
 *       })),
 *       loader: async ({ params }) => {
 *         await fetch('/api/track-click', {
 *           method: 'POST',
 *           body: JSON.stringify(params),
 *         });
 *         return { tracked: true };
 *       },
 *     });
 *
 *     return { clickSource, trackClick };
 *   },
 * );
 * ```
 *
 * @example
 * Window scroll event with transformation
 * ```ts
 * export const InfiniteScroll = craftComponent(
 *   'InfiniteScroll',
 *   { providers: [provideInfiniteScrollStore()] },
 *   function* () {
 *     yield* InfiniteScrollStore();
 *     return div('...');
 *   },
 * );
 *
 * const { InfiniteScrollStore, provideInfiniteScrollStore } = craftService(
 *   { name: 'InfiniteScrollStore', providedIn: 'toProvide' },
 *   function* () {
 *     const scrollSource = sourceFromEvent(window, 'scroll', {
 *       computedValue: () => ({
 *         scrollY: window.scrollY,
 *         scrollHeight: document.documentElement.scrollHeight,
 *         clientHeight: window.innerHeight,
 *       }),
 *       event: { passive: true }, // Optimize performance
 *     });
 *
 *     const checkLoadMore = yield* asyncProcess({
 *       method: afterRecomputation(scrollSource, (data) => data),
 *       loader: async ({ params }) => {
 *         const { scrollY, scrollHeight, clientHeight } = params;
 *         const nearBottom = scrollY + clientHeight >= scrollHeight - 100;
 *
 *         if (nearBottom) {
 *           // Load more data
 *           const response = await fetch('/api/load-more');
 *           return response.json();
 *         }
 *         return null;
 *       },
 *     });
 *
 *     return { scrollSource, checkLoadMore };
 *   },
 * );
 * ```
 *
 * @example
 * Form input event for real-time validation
 * ```ts
 * export const Search = craftComponent(
 *   'Search',
 *   { providers: [provideSearchStore()] },
 *   function* () {
 *     // The query runs on every input event.
 *     yield* SearchStore();
 *     return input({ type: 'text', placeholder: 'Search...' });
 *   },
 * );
 *
 * const { SearchStore, provideSearchStore } = craftService(
 *   { name: 'SearchStore', providedIn: 'toProvide' },
 *   function* () {
 *     const inputSource = sourceFromEvent(document, 'input', {
 *       computedValue: (event: Event) => {
 *         const target = event.target as HTMLInputElement;
 *         return target.value;
 *       },
 *     });
 *
 *     const results = yield* query({
 *       method: afterRecomputation(inputSource, (term) => term),
 *       loader: async ({ params }) => {
 *         if (params.length < 3) return [];
 *
 *         const response = await fetch(`/api/search?q=${params}`);
 *         return response.json();
 *       },
 *     });
 *
 *     return { inputSource, results };
 *   },
 * );
 * ```
 *
 * @example
 * Window resize event updating a state
 * ```ts
 * const resizeSource = sourceFromEvent(window, 'resize', {
 *   computedValue: () => ({
 *     width: window.innerWidth,
 *     height: window.innerHeight,
 *   }),
 * });
 *
 * const dimensions = craftUse(state(
 *   'dimensions',
 *   { width: window.innerWidth, height: window.innerHeight },
 *   function* ({ set }) {
 *     // State updates automatically whenever resizeSource emits
 *     afterRecomputation(resizeSource, (data) => {
 *       set(data);
 *     });
 *   },
 * ));
 * ```
 *
 * @example
 * Custom DOM event
 * ```ts
 * export const CustomEvents = craftComponent(
 *   'CustomEvents',
 *   { providers: [provideCustomEventsStore()] },
 *   function* () {
 *     yield* CustomEventsStore();
 *     return button(
 *       {
 *         type: 'button',
 *         click: (event: MouseEvent) =>
 *           event.currentTarget?.dispatchEvent(
 *             new CustomEvent('custom-event', {
 *               bubbles: true,
 *               detail: { data: 'Hello from custom event' },
 *             }),
 *           ),
 *       },
 *       'Send',
 *     );
 *   },
 * );
 *
 * const { CustomEventsStore, provideCustomEventsStore } = craftService(
 *   { name: 'CustomEventsStore', providedIn: 'toProvide' },
 *   function* () {
 *     const customEventSource = sourceFromEvent<CustomEvent<{ data: string }>>(
 *       document,
 *       'custom-event',
 *       {
 *         computedValue: (event) => event.detail.data,
 *       },
 *     );
 *
 *     const handleCustomEvent = yield* asyncProcess({
 *       method: afterRecomputation(customEventSource, (data) => data),
 *       loader: async ({ params }) => {
 *         console.log('Custom event data:', params);
 *         return { processed: true };
 *       },
 *     });
 *
 *     return { customEventSource, handleCustomEvent };
 *   },
 * );
 * ```
 *
 * @example
 * Manual disposal for dynamic elements
 * ```ts
 * let clickSource: SourceFromEvent<MouseEvent> | undefined;
 *
 * function attachListener(element: HTMLElement) {
 *   // Remove the previous listener, if any, then attach to the new element.
 *   clickSource?.dispose();
 *   clickSource = sourceFromEvent<MouseEvent>(element, 'click');
 * }
 *
 * function detachListener() {
 *   // Remove the listener before its owner is destroyed.
 *   clickSource?.dispose();
 *   clickSource = undefined;
 * }
 * ```
 *
 * @example
 * Multiple event sources for keyboard shortcuts
 * ```ts
 * export const Shortcuts = craftComponent(
 *   'Shortcuts',
 *   { providers: [provideShortcutsStore()] },
 *   function* () {
 *     yield* ShortcutsStore();
 *     return div('...');
 *   },
 * );
 *
 * const { ShortcutsStore, provideShortcutsStore } = craftService(
 *   { name: 'ShortcutsStore', providedIn: 'toProvide' },
 *   function* () {
 *     const keydownSource = sourceFromEvent(document, 'keydown', {
 *       computedValue: (event: KeyboardEvent) => ({
 *         key: event.key,
 *         ctrlKey: event.ctrlKey,
 *         shiftKey: event.shiftKey,
 *         altKey: event.altKey,
 *       }),
 *     });
 *
 *     const handleShortcut = yield* asyncProcess({
 *       method: afterRecomputation(keydownSource, (data) => data),
 *       loader: async ({ params }) => {
 *         // Handle Ctrl+S
 *         if (params.ctrlKey && params.key === 's') {
 *           // Save action
 *           return { action: 'save' };
 *         }
 *         // Handle Ctrl+Z
 *         if (params.ctrlKey && params.key === 'z') {
 *           // Undo action
 *           return { action: 'undo' };
 *         }
 *         return null;
 *       },
 *     });
 *
 *     return { keydownSource, handleShortcut };
 *   },
 * );
 * ```
 */
export function sourceFromEvent<T>(
  target: EventTarget,
  eventName: string,
  options?: {
    event?: boolean | AddEventListenerOptions;
    computedValue?: never;
    source: {
      equal?: ValueEqualityFn<NoInfer<T> | undefined>;
    };
  },
): SourceFromEvent<T>;
export function sourceFromEvent<T, ComputedValue>(
  target: EventTarget,
  eventName: string,
  options?: {
    event?: boolean | AddEventListenerOptions;
    computedValue: (event: T) => ComputedValue;
    source?: {
      equal?: ValueEqualityFn<NoInfer<T> | undefined>;
    };
  },
): SourceFromEvent<ComputedValue>;
export function sourceFromEvent(
  target: EventTarget,
  eventName: string,
  options?: {
    event?: boolean | AddEventListenerOptions;
    computedValue?: (event: Event) => unknown;
    source?: {
      equal?: ValueEqualityFn<NoInfer<unknown> | undefined>;
    };
  },
): SourceFromEvent<unknown> {
  assertInCraftContext(sourceFromEvent);
  const eventSignalSource = signalSource<unknown>(eventName, options?.source);

  const listener = (event: Event) => {
    if (options?.computedValue) {
      const computed = options.computedValue(event);
      eventSignalSource.set(computed);
      return;
    }
    eventSignalSource.set(event);
  };

  target.addEventListener(eventName, listener, options?.event);

  const destroyRef = inject(DestroyRef);

  const dispose = () => {
    target.removeEventListener(eventName, listener, options?.event);
  };

  destroyRef.onDestroy(() => {
    dispose();
  });

  return Object.assign(eventSignalSource, {
    dispose,
  });
}
