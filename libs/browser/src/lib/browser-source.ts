import {
  captureCraftReplayTransportEvent,
  craftComputed,
  craftSignal,
  craftUntracked,
  DestroyRef,
  getCurrentCraftInjector,
  type CraftPlatform,
  type CraftTemporalRuntime,
  type TemporalTaskHandle,
  type NamedCraftPrimitiveGen,
} from '@craft-ts/core';
import {
  ɵcraftValueService,
  ɵinjectCraftHydrationRuntime,
  ɵinjectCraftPlatform,
  ɵinjectCraftTemporalRuntime,
  ɵinjectDebugSessionRecorder,
  ɵisCraftReplaySession,
  ɵonCraftReplayModeChange,
  type ɵTrackedCraftComputed,
} from '@craft-ts/core/internal';
import {
  ɵinjectCraftBrowserConfig,
  type CraftBrowserConfig,
  type CraftBrowserEnvironment,
} from './browser-config';

/** A JSON record: it is compared field by field, recorded and replayed. */
export type CraftBrowserData = Readonly<
  Record<string, string | number | boolean>
>;

export type CraftBrowserObserver = Readonly<{
  read(): CraftBrowserData;
  /** Returns the function that removes the listener. */
  subscribe(onChange: () => void): () => void;
}>;

/** One thing the browser can be asked about. */
export type CraftBrowserChannel = Readonly<{
  /** Identifies the channel: sources with the same key share one listener. */
  key: string;
  /** `false` for personal data: the value never enters a debug session. */
  record: boolean;
  /**
   * For a value that changes in bursts: records at most one per interval, the
   * last of a burst included. What the page shows is not delayed.
   */
  recordSampleMs?: number;
  /** `null` when this browser cannot answer. */
  open(environment: CraftBrowserEnvironment): CraftBrowserObserver | null;
}>;

/**
 * What of a channel enters the debug session: every new value, or with a
 * sample interval the first at once and then the latest once per interval.
 */
function createRecording(
  write: (value: CraftBrowserData) => void,
  temporal: CraftTemporalRuntime,
  sampleMs: number,
) {
  let recorded: CraftBrowserData | undefined;
  let pending: CraftBrowserData | undefined;
  let task: TemporalTaskHandle | undefined;
  let recordedAt = Number.NEGATIVE_INFINITY;

  const drop = () => {
    task?.cancel();
    task = undefined;
    pending = undefined;
  };
  const flush = () => {
    const next = pending;
    drop();
    if (!next || sameData(recorded, next)) return;
    recorded = next;
    recordedAt = temporal.now();
    write(next);
  };

  return {
    add(next: CraftBrowserData) {
      pending = next;
      const delay = recordedAt + sampleMs - temporal.now();
      if (delay <= 0) flush();
      else task ??= temporal.schedule(flush, delay, { owner: 'craft-browser' });
    },
    /** A new recording holds nothing yet: it begins with what the page shows. */
    restart(shown: CraftBrowserData) {
      drop();
      recorded = undefined;
      pending = shown;
      flush();
    },
    flush,
    drop,
  };
}

/**
 * The shared listeners of one application. A channel is opened by its first
 * reader and closed by its last one. During a replay session nothing is opened:
 * the values come from the recording.
 */
function createHub(
  config: CraftBrowserConfig | null,
  temporal: CraftTemporalRuntime,
) {
  type Observation = {
    readers: number;
    readonly data: ReturnType<typeof craftSignal<unknown>>;
    /** `keepValue` leaves the current value until the browser changes. */
    attach(keepValue?: boolean): void;
    /** `pending`: what becomes of a value still waiting to be recorded. */
    detach(pending: 'record' | 'drop'): void;
    /** After the last `detach`: no recording calls it any more. */
    dispose(): void;
  };
  const observations = new Map<string, Observation>();
  let stopListening: (() => void) | undefined;

  const listen = () => {
    const stopMode = ɵonCraftReplayModeChange((replaying) => {
      if (!replaying) config?.replay.clear();
      for (const [key, observation] of observations) {
        // A value of the live page has no place in a session being replayed.
        observation.detach('drop');
        if (replaying) observation.data.set(config?.replay.read(key));
        // The page keeps showing where the replay ended, like any other
        // restored value.
        else observation.attach(craftUntracked(observation.data) !== undefined);
      }
    });
    const stopReplay = config?.replay.listen((key, data) =>
      observations.get(key)?.data.set(data),
    );
    return () => {
      stopMode();
      stopReplay?.();
    };
  };

  const createObservation = (
    channel: CraftBrowserChannel,
    environment: CraftBrowserEnvironment | undefined,
  ): Observation => {
    const recorder =
      channel.record && config ? ɵinjectDebugSessionRecorder() : null;
    const data = craftSignal<unknown>(undefined);
    let unsubscribe: (() => void) | undefined;
    const recording =
      recorder && config
        ? createRecording(
            (value) =>
              captureCraftReplayTransportEvent(
                recorder,
                config.replay.adapter,
                {
                  id: channel.key,
                  url: '',
                  direction: 'incoming',
                  messageType: 'value',
                  data: value,
                },
              ),
            temporal,
            channel.recordSampleMs ?? 0,
          )
        : undefined;

    const publish = (next: CraftBrowserData) => {
      data.set(next);
      recording?.add(next);
    };

    const stopRestart =
      recording &&
      recorder?.ɵonRecordingStart?.(() => {
        const shown = craftUntracked(data);
        // Detached, the value is the one of a replay, not of the live page.
        if (unsubscribe && isBrowserData(shown)) recording.restart(shown);
      });

    return {
      readers: 0,
      data,
      dispose: () => stopRestart?.(),
      attach: (keepValue) => {
        const observer = environment ? channel.open(environment) : null;
        if (!observer) return data.set(undefined);
        // Listen first: a change between the two would otherwise be lost.
        unsubscribe = observer.subscribe(() => publish(observer.read()));
        if (!keepValue) publish(observer.read());
      },
      detach: (pending) => {
        unsubscribe?.();
        unsubscribe = undefined;
        // Released with its source or its application: the page did show this
        // value, and a session must end where the page ended.
        if (pending === 'record') recording?.flush();
        else recording?.drop();
      },
    };
  };

  return {
    observe(
      channel: CraftBrowserChannel,
      environment: CraftBrowserEnvironment | undefined,
    ) {
      let observation = observations.get(channel.key);
      if (!observation) {
        observation = createObservation(channel, environment);
        stopListening ??= listen();
        observations.set(channel.key, observation);
        if (ɵisCraftReplaySession())
          observation.data.set(config?.replay.read(channel.key));
        else observation.attach();
      }
      const current = observation;
      current.readers += 1;
      return {
        data: current.data,
        release: () => {
          current.readers -= 1;
          if (current.readers > 0) return;
          current.detach('record');
          current.dispose();
          observations.delete(channel.key);
          if (observations.size > 0) return;
          stopListening?.();
          stopListening = undefined;
        },
      };
    },
  };
}

