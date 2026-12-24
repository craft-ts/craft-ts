import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const rule = require('./no-remote-work-in-craft-method.cjs');

describe('no-remote-work-in-craft-method', () => {
  it('reports CraftHttpClient requests inside craftMethod', async () => {
    const messages = await lint(`
      import { CraftHttpClient, craftMethod } from '@craft-ts/core';

      const toggleTodoRequest = craftMethod('toggleTodoRequest', function* (id: number) {
        return yield* CraftHttpClient.patch(() => ({ url: '/api/todos', payload: { id } }));
      });
    `);

    expect(messages).toEqual([
      'Remote work via a Craft HTTP client (patch(...)) is forbidden inside craftMethod because craftMethod is an action boundary and does not own request loading, cancellation, exceptions, or the architecture graph. Put the request directly in a query or mutation loader. For an API grouped in a service, expose a generator function with craftExpose.',
    ]);
  });

  it('reports the requests of a named client, whatever its name', async () => {
    const messages = await lint(`
      import { craftMethod } from '@craft-ts/core';
      import { ShopHttp } from './shop-http';

      const cache = new Map<string, string>();
      const save = craftMethod('save', function* (id: number) {
        cache.get('url');
        return yield* ShopHttp.patch(() => ({ url: '/todos', payload: { id } }));
      });
    `);

    expect(messages).toEqual([
      expect.stringContaining(
        'Remote work via a Craft HTTP client (patch(...))',
      ),
    ]);
  });

  it('allows a pure craftMethod and a request in a query loader', async () => {
    const messages = await lint(`
      import { CraftHttpClient, craftMethod } from '@craft-ts/core';

      const normalize = craftMethod('normalize', (value: string) => value.trim());
      declare function mutation(...args: unknown[]): unknown;
      mutation('save', {
        loader: function* () {
          return yield* CraftHttpClient.post(() => ({ url: '/api/todos' }));
        },
      });
    `);

    expect(messages).toEqual([]);
  });
});

async function lint(source: string): Promise<string[]> {
  const linter = new RuleLinter({
    plugins: { local: { rules: { rule: rule } } },
    rules: { 'local/rule': 'error' },
  });

  const [result] = linter.lintText(source, 'fixture.ts');
  return result.messages.map((message) => message.message);
}
