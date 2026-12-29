import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');
const ruleName = 'no-imported-state-actions';

describe(ruleName, () => {
  it('reports imported actions captured by module-level helpers', async () => {
    const result = await lint(`
      import { status, archive } from './shared-state';
      export function fail(message: string) {
        status.set(message);
        archive.sessions.call(message);
      }
    `);

    expect(result.messages.map(({ messageId }) => messageId)).toEqual([
      'action',
      'action',
    ]);
    expect(result.messages[0].message).toContain('yield*');
    expect(result.messages[1].message).toContain('archive');
  });

  it('allows dependencies passed as parameters and local values', async () => {
    const result = await lint(`
      import { status } from './shared-state';
      export function update(dependencies: { status: { set(value: string): void } }, value: string) {
        dependencies.status.set(value);
      }
      export function local() {
        const status = { set(value: string) { void value; } };
        status.set('ready');
      }
    `);

    expect(result.messages).toEqual([]);
  });

  it('reports imported actions even when called inside a Craft factory', async () => {
    const result = await lint(`
      import { status } from './shared-state';
      import { craftService } from '@craft-ts/core';
      craftService({ name: 'StateOwner', providedIn: 'global' }, function* () {
        status.set('ready');
      });
    `);

    expect(result.messages.map(({ messageId }) => messageId)).toEqual([
      'action',
    ]);
  });

  it('allows a service action delegated with yield* from a component template', async () => {
    const result = await lint(`
      import { craftComponent, button } from '@craft-ts/component';
      import { CartView } from './cart-view';
      export const Product = craftComponent('Product', (inputs: any) =>
        button('add', {
          *click() {
            yield* CartView.items.add(yield* inputs.name());
          },
        }),
      );
    `);

    expect(result.messages).toEqual([]);
  });

  it('still reports a template action that is not delegated', async () => {
    const result = await lint(`
      import { craftComponent, button } from '@craft-ts/component';
      import { cart } from './cart-store';
      export const Product = craftComponent('Product', () =>
        button('add', { click: () => cart.add('pen') }),
      );
    `);

    expect(result.messages.map(({ messageId }) => messageId)).toEqual([
      'action',
    ]);
  });

  it('ignores ordinary calls and read-only properties', async () => {
    const result = await lint(`
      import { CraftHttpClient as Http, formatStatus, status } from '@craft-ts/core';
      import type { Session } from './session';
      export function label() {
        formatStatus(status.value);
        return Http.delete(({ response }) => ({
          url: '/sessions',
          success: response<Session>(),
        }));
      }
    `);

    expect(result.messages).toEqual([]);
  });

  it('ignores the DELETE request of an imported named client', async () => {
    const result = await lint(`
      import { ShopHttp } from './shop-http';
      import { cart } from './cart-store';
      export function remove(id: string) {
        cart.delete(id);
        return ShopHttp.delete(({ response }) => ({
          url: '/sessions',
          success: response<void>(),
        }));
      }
    `);

    expect(result.messages.map(({ message }) => message)).toEqual([
      expect.stringContaining('imported `cart`'),
    ]);
  });

  it('accepts a delegated call on a boundary of @craft-ts/core', async () => {
    const result = await lint(`
      import {
        CraftRandomRuntime,
        LocalStorage as Storage,
      } from '@craft-ts/core';
      export function* sample() {
        yield* Storage.clear();
        return 2 * (yield* CraftRandomRuntime.next());
      }
    `);

    expect(result.messages).toEqual([]);
  });

  it('reports a boundary name without yield* or from another module', async () => {
    const result = await lint(`
      import { CraftRandomRuntime, status } from '@craft-ts/core';
      import { LocalStorage } from './storage';
      export function* sample() {
        CraftRandomRuntime.next();
        yield CraftRandomRuntime.next();
        yield* LocalStorage.clear();
        yield* status.set('ready');
        yield* CraftRandomRuntime.seed.next();
        yield* CraftRandomRuntime.set(1);
      }
    `);

    expect(result.messages.map(({ line }) => line)).toEqual([
      5, 6, 7, 8, 9, 10,
    ]);
  });

  it('is enabled at error in the recommended preset', () => {
    expect(plugin.configs.recommended.rules[`craft-ts/${ruleName}`]).toBe(
      'error',
    );
    expect(plugin.configs.recommended.rules[`craft-ts/${ruleName}`]).toBe(
      'error',
    );
  });
});

async function lint(source: string) {
  const linter = new RuleLinter({
    plugins: { 'craft-ts': plugin },
    rules: { [`craft-ts/${ruleName}`]: 'error' },
  });
  const [result] = linter.lintText(source, 'fixture.ts');
  return result;
}
