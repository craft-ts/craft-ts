import {
  CraftInjector,
  DestroyRef,
  inject,
  runInCraftContext,
} from './host/craft-compat';
import { craftComputed, craftSignal } from './host/craft-signal';
import {
  BrowserNavigator,
  BrowserNavigatorService,
  BrowserWindow,
  BrowserWindowService,
} from './browser-boundaries';
import type { GetServiceYields } from './craft-service';
import { craftUse } from './craft-use';
import type { Signal, WritableSignal } from './host/craft-compat';
import type { YieldableReactiveSignal } from './reactive-read';
import { ɵinjectCraftPlatform } from './craft-platform';
import {
  ɵexposeInsertionRecord,
  type ExposeRequestsOf,
} from './insertion-expose-record';
import { ɵholdResourceAttempts } from './resource-attempt-events';
import type {
  ResourceAttemptEvents,
  ResourceAttemptIntent,
} from './resource-attempt-events';
import { unwrapMethodParams } from './util/method-trigger-nonce';

/** What a deferred intention shows: the identity and the params it was made with. */
export type DeferredIntent<Params = unknown> = {
  readonly identifier?: string;
  readonly params: Params;
};

/**
 * Keeps a mutation's intention made while the browser is offline, shows it while
 * it waits, and sends it when the connection is back.
 *
 * The insertion only exposes reads: `deferredCount()`, `deferred()` and
 * `isDeferring()`. Nothing flushes, retries, clears or removes: the connection
 * coming back is what sends, never a call.
 *
 * - **The state decides.** Whether to defer is read from `BrowserNavigator.onLine()`
 *   each time an attempt would start, so an application opened already offline
 *   defers its first intention too. The `online` event only wakes the policy up
 *   to look at that state again.
 * - **A deferred intention is not an attempt.** It has no `attemptId`, emits
 *   nothing on `events$` and leaves the mutation `idle`, so
 *   `insertFormSubmit({ concurrency: 'exhaust' })` does not see a submission in
 *   progress. Waiting for the network and sending are two distinct states. When
 *   the intention is sent, `events$` reports `started` and then its outcome.
 * - **Same identity, one intention.** Without `identifier` the mutation keeps a
 *   single attempt, so only the latest deferred intention is kept. With an
 *   `identifier`, the latest intention of each identifier is kept, sent in the
 *   order the intentions were made.
 * - **Server rendering.** The server never defers: it has no connection state
 *   to wait for, and the reads stay at zero.
 * - **Memory only.** Deferred intentions survive a lost connection, not a page
 *   reload.
 *
 * @example
 * ```ts
 * const sendMessage = yield* mutation(
 *   'sendMessage',
 *   {
 *     method: (text: string) => ({ text }),
 *     identifier: ({ text }) => text,
 *     loader: ({ params }) => postMessage(params),
 *   },
 *   insertDeferWhenOffline(),
 * );
 * // The UI reads what waits:
 * sendMessage.isDeferring(); // true while an intention waits for the network
 * ```
 */
export function insertDeferWhenOffline() {
  return function* <ResourceParams>({
    events$,
  }: {
    readonly events$: ResourceAttemptEvents;
    // Both contexts (with and without `identifier`) carry the params source:
    // it is what gives `deferred()` its typed `params`.
    readonly resourceParamsSrc: YieldableReactiveSignal<
      WritableSignal<ResourceParams | undefined>,
      'resourceParamsSrc'
    >;
  }): Generator<
    | ExposeRequestsOf<{
        deferredCount: Signal<number>;
        deferred: Signal<readonly DeferredIntent<ResourceParams>[]>;
        isDeferring: Signal<boolean>;
      }>
    | GetServiceYields<typeof BrowserNavigatorService>
    | GetServiceYields<typeof BrowserWindowService>,
    void,
    unknown
  > {
    const injector = inject(CraftInjector);
    type Held = DeferredIntent<ResourceParams> & {
      readonly key: string | undefined;
      readonly launch: () => void;
    };
    const journal = craftSignal<readonly Held[]>([]);
    const deferredCount = craftComputed(() => journal().length);
    const deferred = craftComputed(
      (): readonly DeferredIntent<ResourceParams>[] =>
        journal().map(({ identifier, params }) => ({
          ...(identifier === undefined ? {} : { identifier }),
          params,
        })),
    );
    const isDeferring = craftComputed(() => deferredCount() > 0);

    yield* ɵexposeInsertionRecord({ deferredCount, deferred, isDeferring });

    // The server has no connection to wait for.
    if (ɵinjectCraftPlatform()?.kind === 'server') return;

    // The state is read where the decision is made, never remembered.
    const isOnline = () =>
      runInCraftContext(injector, () => craftUse(BrowserNavigator.onLine()));
    // Reading it once up front declares the dependency on the boundary.
    yield* BrowserNavigator.onLine();
    const target = yield* BrowserWindow.eventTarget();

    // The latest intention of a key replaces the earlier one, and takes the last
    // place in line.
    const without = (key: string | undefined) =>
      journal().filter((held) => held.key !== key);

    const sendWaiting = (superseded?: { key: string | undefined }) => {
      const waiting = superseded ? without(superseded.key) : journal();
      journal.set([]);
      for (const held of waiting) held.launch();
    };

    const hold = (intent: ResourceAttemptIntent): boolean => {
      if (isOnline()) {
        // Connected: whatever waited goes first, in order. An intention of the
        // same identity that waited is replaced by this one, which starts now.
        if (journal().length > 0) sendWaiting({ key: intent.identifier });
        return false;
      }
      const entry: Held = {
        key: intent.identifier,
        ...(intent.identifier === undefined
          ? {}
          : { identifier: intent.identifier }),
        params: unwrapMethodParams(intent.params) as ResourceParams,
        launch: intent.launch,
      };
      journal.set([...without(intent.identifier), entry]);
      // An entry destroyed on its own will never send: the journal must not
      // announce a send that cannot happen.
      intent.destroyed.addEventListener(
        'abort',
        () => journal.set(journal().filter((held) => held !== entry)),
        { once: true },
      );
      return true;
    };
    const holding = ɵholdResourceAttempts(events$, hold);

    // The event only says "look again"; the state says what to do.
    const onOnline = () => {
      if (isOnline()) runInCraftContext(injector, () => sendWaiting());
    };
    target.addEventListener('online', onOnline);
    inject(DestroyRef).onDestroy(() => {
      target.removeEventListener('online', onOnline);
      holding.release();
      journal.set([]);
    });
  };
}
