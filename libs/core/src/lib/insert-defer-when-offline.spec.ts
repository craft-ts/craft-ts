// @vitest-environment jsdom
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  it,
  vi,
} from 'vitest';
import { craftMethod } from './craft-method';
import { rawReactiveFacade } from './reactive-read';
import { CraftTestBed } from './host/craft-test-bed';
import { craftUse } from './craft-use';
import { mutation } from './mutation';
import { state } from './state';
import { createServerPlatform, provideCraftPlatform } from './craft-platform';
import { insertDeferWhenOffline } from './insert-defer-when-offline';
import { insertForm } from './form/insert-form';
import { insertFormSubmit } from './form/insert-form-submit';
import type { ResourceAttemptEvent } from './resource-attempt-events';

let online = true;
const goOnline = (dispatch = true) => {
  online = true;
  if (dispatch) window.dispatchEvent(new Event('online'));
};
const goOffline = () => {
  online = false;
  window.dispatchEvent(new Event('offline'));
};

const message = (name = 'send') => {
  const sent: string[] = [];
  const resource = CraftTestBed.runInCraftContext(() =>
    craftUse(
      mutation(
        name,
        {
          method: (text: string) => ({ text }),
          identifier: ({ text }: { text: string }) => text,
          loader: async ({ params }) => {
            sent.push(params.text);
            return { text: params.text };
          },
        },
        insertDeferWhenOffline(),
      ),
    ),
  );
  const events: ResourceAttemptEvent[] = [];
  resource.events$.subscribe((event) => events.push(event));
  return { resource, sent, events };
};

