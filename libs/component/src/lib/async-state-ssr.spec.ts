// @vitest-environment node
import { expect, it } from 'vitest';
import {
  craftException,
  craftSignal,
  query,
  provideCraftSsrPolicy,
  CraftUnhandledSsrResolutionError,
} from '@craft-ts/core';
import {
  craftComponent,
  asyncStateNode,
  div,
  forNode,
  span,
  provideCraftRootComponent,
  renderCraft,
} from '../index';
import { slotted } from './async-slot.fixture';

const loading = () => span('waiting');
it('honours the route policy even when only a remote indicator owns the read', async () => {
  const app = craftComponent('remoteServerActivity', function* () {
    const a = yield* query('a', {
      params: () => true as const,
      loader: async () => [1],
    });
    return div([
      slotted(asyncStateNode(a, { loading })),
      forNode(a.settledValue, { track: (x) => x }, () => span('ready')),
    ]);
  });
  await expect(
    renderCraft({
      config: { providers: [provideCraftRootComponent(app)] as const },
    }),
  ).rejects.toBeInstanceOf(CraftUnhandledSsrResolutionError);
  const result = await renderCraft({
    config: {
      providers: [
        provideCraftRootComponent(app),
        provideCraftSsrPolicy({ mode: 'block' }),
      ] as const,
    },
  });
  expect(result.rootHtml).toContain('ready');
  expect(result.rootHtml).not.toContain('waiting');
});

it('never waits for idle and resumes a blocking read on a business failure', async () => {
  const id = craftSignal<string | undefined>(undefined);
  const app = craftComponent('remoteServerIdle', function* () {
    const a = yield* query('a', {
      params: () => id(),
      loader: async () => [1],
    });
    const b = yield* query('b', {
      params: () => true as const,
      loader: async () => (id() ? [2] : craftException({ _tag: 'DOWN' })),
    });
    return div([
      slotted(
        asyncStateNode(a, {
          loading,
          reloading: loading,
          idle: () => span('idle'),
        }),
      ),
      slotted(
        asyncStateNode(b, {
          loading,
          exception: { DOWN: () => span('offline') },
        }),
      ),
      forNode(a.settledValue, { track: (x) => x }, () => span('a')),
      forNode(b.settledValue, { track: (x) => x }, () => span('b')),
    ]);
  });
  const result = await renderCraft({
    config: {
      providers: [
        provideCraftRootComponent(app),
        provideCraftSsrPolicy({ mode: 'block', timeoutMs: 500 }),
      ] as const,
    },
  });
  expect(result.rootHtml).toContain('idle');
  expect(result.rootHtml).toContain('offline');
});