const browserHubService = ɵcraftValueService(
  { name: 'CraftBrowserHub', providedIn: 'global' },
  () => createHub(ɵinjectCraftBrowserConfig(), ɵinjectCraftTemporalRuntime()),
);

function sameData(
  previous: Readonly<Record<string, unknown>> | undefined,
  next: Readonly<Record<string, unknown>>,
): boolean {
  if (!previous) return false;
  const keys = Object.keys(next);
  return (
    keys.length === Object.keys(previous).length &&
    keys.every((key) => Object.is(previous[key], next[key]))
  );
}

/** A source value: a primitive, or a flat record compared field by field. */
function sameValue<T>(previous: T, next: T): boolean {
  if (Object.is(previous, next)) return true;
  if (!isRecord(previous) || !isRecord(next)) return false;
  return sameData(previous, next);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isBrowserData = (value: unknown): value is CraftBrowserData =>
  isRecord(value) &&
  Object.values(value).every((field) =>
    ['string', 'number', 'boolean'].includes(typeof field),
  );

/**
 * @internal What the browser sources and operations talk to: the injected
 * environment, else `window`. `undefined` on the server.
 */
export function ɵinjectCraftBrowserEnvironment():
  | CraftBrowserEnvironment
  | undefined {
  const platform = ɵinjectCraftPlatform();
  if (
    platform?.kind === 'server' ||
    (!platform && typeof window === 'undefined')
  )
    return undefined;
  return ɵinjectCraftBrowserConfig()?.environment ?? platform?.window ?? window;
}

/** Calls `done` once the server DOM has been claimed. Returns a cancel. */
function afterHydration(platform: CraftPlatform, done: () => void): () => void {
  const runtime = ɵinjectCraftHydrationRuntime();
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => {
    if (cancelled) return;
    if (!platform.hydrating) done();
    // `hydrateCraft` waits on this same promise, and registered first.
    else if (runtime?.hasPending())
      void runtime.whenSettled().then(() => queueMicrotask(check));
    // Created before the mount, while the app is still starting.
    else timer = setTimeout(check);
  };
  queueMicrotask(check);
  return () => {
    cancelled = true;
    clearTimeout(timer);
  };
}

/**
 * @internal The part every browser source shares: server value, hydration,
 * shared listener, cleanup, recording and replay. The result is a named,
 * read-only computed.
 */
export function ɵcraftBrowserSource<const Name extends string, T>(
  name: Name,
  source: Readonly<{
    server: T;
    channel: CraftBrowserChannel;
    /** `undefined` for data of the wrong shape: the server value applies. */
    select(data: unknown): T | undefined;
  }>,
): NamedCraftPrimitiveGen<Name, ɵTrackedCraftComputed<Name, T, never>> {
  const environment = ɵinjectCraftBrowserEnvironment();
  if (!environment) return craftComputed(name, () => source.server);

  const platform = ɵinjectCraftPlatform();
  const destroyRef = getCurrentCraftInjector().get(DestroyRef);
  // Creating a source must not subscribe whoever creates it.
  const observation = craftUntracked(() =>
    browserHubService.CRAFT_BROWSER_HUB_META_DATA.inject().observe(
      source.channel,
      environment,
    ),
  );
  destroyRef.onDestroy(observation.release);

  // The first pass over server DOM renders what the server rendered.
  const hydrated = craftSignal(!platform?.hydrating);
  if (platform?.hydrating)
    destroyRef.onDestroy(afterHydration(platform, () => hydrated.set(true)));

  return craftComputed(
    name,
    () => {
      if (!hydrated()) return source.server;
      return source.select(observation.data()) ?? source.server;
    },
    // A record read again with the same fields must not re-render anything.
    { equal: sameValue },
  );
}
