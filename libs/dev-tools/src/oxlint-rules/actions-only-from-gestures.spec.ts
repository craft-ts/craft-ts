import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');

async function lint(
  source: string,
  options: { craftMethod?: 'allow' | 'report' } = {},
): Promise<string[]> {
  const directory = await mkdtemp(
    join(tmpdir(), 'actions-only-from-gestures-'),
  );
  try {
    await writeFile(join(directory, 'fixture.ts'), source);
    const linter = new RuleLinter({
      cwd: directory,
      plugins: { 'craft-ts': plugin },
      rules: { 'craft-ts/actions-only-from-gestures': ['error', options] },
    });
    return linter
      .lintFiles(['fixture.ts'])
      .flatMap((result) => result.messages.map((message) => message.message));
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
}

describe('actions-only-from-gestures', () => {
  it("reports a loader that calls another primitive's transition", async () => {
    const messages = await lint(`
      import { asyncProcess, craftMethod, craftService, state } from '@craft-ts/core';
      export const { View } = craftService({ name: 'view' }, function* () {
        const count = yield* state('count', 0, function* ({ update }) {
          yield* craftMethod('addOne', () => update((n) => n + 1));
        });
        yield* asyncProcess('later', {
          method: (_press: MouseEvent) => ({}),
          loader: function* () {
            yield* count.addOne();
            return {};
          },
        });
      });
    `);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("'count.addOne' is called from a loader");
  });

  it('reports a reaction in one primitive that writes another', async () => {
    const messages = await lint(`
      import { craftService, on$, state } from '@craft-ts/core';
      export const { View } = craftService({ name: 'view' }, function* () {
        const total = yield* state('total', 0);
        yield* state('count', 0, function* () {
          yield* on$(ticks$, () => total.set(1));
        });
      });
    `);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('a reaction (on$)');
  });

  it('reports an emission from a craftEffect and from a computed', async () => {
    const messages = await lint(`
      import { craftComputed, craftEffect, craftService } from '@craft-ts/core';
      export const { View } = craftService({ name: 'view' }, function* () {
        yield* craftEffect('announce', function* () {
          yield* Events.done$.emit();
        });
        yield* craftComputed('sneaky', function* () {
          yield* refresh$.emit();
          return 1;
        });
      });
    `);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain('a craftEffect');
    expect(messages[1]).toContain('a craftComputed');
  });

  it('allows a template event handler and a primitive writing its own value', async () => {
    const messages = await lint(`
      import { button, craftComponent } from '@craft-ts/component';
      import { craftMethod, craftService, on$, state } from '@craft-ts/core';
      import { toChanges } from '@craft-ts/stream';
      export const { View } = craftService({ name: 'view' }, function* () {
        const reset = yield* state('reset', 0);
        yield* state('count', 0, function* ({ set, update }) {
          yield* craftMethod('increment', () => update((n) => n + 1));
          yield* on$(toChanges(reset), () => set(0));
          yield* on$(ticks$, () => update((n) => n + 1));
        });
      });
      const Counter = craftComponent('Counter', () =>
        button('more', {
          *click() {
            yield* View.count.increment();
            yield* Events.clicked$.emit();
          },
        }, '+1'),
      );
    `);
    expect(messages).toEqual([]);
  });

  it('distinguishes a method emitting a gesture from an insertion emitting at setup', async () => {
    const source = `
      import { craftMethod, craftService, source$, state } from '@craft-ts/core';
      export const { Board } = craftService({ name: 'board' }, function* () {
        const submitted$ = yield* source$('submitted$');
        yield* state('draft', '', function* () {
          yield* craftMethod('submit', () => submitted$.emit('todo'));
          submitted$.emit('setup');
        });
      });
    `;
    const messages = await lint(source);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("another primitive's insertion");
    expect(await lint(source, { craftMethod: 'report' })).toHaveLength(2);
  });

  it('does not take a read named next for an emission', async () => {
    const messages = await lint(`
      import { craftService, state } from '@craft-ts/core';
      export const { View } = craftService({ name: 'view' }, function* () {
        const random = yield* CraftRandomRuntime();
        yield* state('seed', random.next());
      });
    `);
    expect(messages).toEqual([]);
  });

  it('lets a craftMethod act by default and reports it on request', async () => {
    const source = `
      import { craftMethod, craftService, state } from '@craft-ts/core';
      export const { View } = craftService({ name: 'view' }, function* () {
        const count = yield* state('count', 0);
        yield* craftMethod('clear', function* () {
          yield* count.set(0);
        });
      });
    `;
    expect(await lint(source)).toEqual([]);
    const reported = await lint(source, { craftMethod: 'report' });
    expect(reported).toHaveLength(1);
    expect(reported[0]).toContain('a craftMethod');
  });

  it('never reports a helper whose caller it cannot see, nor a navigation', async () => {
    const messages = await lint(`
      import { craftEffect, craftService, state } from '@craft-ts/core';
      export const { View } = craftService({ name: 'view' }, function* () {
        const count = yield* state('count', 0);
        function clear() {
          return count.set(0);
        }
        yield* craftEffect('leave', function* () {
          yield* router.navigate({ to: 'home' });
        });
      });
    `);
    expect(messages).toEqual([]);
  });

  it('reports a subscription in a service body that drives a service declared elsewhere', async () => {
    const messages = await lint(`
      import { craftService } from '@craft-ts/core';
      import { MenuState } from './menu-state';
      export const { Menu } = craftService({ name: 'menu' }, function* () {
        const open = yield* MenuState();
        keydown$.subscribe(() => open.closeAll('escape'));
      });
    `);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain(
      "'open.closeAll' is called from a service body",
    );
  });

  it('takes a used result for a read, and lets a loader call its API', async () => {
    const messages = await lint(`
      import { button, craftComponent, p } from '@craft-ts/component';
      import { craftService, mutation } from '@craft-ts/core';
      import { Api } from './api';
      import { I18n } from './i18n';
      export const { View } = craftService({ name: 'view' }, function* () {
        const api = yield* Api();
        yield* mutation('addTodo', {
          method: (title: string) => title,
          loader: function* ({ params }) {
            yield* api.log(params);
            return yield* api.addTodo(params);
          },
        });
      });
      const Page = craftComponent('Page', () => p(I18n.translate('page.title')));
    `);
    expect(messages).toEqual([]);
  });

  it('reports an insertion method that writes another primitive', async () => {
    const messages = await lint(`
      import { craftExpose, craftMethod, craftService, source$, state } from '@craft-ts/core';
      export const { View } = craftService({ name: 'view' }, function* () {
        const total = yield* state('total', 0);
        const count = yield* state('count', 0, function* ({ set }) {
          yield* craftMethod('clear', () => {
            set(0);
            total.set(0);
          });
          yield* craftExpose('bumpLater', () => total.update((n) => n + 1));
          yield* source$<number, 'bumped$'>('bumped$');
        });
        yield* craftMethod('later', function* () {
          yield* count.bumped$(1);
        });
      });
    `);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain(
      "'total.set' is called from another primitive's insertion",
    );
    expect(messages[1]).toContain(
      "'total.update' is called from another primitive's insertion",
    );
  });

  it('lets craftExpose and component outputs act', async () => {
    const messages = await lint(`
      import { craftComponent } from '@craft-ts/component';
      import { craftExpose, craftGen, craftService, state } from '@craft-ts/core';
      import { DsButton } from './ds-button';
      export const { View } = craftService({ name: 'view' }, function* () {
        const tone = yield* state('tone', 'calm');
        yield* craftExpose('pickTone', (next: string) => tone.set(next));
        yield* craftExpose('load', craftGen(function* (next: string) {
          yield* tone.set(next);
        }));
      });
      const Page = craftComponent('Page', () =>
        DsButton({ press: function* () { yield* View.pickTone('loud'); } }),
      );
    `);
    expect(messages).toEqual([]);
  });

  it('handles a module-level craftMethod and still reports around it', async () => {
    const source = `
      import { asyncProcess, craftMethod, craftService, state } from '@craft-ts/core';
      import { ShopHttp } from './shop-http';

      const cache = new Map<string, string>();
      export const save = craftMethod('save', function* (id: number) {
        cache.get('url');
        return yield* ShopHttp.patch(() => ({ url: '/todos', payload: { id } }));
      });
      export const { View } = craftService({ name: 'view' }, function* () {
        const total = yield* state('total', 0);
        yield* asyncProcess('load', {
          loader: function* () { yield* total.set(1); },
        });
      });
    `;

    const allowed = await lint(source);
    expect(allowed).toHaveLength(1);
    expect(allowed[0]).toContain("'total.set' is called from a loader");

    const reported = await lint(source, { craftMethod: 'report' });
    expect(reported).toHaveLength(2);
    expect(reported[0]).toContain(
      "'ShopHttp.patch' is called from a craftMethod / craftExpose",
    );
  });
});
