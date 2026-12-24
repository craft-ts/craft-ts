// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import * as core from '@craft-ts/core';
import * as internal from '@craft-ts/core/internal';
import { asyncSlot, craftStyles } from '@craft-ts/style';
import * as craft from '@craft-ts/component';
import { renderCraftComponent } from '../../component/src/lib/testing';
import * as runtime from '@craft-ts/component/compiler-runtime';
import { compileTags } from './compile-tags';

// Both variants define the same component name.
vi.mock('../../component/src/lib/render/scope-id', () => ({
  scopeIdFor: (_: object, name: string) => name,
}));

type Env = Record<string, any>;
/** Evaluates the same module text, compiled or not. */
function load(source: string, compiled: boolean, env: Env): any {
  const text = `import { ${NAMES} } from '@craft-ts/component';\n${source}`;
  const result = compileTags(text, 'case.ts');
  if (compiled) expect(result.changed).toBe(true);
  const js = ts.transpileModule(compiled ? result.code : text, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const exports: any = {};
  new Function('require', 'exports', ...Object.keys(env), js)(
    (id: string) => (id.endsWith('compiler-runtime') ? runtime : craft),
    exports,
    ...Object.values(env),
  );
  return exports.default;
}
const NAMES =
  'craftComponent, div, p, span, button, input, ul, li, a, section, ifNode, forNode, h, asyncStateNode, catchNode, pendingNode';
const settle = async (view: any) => view.flush();
const addresses = (root: Element) =>
  [...root.querySelectorAll('*')].map((e) => {
    const t = internal.ɵcaptureCraftReplayTarget(e)!;
    expect(internal.ɵresolveCraftReplayTarget(t)).toEqual({
      status: 'resolved',
      element: e,
    });
    return JSON.stringify(t);
  });

async function both(
  source: string,
  makeEnv: () => Env,
  steps: ((view: any, env: Env) => unknown)[] = [],
  options: any = {},
) {
  const run = async (compiled: boolean) => {
    const env = makeEnv();
    const view: any = await renderCraftComponent(
      load(source, compiled, env),
      options,
    );
    const trace: unknown[] = [];
    const record = () =>
      trace.push(
        view.element.innerHTML,
        addresses(view.element.firstElementChild!.parentElement!),
      );
    record();
    for (const step of steps) {
      const kept = [...view.element.querySelectorAll('*')];
      await step(view, env);
      await settle(view);
      record();
      trace.push(kept.map((e) => e.isConnected));
    }
    const nodes = [...view.element.querySelectorAll('*')] as Element[];
    const targets = nodes.map((e) => internal.ɵcaptureCraftReplayTarget(e)!);
    await view.destroy();
    trace.push(
      view.element.innerHTML,
      targets.map((t) => internal.ɵresolveCraftReplayTarget(t).status),
      env['log'] ?? null,
    );
    for (const n of nodes) (n as HTMLElement).click?.();
    trace.push(JSON.stringify(env['log'] ?? null));
    return trace;
  };
  const expected = await run(false);
  expect(await run(true)).toEqual(expected);
  return expected;
}

/**
 * The DOM listeners each run of `both` adds and removes, one ledger per run:
 * a listener left behind or released twice shows in the counts.
 */
function listenerLedgers() {
  const runs: { added: string[]; removed: string[] }[] = [];
  const name = (target: EventTarget, type: string) =>
    `${(target as Element).localName}:${type}`;
  const add = EventTarget.prototype.addEventListener;
  const remove = EventTarget.prototype.removeEventListener;
  vi.spyOn(EventTarget.prototype, 'addEventListener').mockImplementation(
    function (this: EventTarget, ...args: Parameters<typeof add>) {
      if (this instanceof Element) runs.at(-1)?.added.push(name(this, args[0]));
      add.apply(this, args);
    },
  );
  vi.spyOn(EventTarget.prototype, 'removeEventListener').mockImplementation(
    function (this: EventTarget, ...args: Parameters<typeof remove>) {
      if (this instanceof Element)
        runs.at(-1)?.removed.push(name(this, args[0]));
      remove.apply(this, args);
    },
  );
  return {
    runs,
    start: () => void runs.push({ added: [], removed: [] }),
  };
}
const slots = craftStyles('compileTagsSlots', { over: [asyncSlot.overlay] });
const delay = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('compiled tags render what the interpreter renders', () => {
  afterEach(() => document.body.replaceChildren());
  const base = () => {
    const count = core.craftSignal(0);
    return {
      count,
      even: core.markYieldableValue(() => count() % 2 === 0, 'even'),
      items: core.craftSignal(['a', 'b', 'c']),
      log: [] as unknown[],
    };
  };
  const click = (selector: string) => (view: any) =>
    view.element.querySelector(selector).click();

  it('static tree, name, constants', async () => {
    const t = await both(
      `export default craftComponent('S', () => div('root', { id: 'x', class: 'a b', title: 'T', 'aria-hidden': false, tabIndex: 0, style: { color: 'red' } }, [p('un'), null, span(['deux', 3]), button({ disabled: true, type: 'button' }, 'b')]));`,
      base,
    );
    expect(t[0]).toContain('data-craft-name="root"');
  });
  it('text, attribute, class and style bindings', async () => {
    await both(
      `export default craftComponent('B', () => div({ title: () => 't' + count(), class: () => ({ on: count() > 0 }), style: { width: () => count() + 'px' } }, [p(function* () { return 'n' + count(); }), 'fixe', () => count()]));`,
      base,
      [(_, e) => e['count'].set(1), (_, e) => e['count'].set(2)],
    );
  });
  it('events keep hooks, repeated item and order', async () => {
    await both(
      `export default craftComponent('E', () => section([button({ click: () => { log.push('c' + count()); count.set(count() + 1); } }, () => 'v' + count()), ul([forNode(items, { track: (x) => x }, (x) => li({ click() { log.push(x()); } }, [span(() => x())]))])]));`,
      base,
      [
        click('button'),
        click('li'),
        (_, e) => e['items'].set(['c', 'a', 'd']),
        click('li:last-child'),
      ],
    );
  });
  it('conditions and component holes', async () => {
    await both(
      `const Row = craftComponent('Row', (i) => p({ class: 'row' }, i.label));
       export default craftComponent('H', () => div([ifNode(even, () => p('pair'), () => span({ id: 'i' }, 'impair')), Row({ label: () => 'l' + count() }), 'fin']));`,
      base,
      [(_, e) => e['count'].set(1), (_, e) => e['count'].set(2)],
    );
  });
  it('a body that runs again patches the same nodes', async () => {
    await both(
      `export default craftComponent('R', () => { const n = count(); return div({ title: 't' + n, click: () => log.push('n' + n) }, [p({ class: n ? 'x' : 'y' }, 'p' + n), n % 2 ? span('s') : a({ href: '/x' }, 'l'), input({ value: () => 'v' + count(), input: () => log.push('i') })]); });`,
      base,
      [
        click('div'),
        (_, e) => e['count'].set(1),
        click('div'),
        (_, e) => e['count'].set(2),
        click('p'),
      ],
    );
  });
  it('a refused edit goes back to the state', async () => {
    await both(
      `export default craftComponent('I', () => div([input({ value: () => 'fixe', input: () => log.push('i') })]));`,
      base,
      [
        (view) => {
          const i = view.element.querySelector('input');
          i.value = 'x';
          i.dispatchEvent(new Event('input', { bubbles: true }));
          (view as any).seen = i.value;
        },
      ],
    );
  });
  it('multiple roots and generator template', async () => {
    await both(
      `export default craftComponent('G', function* () { return [p('un'), p(() => 'd' + count())]; });`,
      base,
      [(_, e) => e['count'].set(4)],
    );
  });
  it('reports the same registry entries', async () => {
    const source = `export default craftComponent('Reg', () => div({ title: () => 't' + count() }, [p(() => 'n' + count()), button({ click: () => 1 }, 'b')]));`;
    const read = async (compiled: boolean) => {
      const view: any = await renderCraftComponent(
        load(source, compiled, base()),
        { providers: [core.provideCraftDevelopment()] } as never,
      );
      const registry: any = view.injector.run(() =>
        core.craftUse(core.AppSnapshotRegistry()),
      );
      const seen = REGISTRY(registry);
      await view.destroy();
      return [seen, REGISTRY(registry)];
    };
    const expected = await read(false);
    expect(JSON.stringify(expected[0])).toContain('text-binding');
    expect(await read(true)).toEqual(expected);
  });
  describe('adoption, errors and release', () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    /** `inner` gains a pending child on the second pass, under an overlay. */
    const slotCase = (outerClass: string) =>
      `export default craftComponent('Slot', function* () {
        const rows = yield* query('rows', { params: () => 'a', loader: async () => { await delay(350); return 'DATA'; } });
        const n = count();
        return div({ class: ${outerClass} }, [
          div([section([n ? asyncStateNode(rows, { loading: () => p('LOADING') }) : 'x'])]),
          p(function* () { return (yield* rows.settledValue()) ?? ''; }).pipe(pendingNode()),
        ]);
      });`;
    const slotSteps = (before: ((env: Env) => void)[] = []) => [
      ...before.map((run) => (_: unknown, e: Env) => run(e)),
      (_: unknown, e: Env) => e['count'].set(1),
      () => vi.advanceTimersByTimeAsync(310),
      () => vi.advanceTimersByTimeAsync(60),
      () => vi.advanceTimersByTimeAsync(400),
    ];
    const slotEnv = () => ({
      ...base(),
      wide: core.craftSignal(true),
      over: slots.over,
      delay,
      query: core.query,
    });
    const timings = () => ({
      providers: [core.provideAsyncTimings({ after: 300, minimum: 400 })],
    });

    it('a slot class still places an indicator added by a later pass', async () => {
      vi.useFakeTimers();
      const t = await both(slotCase('over'), slotEnv, slotSteps(), timings());
      // Over the data: it shows as soon as it answers, indicator still up.
      expect(t.join()).toMatch(/LOADING(?=.*DATA)/);
    });

    it('the slot is the one worn at mount, even if the class has changed since', async () => {
      vi.useFakeTimers();
      await both(
        slotCase("() => (wide() ? over : 'plain')"),
        slotEnv,
        slotSteps([(e) => e['wide'].set(false)]),
        timings(),
      );
    });

    it('a child that throws while mounting leaves what the interpreter leaves', async () => {
      const ledgers = listenerLedgers();
      const envs: Env[] = [];
      const env = () => {
        ledgers.start();
        const denied = core.craftException({ _tag: 'DENIED' });
        const { Data, provideData } = core.craftService(
          { name: 'data', providedIn: 'abstract' },
          core.abstract<string | typeof denied>(),
        );
        const { View, provideView } = core.craftService(
          { name: 'view', providedIn: 'toProvide' },
          function* () {
            yield* Data();
          },
        );
        const Source = craft
          .craftComponent('Source', function* () {
            yield* View();
            return craft.p('source');
          })
          .pipe(
            core.withProviders(() => [
              provideData(() => denied),
              provideView(),
            ]),
          );
        const made = {
          ...base(),
          Source,
          denied: { render: () => craft.p('refusé'), showSource: false },
        };
        envs.push(made);
        return made;
      };
      const t = await both(
        `export default craftComponent('Err', () => div([
          div({ title: () => 't' + log.push('title' + count()), click: () => log.push('click') }, [
            button({ click: () => log.push('b') }, () => 'v' + log.push('text' + count())),
            Source({}),
            p({ title: () => 'u' + log.push('after' + count()), click: () => log.push('p') }, 'z'),
          ]).pipe(catchNode.exhaustive({ DENIED: denied })),
        ]));`,
        env,
        [(_, e) => e['count'].set(1)],
      );
      expect(t[0]).toContain('refusé');
      expect(t[0]).not.toContain('<button');
      const [interpreted, compiled] = ledgers.runs;
      // The source was mounted, listeners included, and every one is released.
      expect(interpreted.added.length).toBeGreaterThan(0);
      expect(compiled).toEqual(interpreted);
      expect(compiled.removed.sort()).toEqual(compiled.added.sort());
      // No effect left: a write after destruction reads nothing again.
      for (const made of envs) {
        const before = made['log'].length;
        made['count'].set(9);
        await Promise.resolve();
        expect(made['log']).toHaveLength(before);
      }
    });

    it('destroys an adopted tree once', async () => {
      const ledgers = listenerLedgers();
      await both(
        `export default craftComponent('D', () => { const n = count(); return div({ class: () => 'c' + count(), click: () => log.push('d') }, [p({ title: () => 't' + count(), click: () => log.push('p') }, 'p' + n), span([button({ click: () => log.push('b') }, () => 'v' + count())])]); });`,
        () => {
          ledgers.start();
          return base();
        },
        [(_, e) => e['count'].set(1), (_, e) => e['count'].set(2)],
      );
      const [interpreted, compiled] = ledgers.runs;
      expect(compiled).toEqual(interpreted);
      expect(compiled.added.length).toBe(3);
      expect(compiled.removed.length).toBe(3);
    });
  });
});
describe('compiled source', () => {
  it('declares its plans before a component that precedes an import', () => {
    const { code } = compileTags(
      `import { p } from '@craft-ts/component';\nexport const first = p('un');\nimport 'autre';`,
      'case.ts',
    );
    expect(code.indexOf('const __craftPlan0')).toBeLessThan(
      code.indexOf('export const first'),
    );
  });
  it('leaves a shadowed helper and a refused form as they are', () => {
    const shadow = `import { p } from '@craft-ts/component';\nexport const f = (p: any) => p('un');`;
    expect(compileTags(shadow, 'case.ts').changed).toBe(false);
    const spread = `import { p } from '@craft-ts/component';\nexport const f = (x: any) => p({ ...x }, 'un');`;
    const result = compileTags(spread, 'case.ts');
    expect(result.changed).toBe(false);
    expect(result.reports).toEqual([
      { line: 2, tag: 'p', reason: 'spread or computed property' },
    ]);
  });
});
const REGISTRY = (r: any) =>
  r
    .activeEffects()
    .map((e: any) => JSON.stringify([e.source, e.from]).replace(/#\d+/g, '#n'));