describe('insertDeferWhenOffline', () => {
  beforeEach(() => {
    online = true;
    vi.spyOn(window.navigator, 'onLine', 'get').mockImplementation(
      () => online,
    );
  });
  afterEach(() => {
    CraftTestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('does not defer while connected', async () => {
    const { resource, sent } = message();
    resource.mutate('hello');
    await vi.waitFor(() => expect(sent).toEqual(['hello']));
    expect(craftUse(resource.deferredCount())).toBe(0);
    expect(craftUse(resource.isDeferring())).toBe(false);
  });

  it('keeps an intention made offline, shows it, and sends it when the connection returns', async () => {
    const { resource, sent, events } = message();
    goOffline();
    resource.mutate('hello');

    expect(sent).toEqual([]);
    expect(craftUse(resource.deferredCount())).toBe(1);
    expect(craftUse(resource.isDeferring())).toBe(true);
    expect(craftUse(resource.deferred())).toEqual([
      { identifier: 'hello', params: { text: 'hello' } },
    ]);
    // A deferred intention is not an attempt: no event, no entry loading.
    expect(events).toEqual([]);
    expect(craftUse(resource.select('hello')!.status())).toBe('idle');
    expect(craftUse(resource.select('hello')!.isLoading())).toBe(false);

    goOnline();
    await vi.waitFor(() => expect(sent).toEqual(['hello']));
    await vi.waitFor(() =>
      expect(events.map((event) => event.type)).toEqual([
        'started',
        'resolved',
      ]),
    );
    expect(craftUse(resource.deferredCount())).toBe(0);
    expect(craftUse(resource.isDeferring())).toBe(false);
  });

  it('sends the deferred intentions in the order they were made', async () => {
    const { resource, sent } = message();
    goOffline();
    resource.mutate('first');
    resource.mutate('second');
    resource.mutate('third');
    expect(craftUse(resource.deferred()).map((d) => d.identifier)).toEqual([
      'first',
      'second',
      'third',
    ]);
    goOnline();
    await vi.waitFor(() => expect(sent).toEqual(['first', 'second', 'third']));
  });

  it('keeps only the latest intention of an identity, in the place of the latest', async () => {
    const { resource, sent } = message();
    goOffline();
    resource.mutate('a');
    resource.mutate('b');
    resource.mutate('a');
    expect(craftUse(resource.deferred()).map((d) => d.identifier)).toEqual([
      'b',
      'a',
    ]);
    goOnline();
    await vi.waitFor(() => expect(sent).toEqual(['b', 'a']));
  });

  it('keeps a single intention without identifier, as the mutation keeps a single attempt', async () => {
    const sent: string[] = [];
    const resource = CraftTestBed.runInCraftContext(() =>
      craftUse(
        mutation(
          'single',
          {
            method: (text: string) => text,
            loader: async ({ params }) => {
              sent.push(params);
              return { text: params };
            },
          },
          insertDeferWhenOffline(),
        ),
      ),
    );
    goOffline();
    resource.mutate('a');
    resource.mutate('b');
    expect(craftUse(resource.deferredCount())).toBe(1);
    expect(craftUse(resource.deferred())).toEqual([{ params: 'b' }]);
    goOnline();
    await vi.waitFor(() => expect(sent).toEqual(['b']));
  });

  it('defers the first intention of an application opened already offline', async () => {
    // No `offline` event was ever seen: only the state says there is no network.
    online = false;
    const { resource, sent } = message();
    resource.mutate('opened-offline');
    expect(sent).toEqual([]);
    expect(craftUse(resource.deferredCount())).toBe(1);
    goOnline();
    await vi.waitFor(() => expect(sent).toEqual(['opened-offline']));
  });

  it('lets the state decide: an online event while still offline sends nothing', async () => {
    const { resource, sent } = message();
    goOffline();
    resource.mutate('hello');
    window.dispatchEvent(new Event('online'));
    expect(sent).toEqual([]);
    expect(craftUse(resource.deferredCount())).toBe(1);
    goOnline();
    await vi.waitFor(() => expect(sent).toEqual(['hello']));
  });

  it('sends what waited before a new intention when the state is back before the event', async () => {
    const { resource, sent } = message();
    goOffline();
    resource.mutate('waited');
    goOnline(false);
    resource.mutate('new');
    await vi.waitFor(() => expect(sent).toEqual(['waited', 'new']));
    expect(craftUse(resource.deferredCount())).toBe(0);
  });

  it('defers again what the connection lost while it was being sent', async () => {
    const { resource, sent } = message();
    goOffline();
    resource.mutate('a');
    goOnline();
    await vi.waitFor(() => expect(sent).toEqual(['a']));
    goOffline();
    resource.mutate('b');
    expect(craftUse(resource.deferredCount())).toBe(1);
    goOnline();
    await vi.waitFor(() => expect(sent).toEqual(['a', 'b']));
  });

  it('exposes reads only, never a handle on what waits', () => {
    const { resource } = message();
    const exposed = Object.keys(resource);
    expect(exposed).toEqual(
      expect.arrayContaining(['deferredCount', 'deferred', 'isDeferring']),
    );
    for (const handle of [
      'flush',
      'clear',
      'retry',
      'remove',
      'queue',
      'queued',
      'cancel',
    ]) {
      expect(exposed).not.toContain(handle);
    }
  });

  it('forgets what waited, and stops listening, when it is destroyed', async () => {
    const { resource, sent } = message();
    goOffline();
    resource.mutate('lost');
    expect(craftUse(resource.deferredCount())).toBe(1);
    CraftTestBed.resetTestingModule();
    goOnline();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(sent).toEqual([]);
    expect(craftUse(resource.deferredCount())).toBe(0);
  });

  it('never defers on the server', async () => {
    CraftTestBed.resetTestingModule();
    CraftTestBed.configureTestingModule({
      providers: [provideCraftPlatform(createServerPlatform())],
    });
    online = false;
    const { resource, sent } = message();
    resource.mutate('ssr');
    await vi.waitFor(() => expect(sent).toEqual(['ssr']));
    expect(craftUse(resource.deferredCount())).toBe(0);
    expect(craftUse(resource.isDeferring())).toBe(false);
  });

  it('does not make insertFormSubmit({ concurrency: "exhaust" }) wait for the network', async () => {
    const sent: unknown[] = [];
    const submit = CraftTestBed.runInCraftContext(() =>
      craftUse(
        mutation(
          'formSubmit',
          {
            method: (value: unknown) => value,
            loader: async ({ params }) => {
              sent.push(params);
              return { ok: true };
            },
          },
          insertDeferWhenOffline(),
        ),
      ),
    );
    const f = CraftTestBed.runInCraftContext(() =>
      craftUse(
        state(
          'composedForm',
          'x',
          insertForm(insertFormSubmit(submit, { concurrency: 'exhaust' })),
        ),
      ),
    );
    goOffline();
    f.form.submit();
    expect(sent).toEqual([]);
    expect(craftUse(submit.deferredCount())).toBe(1);
    // Waiting for the network is not a submission in progress.
    expect(craftUse(submit.isLoading())).toBe(false);
    expect(craftUse(submit.status())).toBe('idle');
    const waiting = craftUse(submit.deferred())[0];
    f.form.submit();
    // The second submit was not ignored by the exhaust guard: it reached the
    // mutation and replaced the waiting intention (one mutation, one attempt).
    expect(craftUse(submit.deferredCount())).toBe(1);
    expect(craftUse(submit.deferred())[0]).not.toBe(waiting);

    goOnline();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    // Once it is really being sent, exhaust applies as usual.
    expect(craftUse(submit.deferredCount())).toBe(0);
  });

  it('types the params of what waits from the mutation', () => {
    const { resource } = message();
    expectTypeOf(craftUse(resource.deferred())).toEqualTypeOf<
      readonly {
        readonly identifier?: string;
        readonly params: { text: string };
      }[]
    >();
  });

  it('drops an intention from the journal when its entry is destroyed', async () => {
    const sent: string[] = [];
    const resource = CraftTestBed.runInCraftContext(() =>
      craftUse(
        mutation(
          'dropped',
          {
            method: (text: string) => ({ text }),
            identifier: ({ text }: { text: string }) => text,
            loader: async ({ params }) => {
              sent.push(params.text);
              return { text: params.text };
            },
          },
          // One insertion that also lets the test destroy an entry on its own,
          // as `resetResource` does for an indexed resource.
          function* (context: any) {
            yield* insertDeferWhenOffline()(context);
            yield* craftMethod('drop', (id: string) =>
              rawReactiveFacade(context.resourceById).resetResource(id),
            );
          },
        ),
      ),
    ) as any;
    goOffline();
    resource.mutate('a');
    resource.mutate('b');
    expect(craftUse(resource.deferredCount())).toBe(2);
    resource.drop('a');
    expect(
      craftUse(resource.deferred()).map(
        (d: { identifier?: string }) => d.identifier,
      ),
    ).toEqual(['b']);
    resource.drop('b');
    expect(craftUse(resource.isDeferring())).toBe(false);
    goOnline();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(sent).toEqual([]);
  });
});
