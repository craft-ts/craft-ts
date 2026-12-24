import { computed, signal } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { craftBatch } from './host/craft-signal';
import { preservedResource } from './preserved-resource';
import { vi } from 'vitest';

describe('Preserved Resource', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it('should preserve the resource state across different queries', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const initialParams = signal({ data: 'initial' });
      const resource = preservedResource({
        params: initialParams,
        loader: async ({ params }) => {
          await wait(10000);
          return params.data;
        },
      });

      await vi.runAllTimersAsync();

      expect(resource.status()).toEqual('resolved');
      expect(resource.value()).toEqual('initial');

      // Simulate a query that modifies the resource
      initialParams.set({ data: 'modified' });
      expect(resource.status()).toEqual('reloading');

      // Assert that the resource state is preserved
      expect(resource.value()).toEqual('initial');
      expect(resource.hasValue()).toBe(true);

      await vi.runAllTimersAsync();

      // Assert that the original modified state is still preserved
      expect(resource.status()).toEqual('resolved');
      expect(resource.value()).toEqual('modified');
    });
  });

  it('reads a restored value as soon as the status says resolved', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const resource = preservedResource({
        params: signal('first'),
        loader: async ({ params }) => {
          await wait(10000);
          return params;
        },
      });
      const restore = (
        resource as unknown as { restore: (value: string) => void }
      ).restore;

      // A hydration restores and renders in one go, so no watch has run yet
      // when the template reads: the batch stands for that.
      craftBatch(() => {
        restore('from the server');

        expect(resource.status()).toBe('resolved');
        expect(resource.value()).toBe('from the server');
      });
    });
  });

  it('invalidates computed consumers when the preserved value changes', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const params = signal('first');
      const resource = preservedResource({
        params,
        loader: async ({ params: value }) => value,
      });
      const rendered = computed(() => resource.value());

      await vi.runAllTimersAsync();
      expect(rendered()).toBe('first');

      params.set('second');
      await vi.runAllTimersAsync();

      expect(rendered()).toBe('second');
    });
  });

  it('clears the preserved value and publishes idle on destroy', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const resource = preservedResource({
        params: () => 'loaded',
        loader: async ({ params }) => params,
      });
      const rendered = computed(() => ({
        status: resource.status(),
        value: resource.value(),
      }));

      await vi.runAllTimersAsync();
      expect(rendered()).toEqual({ status: 'resolved', value: 'loaded' });

      resource.destroy();

      expect(rendered()).toEqual({ status: 'idle', value: undefined });
    });
  });
});

function wait(ms = 0): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
