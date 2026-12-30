// @vitest-environment node
/** An unhandled rejection stops a Node server: rendering must leave none. */
import {
  craftComputed,
  craftException,
  provideCraftSsrPolicy,
  query,
} from '@craft-ts/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  craftComponent,
  div,
  p,
  provideCraftRootComponent,
  renderCraft,
} from '../index';

const unhandled: unknown[] = [];
const collect = (error: unknown) => void unhandled.push(error);
let runnerListeners: NodeJS.UnhandledRejectionListener[] = [];
let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  unhandled.length = 0;
  runnerListeners = process.listeners('unhandledRejection');
  process.removeAllListeners('unhandledRejection');
  process.on('unhandledRejection', collect);
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  process.off('unhandledRejection', collect);
  for (const listener of runnerListeners)
    process.on('unhandledRejection', listener);
  vi.restoreAllMocks();
});

const boom = new TypeError('boom');

it.each([
  [
    'a loader that throws',
    async () => {
      throw boom;
    },
  ],
  [
    'a loader that throws after a while',
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      throw boom;
    },
  ],
  ['a reader that breaks on the loaded value', async () => ({ name: null })],
  // The types refuse it: a plain JavaScript caller can still write it.
  [
    'a typed exception nothing handles',
    async () => craftException({ _tag: 'DOWN' }),
  ],
])('renders the page and reports %s', async (_case, loader) => {
  const App = craftComponent('ReaderFailure', function* (): any {
    const user: any = yield* query('user', {
      params: () => true as const,
      loader,
    } as any);
    const label = yield* craftComputed('label', function* (): any {
      return (yield* user.settledValue()).name.toUpperCase();
    });
    // Two readers of the same failure: it is still reported once.
    return div([p('around'), p(label), p(label)]);
  } as any);

  const { rootHtml } = await renderCraft({
    config: {
      providers: [
        provideCraftRootComponent(App as any),
        provideCraftSsrPolicy({ mode: 'block' }),
      ],
    },
  } as never);
  await new Promise((resolve) => setTimeout(resolve, 20));

  expect(rootHtml).toContain('around');
  expect(unhandled).toEqual([]);
  expect(consoleError).toHaveBeenCalledTimes(1);
});
