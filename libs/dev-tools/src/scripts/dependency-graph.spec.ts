import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeDependencyGraph } from './dependency-graph';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function fixture(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'craft-dependency-graph-'));
  temporaryDirectories.push(root);
  await writeFile(
    join(root, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        strict: true,
        skipLibCheck: true,
      },
      include: ['./**/*.ts'],
    }),
    'utf8',
  );
  await Promise.all(
    Object.entries(files).map(async ([path, contents]) => {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), contents, 'utf8');
    }),
  );
  return root;
}

const CRAFT_STUBS = `
declare function craftService(...args: unknown[]): Record<string, (...args: never[]) => unknown>;
declare function provideFnWrapper(warning: string, wrapper: (...args: any[]) => unknown): unknown;
declare function injectNeedle(): unknown;
declare function craftComponent(...args: unknown[]): unknown;
declare function state(...args: unknown[]): unknown;
declare function query(...args: unknown[]): unknown;
declare function mutation(...args: unknown[]): unknown;
declare function craftUnique<T>(value: T): T;
declare function insertQueryCache(...args: unknown[]): unknown;
declare function insertPersisted(...args: unknown[]): unknown;
declare function insertReactOnMutation(...args: unknown[]): unknown;
declare function insertQueryPipe(...args: unknown[]): unknown;
declare function insertSelect(...args: unknown[]): unknown;
declare function craftStateMachine(...args: unknown[]): unknown;
declare function transitionStep(...args: unknown[]): unknown;
declare function initStateMachine(...args: unknown[]): unknown;
declare function source$(...args: unknown[]): unknown;
declare function sourceGroup$(): (...args: unknown[]) => any;
declare function craftEffect(...args: unknown[]): unknown;
declare function craftComputed(...args: unknown[]): unknown;
declare function craftMethod(...args: unknown[]): unknown;
declare function craftExpose(...args: unknown[]): unknown;
declare function craftPipe(...args: unknown[]): unknown;
declare function insertStatePipe(...args: unknown[]): unknown;
declare function on$(...args: unknown[]): unknown;
declare function craftPrivate<T>(generator: T): T;
declare function settled(...args: unknown[]): unknown;
declare function div(...args: unknown[]): unknown;
declare function span(...args: unknown[]): unknown;
declare function button(...args: unknown[]): unknown;
declare function ifNode(...args: unknown[]): unknown;
declare function forNode(...args: unknown[]): unknown;
`;

function nodeByLabel(
  graph: ReturnType<typeof analyzeDependencyGraph>,
  label: string,
) {
  return graph.nodes.filter((node) => node.label === label);
}

function edgesFrom(
  graph: ReturnType<typeof analyzeDependencyGraph>,
  fromLabel: string,
  kind?: string,
) {
  const fromIds = new Set(
    graph.nodes
      .filter((node) => node.label === fromLabel)
      .map((node) => node.id),
  );
  return graph.edges.filter(
    (edge) =>
      fromIds.has(edge.from) && (kind === undefined || edge.kind === kind),
  );
}

function edgeLabels(
  graph: ReturnType<typeof analyzeDependencyGraph>,
  fromLabel: string,
  kind?: string,
) {
  return edgesFrom(graph, fromLabel, kind).map((edge) => {
    const target = graph.nodes.find((node) => node.id === edge.to);
    return `${edge.kind}->${target?.label ?? edge.to}`;
  });
}

describe('analyzeDependencyGraph reactive granularity', () => {
  it('models serverFunction and portableServerFunction declared in a functions.ts file alike', async () => {
    const root = await fixture({
      'functions.ts': `
        declare function serverFunction(...args: unknown[]): unknown;
        declare function portableServerFunction(...args: unknown[]): unknown;
        serverFunction('shop.legacy', {}, { exposure: 'client' });
        portableServerFunction('shop.portable', {}, { exposure: 'client' });
        declare function somethingElse(...args: unknown[]): unknown;
        somethingElse('shop.ignored', {}, { exposure: 'client' });
      `,
    });
    const graph = await analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: join(root, 'tsconfig.json'),
    });
    expect(
      graph.nodes
        .filter((node) => node.kind === 'server-function-family')
        .map((node) => node.details?.['serverFunctionId'])
        .sort(),
    ).toEqual(['shop.legacy', 'shop.portable']);
  });

  it('records service requirements declared inside provideFnWrapper callbacks', async () => {
    const root = await fixture({
      'wrapper.ts': `
        ${CRAFT_STUBS}
        const { RouteContext } = craftService(
          { name: 'RouteContext', providedIn: 'toProvide' },
          function* () { return {}; },
        );
        function* contextForWrapper() { return yield* RouteContext(); }
        const tracingWrapper = function* (factory: (...args: unknown[]) => Generator<unknown, unknown, unknown>, thisArg: unknown, args: unknown[]) {
          injectNeedle();
          const context = yield* contextForWrapper();
          return yield* factory.apply(thisArg, args);
        };
        provideFnWrapper('review DI context', tracingWrapper);
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });
    const wrapper = graph.nodes.find((node) => node.kind === 'fn-wrapper');
    const requirement = graph.edges.find(
      (edge) => edge.from === wrapper?.id && edge.kind === 'depends-on',
    );

    expect(wrapper?.details?.['callbackResolved']).toBe(true);
    expect(wrapper?.details?.['unresolvedInjectionCalls']).toEqual([
      'injectNeedle',
    ]);
    expect(graph.nodes.find((node) => node.id === requirement?.to)?.label).toBe(
      'RouteContext',
    );
    expect(requirement?.proof).toEqual(
      expect.objectContaining({
        symbol: 'RouteContext',
        pattern: 'service helper called in provideFnWrapper callback',
      }),
    );
  });

  it('treats reading a primitive as a dependency, not a call of its methods', async () => {
    const root = await fixture({
      'cart.ts': `
        ${CRAFT_STUBS}
        declare function serverFunction(id: string): unknown;
        declare function createServerFunctionClient<T>(id: T): (...args: any[]) => Generator<unknown, unknown, unknown>;
        const addLineFunction = serverFunction('ecommerce.cart.addLine');
        const removeLineFunction = serverFunction('ecommerce.cart.removeLine');
        const rawAddLine = createServerFunctionClient(craftUnique('ecommerce.cart.addLine'));
        const rawRemoveLine = createServerFunctionClient(craftUnique('ecommerce.cart.removeLine'));
        const { Cart } = craftService({ name: 'Cart', providedIn: 'global' }, function* () {
          const cartLines = yield* state('cartLines', [] as number[], function* ({ set }) {
            yield* craftMethod('add', function* (line: number) { yield* rawAddLine({ line }); yield* set([line]); });
            yield* craftMethod('remove', function* (line: number) { yield* rawRemoveLine({ line }); });
          });
          yield* craftComputed('cartCount', function* () {
            return (yield* cartLines()).length;
          });
          yield* craftEffect('addOnStart', function* () {
            yield* cartLines.add(1);
          });
        });
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });
    expect(edgeLabels(graph, 'craftComputed:cartCount', 'calls')).toEqual([]);
    expect(
      edgeLabels(graph, 'craftComputed:cartCount', 'depends-on'),
    ).toContain('depends-on->state:cartLines');
    // A real member call reaches that member's server function only.
    const effectCalls = edgeLabels(graph, 'craftEffect:addOnStart', 'calls');
    expect(effectCalls).not.toContain('calls->ecommerce.cart.removeLine');
  });

  it('follows server-function wrappers through craftUnique and createServerFunctionClient', async () => {
    const root = await fixture({
      'session.ts': `
        ${CRAFT_STUBS}
        declare function serverFunction(id: string): unknown;
        declare function createServerFunctionClient<T>(id: T): (...args: any[]) => Generator<unknown, unknown, unknown>;
        const login = serverFunction('ecommerce.auth.login');
        const rawLogin = createServerFunctionClient(craftUnique('ecommerce.auth.login'));
        function* signIn(input: unknown) { return yield* rawLogin(input); }
        const { Session } = craftService({ name: 'Session', providedIn: 'global' }, function* () {
          const currentSession = yield* state('currentSession', undefined as unknown, function* ({ set }) {
            yield* craftMethod('open', (value: unknown) => set(value));
          });
          yield* query('signInProcess', {
            method: (input: unknown) => input,
            loader: function* ({ params }) {
              const result = yield* signIn(params);
              yield* currentSession.open(result);
              return result;
            },
          });
          yield* craftComputed('isStaff', function* () { return yield* currentSession(); });
        });
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });
    expect(edgeLabels(graph, 'craftComputed:isStaff', 'depends-on')).toContain(
      'depends-on->state:currentSession',
    );
    expect(edgeLabels(graph, 'query:signInProcess', 'writes')).toContain(
      'writes->state:currentSession',
    );
    expect(edgeLabels(graph, 'query:signInProcess', 'calls')).toContain(
      'calls->ecommerce.auth.login',
    );
  });

  it('finds the server function of a call whatever the calls before it went through', async () => {
    const root = await fixture({
      'cart.ts': `
        ${CRAFT_STUBS}
        declare function serverFunction(id: string): unknown;
        declare function createServerFunctionClient<T>(id: T): (...args: any[]) => Generator<unknown, unknown, unknown>;
        serverFunction('cart.add');
        serverFunction('cart.remove');
        const rawAdd = createServerFunctionClient(craftUnique('cart.add'));
        const rawRemove = createServerFunctionClient(craftUnique('cart.remove'));
        const lines: any = state('lines', [], function* () {
          return {
            add: function* () { yield* rawAdd(); },
            remove: function* () { yield* rawRemove(); },
            clear: function* () {},
          };
        });
        function* clearLines(): any { yield* lines.clear(); }
        function* local(): any {}
        // Each calls the other: 'even' is still being followed when 'odd' is.
        function* even(): any { yield* odd(); yield* rawAdd(); }
        function* odd(): any { yield* even(); }
        const { Cart } = craftService({ name: 'Cart', providedIn: 'global' }, function* () {
          yield* craftEffect('clears', function* () { yield* clearLines(); });
          yield* craftEffect('adds', function* () { yield* lines.add(); });
          yield* craftEffect('removes', function* () { yield* lines.remove(); });
          yield* craftEffect('local', function* () { yield* local(); });
          yield* craftEffect('localAgain', function* () { yield* local(); });
          yield* craftEffect('startsEven', function* () { yield* even(); });
          yield* craftEffect('startsOdd', function* () { yield* odd(); });
        });
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });
    const serverCallsOf = (name: string) =>
      edgesFrom(graph, `craftEffect:${name}`, 'calls')
        .filter((edge) => edge.details?.['serverFunction'])
        .map((edge) => graph.nodes.find((node) => node.id === edge.to)?.label);

    expect(serverCallsOf('clears')).toEqual([]);
    expect(serverCallsOf('adds')).toEqual(['cart.add']);
    expect(serverCallsOf('removes')).toEqual(['cart.remove']);
    expect(serverCallsOf('local')).toEqual([]);
    expect(serverCallsOf('localAgain')).toEqual([]);
    expect(serverCallsOf('startsEven')).toEqual(['cart.add']);
    expect(serverCallsOf('startsOdd')).toEqual(['cart.add']);
  });

  it('reads the methods an insertion exposes from what it yields', async () => {
    const root = await fixture({
      'counter.ts': `
        ${CRAFT_STUBS}

        const { Counter } = craftService(
          { name: 'Counter', providedIn: 'global' },
          function* () {
            const count = yield* state('count', 0, function* (context) {
              yield* craftMethod('increment', () => context.update((value: number) => value + 1));
              yield* craftExpose('reset', () => context.set(0));
              yield* craftExpose('label', 'count');
              yield* craftPrivate(craftMethod('hidden', () => context.set(42)));
              yield* on$(source$('tick$'), () => context.set(1));
              yield* craftPipe(context, function* ({ set }: any) {
                yield* craftMethod('clear', () => set(0));
              });
            });
            yield* craftMethod('bump', function* () {
              yield* count.increment();
            });
          },
        );
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    const [count] = nodeByLabel(graph, 'state:count');
    expect(
      [...((count?.details?.['exposedMethods'] as string[]) ?? [])].sort(),
    ).toEqual(['clear', 'increment', 'reset']);
    // A craftExpose in an insertion is a member of the state, not of the service.
    expect(nodeByLabel(graph, 'Counter.reset')).toEqual([]);
    expect(nodeByLabel(graph, 'Counter.label')).toEqual([]);
    expect(edgeLabels(graph, 'craftMethod:bump', 'writes')).toContain(
      'writes->state:count',
    );
  });

  it('reads primitives a service yields, including private ones', async () => {
    const root = await fixture({
      'todo.ts': `
        ${CRAFT_STUBS}

        const { Todo } = craftService(
          { name: 'Todo', providedIn: 'global' },
          function* () {
            const draft = yield* craftPrivate(state('draft', ''));
            const items = yield* state('items', []);
            yield* craftComputed('count', function* () {
              return (yield* items()).length + (yield* draft()).length;
            });
          },
        );
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    expect(nodeByLabel(graph, 'state:draft')).toHaveLength(1);
    expect(nodeByLabel(graph, 'state:items')).toHaveLength(1);
    expect(edgeLabels(graph, 'craftComputed:count', 'depends-on')).toEqual(
      expect.arrayContaining([
        'depends-on->state:items',
        'depends-on->state:draft',
      ]),
    );
  });

  it('does not treat object property names as reactive dependencies', async () => {
    const root = await fixture({
      'replay.ts': `
        ${CRAFT_STUBS}

        const { Review } = craftService(
          { name: 'Review', providedIn: 'function' },
          function* () {
            const chrome = craftComputed('chrome', () => []);
            const replay = craftComputed('replay', function* () {
              return { chrome: [] };
            });
            return { chrome, replay };
          },
        );
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    expect(
      edgeLabels(graph, 'craftComputed:replay', 'depends-on'),
    ).not.toContain('depends-on->craftComputed:chrome');
  });

  it('resolves yield* state() to the enclosing state when several states exist', async () => {
    const root = await fixture({
      'pixels.ts': `
        ${CRAFT_STUBS}

        const PixelArt = craftComponent('PixelArt', function* () {
          const ui = yield* state('ui', { color: '#000' });
          const cells = yield* state('cells', [], function* ({ state }) {
            yield* craftComputed('paintedCount', function* () {
              return (yield* state()).length;
            });
          });
          return div([
            span(function* () { return yield* cells.paintedCount(); }),
            span(function* () { return yield* ui(); }),
          ]);
        });
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    expect(nodeByLabel(graph, 'state:state')).toHaveLength(0);
    expect(
      edgeLabels(graph, 'craftComputed:paintedCount', 'depends-on'),
    ).toContain('depends-on->state:cells');
    expect(
      edgeLabels(graph, 'craftComputed:paintedCount', 'depends-on'),
    ).not.toContain('depends-on->state:ui');
  });

  it('links craftComputed yield* state() to the enclosing state, not a new state primitive', async () => {
    const root = await fixture({
      'counter.ts': `
        ${CRAFT_STUBS}

        const { Counter } = craftService(
          { name: 'Counter', providedIn: 'function' },
          function* () {
            const count = yield* state('count', 0, function* ({ state, update }) {
              yield* craftComputed('doubled', function* () {
                return (yield* state()) * 2;
              });
              yield* craftMethod('increment', () => update((value) => value + 1));
            });
            return { count };
          },
        );
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    expect(nodeByLabel(graph, 'state:count')).toHaveLength(1);
    expect(nodeByLabel(graph, 'state:state')).toHaveLength(0);
    expect(nodeByLabel(graph, 'craftComputed:doubled')).toHaveLength(1);
    expect(edgeLabels(graph, 'state:count', 'contains')).toContain(
      'contains->craftComputed:doubled',
    );
    expect(edgeLabels(graph, 'craftComputed:doubled', 'depends-on')).toContain(
      'depends-on->state:count',
    );
  });

  it('follows a local that renames a primitive of a service', async () => {
    const root = await fixture({
      'desk.ts': `
        ${CRAFT_STUBS}

        const { Desk } = craftService(
          { name: 'Desk', providedIn: 'global' },
          function* () {
            const productDraft = yield* state('productDraft', '', function* ({ set }) {
              yield* craftMethod('open', () => set('open'));
              yield* craftMethod('close', () => set(''));
              yield* craftMethod('rename', () => set('name'));
              yield* craftMethod('forgotten', () => set('never'));
            });
            return { productDraft };
          },
        );

        const DeskView = craftComponent('DeskView', function* () {
          const desk = yield* Desk();
          const draft = desk.productDraft;
          const again = draft;
          const { productDraft: renamed } = desk;
          const title = craftComputed('title', function* () {
            return yield* draft();
          });
          const shadow = (draft: { forgotten(): void }) => draft.forgotten();
          return div([
            span(function* () { return yield* title(); }),
            button({ *click() { yield* draft.open(); } }, ['open']),
            button({ *click() { yield* again.close(); } }, ['close']),
            button({ *click() { yield* renamed.rename(); } }, ['rename']),
            button({ click() { shadow({ forgotten() {} }); } }, ['other']),
          ]);
        });
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    expect(edgeLabels(graph, 'craftComputed:title', 'depends-on')).toContain(
      'depends-on->state:productDraft',
    );
    expect(edgeLabels(graph, 'DeskView', 'calls').sort()).toEqual([
      'calls->craftMethod:close',
      'calls->craftMethod:open',
      'calls->craftMethod:rename',
    ]);
  });

  it('tracks query resource readers and nested computed-to-computed dependencies', async () => {
    const root = await fixture({
      'search.ts': `
        ${CRAFT_STUBS}

        const { Search } = craftService(
          { name: 'Search', providedIn: 'function' },
          function* () {
            const results = yield* query('results', () => Promise.resolve([]), function* ({ resource }) {
              yield* craftComputed('isLoading', function* () {
                return yield* resource.isLoading();
              });
              yield* craftComputed('hasResults', function* () {
                return ((yield* resource.value())?.length ?? 0) > 0;
              });
            });
            const showEmpty = craftComputed('showEmpty', function* () {
              return !(yield* results.isLoading()) && !(yield* results.hasResults());
            });
            return { results, showEmpty };
          },
        );
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    expect(nodeByLabel(graph, 'query:results')).toHaveLength(1);
    expect(edgeLabels(graph, 'craftComputed:isLoading')).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/depends-on->.*isLoading/),
      ]),
    );
    expect(edgeLabels(graph, 'craftComputed:hasResults')).toEqual(
      expect.arrayContaining([expect.stringMatching(/depends-on->.*value/)]),
    );
    expect(edgeLabels(graph, 'craftComputed:showEmpty', 'depends-on')).toEqual(
      expect.arrayContaining([
        'depends-on->craftComputed:isLoading',
        'depends-on->craftComputed:hasResults',
      ]),
    );
  });

  describe('resolves reads by TypeScript symbol, not by name (#43)', () => {
    const TYPED_STUBS = `
      type Reader<T> = () => Generator<unknown, T, unknown>;
      declare function craftService<O>(
        config: unknown,
        factory: () => Generator<unknown, O, unknown>,
      ): Record<string, () => Generator<unknown, O, unknown>>;
      declare function state<T>(name: string, initial: T): Generator<unknown, Reader<T>, unknown>;
      declare function state<T, I>(
        name: string,
        initial: T,
        insertion: (context: { state: Reader<T> }) => Generator<unknown, I, unknown>,
      ): Generator<unknown, Reader<T> & I, unknown>;
      declare function craftComputed<T>(
        name: string,
        compute: () => Generator<unknown, T, unknown>,
      ): Generator<unknown, Reader<T>, unknown>;
    `;

    function analyze(root: string) {
      return analyzeDependencyGraph({
        rootDir: root,
        tsConfigFilePath: 'tsconfig.json',
      });
    }

    function readsOf(
      graph: ReturnType<typeof analyzeDependencyGraph>,
      label: string,
    ) {
      return edgeLabels(graph, label).filter((edge) =>
        /^(calls|depends-on)->/.test(edge),
      );
    }

    it('does not link a state value field to a computed of the same name', async () => {
      const root = await fixture({
        'search.ts': `
          ${TYPED_STUBS}
          export const { Search } = craftService(
            { name: 'Search', providedIn: 'global' },
            function* () {
              const draft = yield* state('draft', { text: '' });
              yield* craftComputed('text', function* () {
                return (yield* draft()).text;
              });
              // Reads the text field of the state's value: no computed is called.
              yield* craftComputed('submitDisabled', function* () {
                return (yield* draft()).text.trim().length < 2;
              });
              yield* craftComputed('localDisabled', function* () {
                const value = yield* draft();
                return value.text.length < 2;
              });
            },
          );
        `,
      });

      const graph = analyze(root);

      expect(readsOf(graph, 'craftComputed:submitDisabled')).toEqual([
        'depends-on->state:draft',
      ]);
      expect(readsOf(graph, 'craftComputed:localDisabled')).toEqual([
        'depends-on->state:draft',
      ]);
    });

    it('does not link a local name that shadows a computed', async () => {
      const root = await fixture({
        'search.ts': `
          ${TYPED_STUBS}
          export const { Search } = craftService(
            { name: 'Search', providedIn: 'global' },
            function* () {
              const draft = yield* state('draft', '');
              const text = yield* craftComputed('text', function* () {
                return yield* draft();
              });
              yield* craftComputed('label', function* () {
                const echo = (text: string) => text;
                return echo(yield* draft());
              });
              return { text };
            },
          );
        `,
      });

      const graph = analyze(root);

      expect(readsOf(graph, 'craftComputed:label')).toEqual([
        'depends-on->state:draft',
      ]);
    });

    it('still links genuine reads of the computed', async () => {
      const root = await fixture({
        'search.ts': `
          ${TYPED_STUBS}
          export const { Search } = craftService(
            { name: 'Search', providedIn: 'global' },
            function* () {
              const draft = yield* state('draft', { text: '' });
              const text = yield* craftComputed('text', function* () {
                return (yield* draft()).text;
              });
              yield* craftComputed('shout', function* () {
                return (yield* text()).toUpperCase();
              });
              return { text };
            },
          );
          export const { Results } = craftService(
            { name: 'Results', providedIn: 'global' },
            function* () {
              yield* craftComputed('summary', function* () {
                return (yield* (yield* Search()).text()).length;
              });
              yield* craftComputed('initial', function* () {
                const { text } = yield* Search();
                return (yield* text()).charAt(0);
              });
              const text = (yield* Search()).text;
              yield* craftComputed('echo', function* () {
                return yield* text();
              });
              return {};
            },
          );
        `,
      });

      const graph = analyze(root);

      expect(readsOf(graph, 'craftComputed:shout')).toEqual([
        'depends-on->craftComputed:text',
      ]);
      expect(readsOf(graph, 'craftComputed:summary')).toContain(
        'depends-on->craftComputed:text',
      );
      expect(readsOf(graph, 'craftComputed:initial')).toEqual(
        expect.arrayContaining([
          expect.stringMatching(/->craftComputed:text$/),
        ]),
      );
      expect(readsOf(graph, 'craftComputed:echo')).toEqual(
        expect.arrayContaining([
          expect.stringMatching(/->craftComputed:text$/),
        ]),
      );
    });

    it('reads the same members through the instance as through a local', async () => {
      const root = await fixture({
        'board.ts': `
          ${TYPED_STUBS}
          export const { Board } = craftService(
            { name: 'Board', providedIn: 'global' },
            function* () {
              const machine = yield* state('machine', '', function* () {
                yield* craftComputed('step', function* () { return 'todo'; });
                yield* craftMethod('finish', () => undefined);
              });
              const save = yield* craftMethod('save', () => undefined);
              return { machine, save };
            },
          );
          export const { Panel } = craftService(
            { name: 'Panel', providedIn: 'global' },
            function* () {
              yield* craftComputed('direct', function* () {
                return yield* (yield* Board()).machine.step();
              });
              yield* craftComputed('local', function* () {
                const { machine } = yield* Board();
                return yield* machine.step();
              });
              yield* craftMethod('finishDirect', function* () {
                yield* (yield* Board()).machine.finish();
              });
              yield* craftMethod('saveDirect', function* () {
                yield* (yield* Board()).save();
              });
              return {};
            },
          );
        `,
      });

      const graph = analyze(root);

      expect(readsOf(graph, 'craftComputed:local')).toContain(
        'depends-on->craftComputed:step',
      );
      expect(readsOf(graph, 'craftComputed:direct')).toContain(
        'depends-on->craftComputed:step',
      );
      expect(readsOf(graph, 'craftMethod:finishDirect')).toContain(
        'calls->craftMethod:finish',
      );
      expect(readsOf(graph, 'craftMethod:saveDirect')).toContain(
        'calls->craftMethod:save',
      );
    });

    it('follows destructured readers to the primitive they hold', async () => {
      const root = await fixture({
        'search.ts': `
          ${TYPED_STUBS}
          export const { Search } = craftService(
            { name: 'Search', providedIn: 'global' },
            function* () {
              const text = yield* craftComputed('text', function* () {
                return 'a';
              });
              const context = { text };
              yield* craftComputed('fromContext', function* () {
                const { text } = context;
                return (yield* text()).length;
              });
              // The insertion context's reader, renamed after the state.
              yield* state('draft', { text: '' }, function* ({ state: draft }) {
                yield* craftComputed('size', function* () {
                  return (yield* draft()).text.length;
                });
              });
            },
          );
        `,
      });

      const graph = analyze(root);

      expect(readsOf(graph, 'craftComputed:fromContext')).toEqual(
        expect.arrayContaining([
          expect.stringMatching(/->craftComputed:text$/),
        ]),
      );
      expect(readsOf(graph, 'craftComputed:size')).toEqual([
        'depends-on->state:draft',
      ]);
    });
  });

  it('records template reads of states/computeds and method calls', async () => {
    const root = await fixture({
      'view.ts': `
        ${CRAFT_STUBS}

        const { Counter } = craftService(
          { name: 'Counter', providedIn: 'function' },
          function* () {
            const count = yield* state('count', 0, function* ({ state, update }) {
              yield* craftComputed('doubled', function* () {
                return (yield* state()) * 2;
              });
              yield* craftMethod('increment', () => update((value) => value + 1));
            });
            return { count };
          },
        );

        const CounterView = craftComponent('CounterView', function* () {
          const { count } = yield* Counter();
          const label = craftComputed('label', function* () {
            return \`n=\${yield* count()}\`;
          });
          const bump = craftMethod('bump', function* () {
            yield* count.increment();
          });
          return div([
            ifNode(label, () => span(function* () { return yield* label(); })),
            span(function* () { return yield* count.doubled(); }),
            button({ *click() { yield* bump(); } }, ['+']),
            button({ *click() { yield* count.increment(); } }, ['inc']),
          ]);
        });
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    expect(edgeLabels(graph, 'craftComputed:label', 'depends-on')).toContain(
      'depends-on->state:count',
    );
    expect(edgeLabels(graph, 'craftMethod:bump')).toEqual(
      expect.arrayContaining([expect.stringMatching(/calls->.*increment/)]),
    );

    const templateReads = graph.edges.filter(
      (edge) =>
        edge.kind === 'uses-property' &&
        String(edge.details?.['usage'] ?? '').includes('template'),
    );
    const templateCalls = graph.edges.filter(
      (edge) =>
        edge.kind === 'calls' &&
        String(edge.details?.['usage'] ?? '').includes('template'),
    );
    const readLabels = templateReads.map((edge) => {
      const target = graph.nodes.find((node) => node.id === edge.to);
      return target?.label;
    });
    const callLabels = templateCalls.map((edge) => {
      const target = graph.nodes.find((node) => node.id === edge.to);
      return target?.label;
    });

    expect(readLabels).toEqual(
      expect.arrayContaining(['craftComputed:label', 'craftComputed:doubled']),
    );
    expect(callLabels).toEqual(
      expect.arrayContaining([
        'craftMethod:bump',
        expect.stringMatching(/increment/),
      ]),
    );
  });
});

describe('analyzeDependencyGraph architecture facts', () => {
  it('records browserBoundary on craftService nodes', async () => {
    const root = await fixture({
      'storage.ts': `
        ${CRAFT_STUBS}

        const { LocalStore } = craftService(
          { name: 'LocalStore', providedIn: 'global', browserBoundary: true },
          () => ({}),
        );

        const { Counter } = craftService(
          { name: 'Counter', providedIn: 'global' },
          () => ({}),
        );
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    expect(
      nodeByLabel(graph, 'LocalStore')[0]?.details?.['browserBoundary'],
    ).toBe(true);
    expect(nodeByLabel(graph, 'Counter')[0]?.details?.['browserBoundary']).toBe(
      false,
    );
  });

  it('records the routes a collection builds at run time', async () => {
    const root = await fixture({
      'app.ts': `
        ${CRAFT_STUBS}
        declare function craftRoutes(...args: unknown[]): unknown;
        declare function craftRoute(...args: unknown[]): unknown;
        declare const pages: { path: string; next?: string }[];

        const { User, provideUser } = craftService(
          { name: 'User', providedIn: 'toProvide' },
          () => ({}),
        );

        export const pageRoutes = craftRoutes(
          'page',
          pages.map(({ path, next }) =>
            next
              ? craftRoute(path, { redirectTo: next })
              : craftRoute(path, { data: {}, providers: [provideUser()] }),
          ),
        );
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    const routes = graph.nodes.filter((node) => node.kind === 'route');
    expect(routes.map((node) => node.label)).toEqual(['page:<dynamic>']);
    expect(edgeLabels(graph, 'page:<dynamic>', 'provides')).toContain(
      'provides->User',
    );
  });

  it('records provides edges from route and component providers', async () => {
    const root = await fixture({
      'app.ts': `
        ${CRAFT_STUBS}
        declare function craftRoutes(...args: unknown[]): unknown;
        declare function craftRoute(...args: unknown[]): unknown;
        import { withProviders } from '@craft-ts/core';

        const { User, provideUser } = craftService(
          { name: 'User', providedIn: 'toProvide' },
          () => ({}),
        );

        const { Cart, provideCart } = craftService(
          { name: 'Cart', providedIn: 'toProvide' },
          () => ({}),
        );

        const Checkout = craftComponent(
          'Checkout',
          () => div([]),
        ).pipe(withProviders(() => [provideCart()]));

        export const appRoutes = craftRoutes('appRoutes', [
          craftRoute('/admin', { path: '/admin', providers: [provideUser()] }),
          craftRoute('/shop', {}).withProviders(() => [provideCart()]),
        ]);
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    expect(edgeLabels(graph, 'appRoutes:/admin', 'provides')).toContain(
      'provides->User',
    );
    expect(edgeLabels(graph, 'appRoutes:/shop', 'provides')).toEqual([
      'provides->Cart',
    ]);
    expect(edgeLabels(graph, 'Checkout', 'provides')).toContain(
      'provides->Cart',
    );
  });

  it('promotes Craft HTTP client usages to http-endpoint nodes', async () => {
    const root = await fixture({
      'api.ts': `
        ${CRAFT_STUBS}
        declare const CraftHttpClient: {
          get(config: (helpers: { response: () => unknown }) => { url: string }): unknown;
        };
        declare const CraftBinaryHttpClient: {
          put(config: (helpers: { response: () => unknown }) => { url: string }): unknown;
        };

        const { UsersApi } = craftService(
          { name: 'UsersApi', providedIn: 'global', browserBoundary: true },
          function* () {
            const users = yield* CraftHttpClient.get(({ response }) => ({
              url: 'users',
              success: response(),
            }));
            const upload = yield* CraftBinaryHttpClient.put(({ response }) => ({
              url: 'uploads',
              success: response(),
            }));
            return { users, upload };
          },
        );
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    const endpoint = graph.nodes.find((node) => node.kind === 'http-endpoint');
    expect(endpoint?.label).toBe('GET users');
    expect(endpoint?.details?.['method']).toBe('GET');
    expect(endpoint?.details?.['url']).toBe('users');
    expect(endpoint?.filePath).toContain('api.ts');
    expect(endpoint?.line).toEqual(expect.any(Number));
    expect(endpoint?.details?.['callSites']).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          filePath: 'api.ts',
          line: expect.any(Number),
        }),
      ]),
    );
    expect(edgeLabels(graph, 'UsersApi', 'calls')).toEqual(
      expect.arrayContaining(['calls->GET users']),
    );
    expect(graph.nodes.map((node) => node.label)).toContain('PUT uploads');
    expect(edgeLabels(graph, 'UsersApi', 'calls')).toContain(
      'calls->PUT uploads',
    );
  });

  it('follows a named HTTP client to its endpoints and the services its headers read', async () => {
    const root = await fixture({
      'http.ts': `
        ${CRAFT_STUBS}
        declare function craftHttpClient(...args: unknown[]): Record<string, any>;
        const API = 'https://api.example.com/v1';

        export const { Session } = craftService(
          { name: 'Session', providedIn: 'global' },
          function* () {
            return { token: yield* state('token', '') };
          },
        );

        export const { ShopHttp } = craftHttpClient(
          { name: 'ShopHttp', baseUrl: API },
          function* () {
            return { Authorization: yield* Session.token() };
          },
        );

        export const { PublicHttp } = craftHttpClient({
          name: 'PublicHttp',
          baseUrl: '/api',
        });
      `,
      'shop.ts': `
        import { PublicHttp, ShopHttp as Http } from './http';
        ${CRAFT_STUBS}

        const { Shop } = craftService(
          { name: 'Shop', providedIn: 'global' },
          function* () {
            return {
              products: yield* Http.get(() => ({ url: '/products' })),
              absolute: yield* Http.get(() => ({
                url: 'https://api.example.com/v1/carts',
              })),
              upload: yield* Http.putBinary(() => ({ url: '/photo' })),
              add: yield* Http.postBinary(() => ({ url: '/photos' })),
              fix: yield* Http.patchBinary(() => ({ url: '/photo' })),
            };
          },
        );

        const { Status } = craftService(
          { name: 'Status', providedIn: 'global' },
          function* () {
            return { status: yield* PublicHttp.get(() => ({ url: '/status' })) };
          },
        );
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    expect(edgeLabels(graph, 'Shop', 'calls').sort()).toEqual([
      'calls->GET https://api.example.com/v1/carts',
      'calls->GET https://api.example.com/v1/products',
      'calls->PATCH https://api.example.com/v1/photo',
      'calls->POST https://api.example.com/v1/photos',
      'calls->PUT https://api.example.com/v1/photo',
    ]);
    expect(edgeLabels(graph, 'Shop', 'depends-on')).toEqual([
      'depends-on->Session',
    ]);
    expect(edgeLabels(graph, 'Status', 'calls')).toEqual([
      'calls->GET /api/status',
    ]);
    expect(edgeLabels(graph, 'Status', 'depends-on')).toEqual([]);
    expect(() => JSON.stringify(graph)).not.toThrow();
  });

  it('merges craftUnique calls with canonically equal objects into one node', async () => {
    const root = await fixture({
      'app.ts': `
        ${CRAFT_STUBS}

        const { Users } = craftService(
          { name: 'Users', providedIn: 'global' },
          function* () {
            const cached = yield* query(
              'cached',
              {},
              insertQueryCache(craftUnique({ key: 'user', storeName: 'app' })),
            );
            return { cached };
          },
        );

        const { Profile } = craftService(
          { name: 'Profile', providedIn: 'global' },
          function* () {
            const cached = yield* query(
              'cached',
              {},
              insertQueryCache(craftUnique({ storeName: 'app', key: 'user' })),
            );
            return { cached };
          },
        );
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    const uniques = graph.nodes.filter((node) => node.kind === 'unique');
    expect(uniques).toHaveLength(1);
    expect(uniques[0]?.details?.['static']).toBe(true);
    expect(uniques[0]?.details?.['canonical']).toBe(
      '{"key":"user","storeName":"app"}',
    );
    expect(uniques[0]?.details?.['callSites']).toHaveLength(2);
    expect(uniques[0]?.filePath).toContain('app.ts');
    expect(uniques[0]?.line).toEqual(expect.any(Number));
    expect(edgeLabels(graph, 'query:cached', 'calls')).toEqual(
      expect.arrayContaining(['calls->{"key":"user","storeName":"app"}']),
    );
  });

  it('marks a non-literal craftUnique argument as non-static', async () => {
    const root = await fixture({
      'app.ts': `
        ${CRAFT_STUBS}
        const identity = { key: 'user', storeName: 'app' };

        const { Users } = craftService(
          { name: 'Users', providedIn: 'global' },
          function* () {
            const cached = yield* query(
              'cached',
              {},
              insertQueryCache(craftUnique(identity)),
            );
            return { cached };
          },
        );
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    const uniques = graph.nodes.filter((node) => node.kind === 'unique');
    expect(uniques).toHaveLength(1);
    expect(uniques[0]?.details?.['static']).toBe(false);
    expect(uniques[0]?.filePath).toContain('app.ts');
  });

  it('records the source file path on every node', async () => {
    const root = await fixture({
      'users-api.ts': `
        ${CRAFT_STUBS}
        declare const CraftHttpClient: {
          get(config: (helpers: { response: () => unknown }) => { url: string }): unknown;
        };

        export const { UsersApi } = craftService(
          { name: 'UsersApi', providedIn: 'global', browserBoundary: true },
          function* () {
            const users = yield* CraftHttpClient.get(({ response }) => ({
              url: 'users',
              success: response(),
            }));
            return { users };
          },
        );
      `,
      'user-list.ts': `
        ${CRAFT_STUBS}
        import { UsersApi } from './users-api';

        export const { UserList, provideUserList } = craftService(
          { name: 'UserList', providedIn: 'toProvide' },
          function* () {
            yield* UsersApi();
            const list = yield* query(
              'userList',
              {},
              insertQueryCache(craftUnique({ key: 'user-list', storeName: 'shop' })),
            );
            return { list };
          },
        );
      `,
      'admin.ts': `
        ${CRAFT_STUBS}
        import { UserList, provideUserList } from './user-list';
        declare function craftRoutes(...args: unknown[]): unknown;
        declare function craftRoute(...args: unknown[]): unknown;

        const Admin = craftComponent('Admin', function* () {
          yield* UserList();
          return div([]);
        });

        export const appRoutes = craftRoutes('appRoutes', [
          craftRoute('/admin', {
            path: '/admin',
            providers: [provideUserList()],
            loadComponent: () => Promise.resolve(Admin),
          }),
        ]);
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    const missing = graph.nodes.filter((node) => !node.filePath);
    expect(missing.map((node) => `${node.kind}:${node.label}`)).toEqual([]);
    expect(
      graph.nodes.find(
        (node) => node.kind === 'service' && node.label === 'UsersApi',
      )?.filePath,
    ).toContain('users-api.ts');
    expect(
      graph.nodes.find(
        (node) => node.kind === 'component' && node.label === 'Admin',
      )?.filePath,
    ).toContain('admin.ts');
    expect(
      graph.nodes.find((node) => node.kind === 'route')?.filePath,
    ).toContain('admin.ts');
    expect(
      graph.nodes.find((node) => node.kind === 'unique')?.filePath,
    ).toContain('user-list.ts');
    expect(
      graph.nodes.find((node) => node.kind === 'http-endpoint')?.filePath,
    ).toContain('users-api.ts');
  });
});

describe('analyzeDependencyGraph insertions', () => {
  it('links primitive loaders that write an exposed state method', async () => {
    const root = await fixture({
      'session.ts': `
        ${CRAFT_STUBS}

        const { Session } = craftService(
          { name: 'Session', providedIn: 'global' },
          function* () {
            const currentSession = yield* state('currentSession', undefined, function* ({ set }) {
              yield* craftMethod('open', (value: unknown) => set(value));
            });
            yield* query('signInProcess', {
              loader: function* () {
                yield* currentSession.open({ user: 'roma' });
              },
            });
            yield* craftComputed('isStaff', function* () {
              return yield* currentSession();
            });
          },
        );
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });
    const writes = edgesFrom(graph, 'query:signInProcess', 'writes');

    expect(writes).toHaveLength(1);
    expect(graph.nodes.find((node) => node.id === writes[0]?.to)).toMatchObject(
      {
        label: 'state:currentSession',
      },
    );
    expect(writes[0]?.details).toMatchObject({
      operation: 'open',
      via: 'state-method',
    });
  });

  it('links a mutation returned by another service to the consuming query', async () => {
    const root = await fixture({
      'reviews.ts': `
        ${CRAFT_STUBS}

        const { Review } = craftService(
          { name: 'Review', providedIn: 'function' },
          function* () {
            const close = yield* mutation('closeReview', {});
            return { close };
          },
        );

        const ReviewApp = craftComponent('ReviewApp', function* () {
          const { close } = yield* Review();
          const queue = yield* query(
            'reviewQueue',
            {},
            insertReactOnMutation(close, {}),
          );
          return div([String(queue), String(close)]);
        });
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    expect(edgeLabels(graph, 'mutation:closeReview', 'triggers')).toContain(
      'triggers->query:reviewQueue',
    );
  });

  it('links insertReactOnMutation from the mutation to the query', async () => {
    const root = await fixture({
      'users.ts': `
        ${CRAFT_STUBS}

        const { Users } = craftService(
          { name: 'Users', providedIn: 'global' },
          function* () {
            const updateUserName = yield* mutation('updateUserName', {});
            const user = yield* query(
              'user',
              {},
              insertReactOnMutation(updateUserName, {}),
            );
            return { user, updateUserName };
          },
        );
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    expect(edgeLabels(graph, 'mutation:updateUserName', 'triggers')).toContain(
      'triggers->query:user',
    );
  });

  it('links insertReactOnMutation nested in insertQueryPipe', async () => {
    const root = await fixture({
      'users.ts': `
        ${CRAFT_STUBS}

        const { Users } = craftService(
          { name: 'Users', providedIn: 'global' },
          function* () {
            const save = yield* mutation('updateUserName', {});
            const user = yield* query(
              'user',
              {},
              insertQueryPipe(insertReactOnMutation(save, {})),
            );
            return { user, save };
          },
        );
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    expect(edgeLabels(graph, 'mutation:updateUserName', 'triggers')).toContain(
      'triggers->query:user',
    );
  });

  it('marks a persisted primitive and whether craftUnique wraps the identity', async () => {
    const root = await fixture({
      'users.ts': `
        ${CRAFT_STUBS}

        const { Users } = craftService(
          { name: 'Users', providedIn: 'global' },
          function* () {
            const cached = yield* query(
              'cached',
              {},
              insertQueryCache(craftUnique({ key: 'user', storeName: 'app' })),
            );
            const leaked = yield* query(
              'leaked',
              {},
              insertQueryCache({ key: 'leaked', storeName: 'app' }),
            );
            return { cached, leaked };
          },
        );
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    expect(nodeByLabel(graph, 'query:cached')[0]?.details?.['persisted']).toBe(
      true,
    );
    expect(
      nodeByLabel(graph, 'query:cached')[0]?.details?.['persistedUnique'],
    ).toBe(true);
    expect(nodeByLabel(graph, 'query:leaked')[0]?.details?.['persisted']).toBe(
      true,
    );
    expect(
      nodeByLabel(graph, 'query:leaked')[0]?.details?.['persistedUnique'],
    ).toBe(false);
  });

  it('reads an insertPersisted identity like an insertQueryCache one', async () => {
    const root = await fixture({
      'users.ts': `
        ${CRAFT_STUBS}

        const { Users } = craftService(
          { name: 'Users', providedIn: 'global' },
          function* () {
            const kept = yield* query(
              'kept',
              {},
              insertPersisted(craftUnique({ key: 'kept', storeName: 'app' })),
            );
            const leaked = yield* query(
              'leaked',
              {},
              insertPersisted({ key: 'leaked', storeName: 'app' }),
            );
            return { kept, leaked };
          },
        );
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    expect(nodeByLabel(graph, 'query:kept')[0]?.details).toMatchObject({
      persisted: true,
      persistedUnique: true,
    });
    expect(nodeByLabel(graph, 'query:leaked')[0]?.details).toMatchObject({
      persisted: true,
      persistedUnique: false,
    });
  });

  it('tells a persisted insertQueryCache from a memory one by the identity in the call', async () => {
    const root = await fixture({
      'users.ts': `
        ${CRAFT_STUBS}

        const identity = craftUnique({ key: 'held', storeName: 'app' });
        const bareIdentity = { key: 'bare', storeName: 'app' };
        const options = { staleTime: 1000 };

        const { Users } = craftService(
          { name: 'Users', providedIn: 'global' },
          function* () {
            yield* query('memoryEmpty', {}, insertQueryCache());
            yield* query('memoryOptions', {}, insertQueryCache({ staleTime: 1000, gcTime: 5000 }));
            yield* query('memoryVariable', {}, insertQueryCache(options));
            yield* query('persistedHeld', {}, insertQueryCache(identity, options));
            yield* query('persistedInline', {}, insertQueryCache(craftUnique({ key: 'inline', storeName: 'app' }), { staleTime: 1 }));
            yield* query('persistedBare', {}, insertQueryCache(bareIdentity, options));
            yield* query('persistedBareLiteral', {}, insertQueryCache({ key: 'lit', storeName: 'app' }, options));
            yield* query('inPipe', {}, insertQueryPipe(insertQueryCache(), insertQueryCache(craftUnique({ key: 'piped', storeName: 'app' }))));
          },
        );
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });
    const detail = (label: string, key: string) =>
      nodeByLabel(graph, `query:${label}`)[0]?.details?.[key];

    for (const memory of ['memoryEmpty', 'memoryOptions', 'memoryVariable']) {
      expect(detail(memory, 'persisted'), memory).toBeUndefined();
      expect(detail(memory, 'persistedUnique'), memory).toBeUndefined();
    }
    for (const unique of ['persistedHeld', 'persistedInline', 'inPipe']) {
      expect(detail(unique, 'persisted'), unique).toBe(true);
      expect(detail(unique, 'persistedUnique'), unique).toBe(true);
    }
    for (const bare of ['persistedBare', 'persistedBareLiteral']) {
      expect(detail(bare, 'persisted'), bare).toBe(true);
      expect(detail(bare, 'persistedUnique'), bare).toBe(false);
    }
  });

  it('attributes CraftHttpClient calls inside craftEffect to the effect node', async () => {
    const root = await fixture({
      'sync.ts': `
        ${CRAFT_STUBS}
        declare const CraftHttpClient: {
          get(config: (helpers: { response: () => unknown }) => { url: string }): unknown;
        };

        const { Sync } = craftService(
          { name: 'Sync', providedIn: 'global' },
          function* () {
            const poll = craftEffect('poll', function* () {
              yield* CraftHttpClient.get(({ response }) => ({
                url: 'users',
                success: response(),
              }));
            });
            return { poll };
          },
        );
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    expect(edgeLabels(graph, 'craftEffect:poll', 'calls')).toContain(
      'calls->GET users',
    );
  });

  it('records a craftEffect that calls a mutation', async () => {
    const root = await fixture({
      'sync.ts': `
        ${CRAFT_STUBS}

        const { Sync } = craftService(
          { name: 'Sync', providedIn: 'global' },
          function* () {
            const save = yield* mutation('save', {});
            const poll = craftEffect('poll', function* () {
              yield* save();
            });
            return { save, poll };
          },
        );
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    expect(edgeLabels(graph, 'craftEffect:poll')).toEqual(
      expect.arrayContaining([expect.stringMatching(/->mutation:save/)]),
    );
  });

  it('indexes insertSelect under the enclosing state', async () => {
    const root = await fixture({
      'grid.ts': `
        ${CRAFT_STUBS}

        const { Grid } = craftService(
          { name: 'Grid', providedIn: 'global' },
          function* () {
            const cells = yield* state(
              'cells',
              [],
              insertSelect('cell', function* () {}),
              insertSelect('cell', function* () {}),
            );
            return { cells };
          },
        );
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    expect(nodeByLabel(graph, 'insertSelect:cell')).toHaveLength(2);
    expect(edgeLabels(graph, 'state:cells', 'contains')).toEqual(
      expect.arrayContaining(['contains->insertSelect:cell']),
    );
  });

  it('hosts the primitives a craftStateMachine declares', async () => {
    const root = await fixture({
      'editor.ts': `
        ${CRAFT_STUBS}

        const Editor = craftComponent('Editor', function* () {
            const machine = yield* craftStateMachine(
              'editor',
              function* () {
                const draft = yield* state('draft', '');
                const save = yield* mutation('save', {});
                return { draft, save };
              },
              function* (context, transit) {
                return {
                  reading: transitionStep(function* () {
                    yield* initStateMachine(() => transit());
                  }),
                };
              },
              function* () {
                return { reading: {} };
              },
              function* ({ currentStep }) {
                yield* craftComputed('isReading', () => currentStep());
              },
            );
            return div([String(machine)]);
        });
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    expect(nodeByLabel(graph, 'craftStateMachine:editor')).toHaveLength(1);

    // The component owns the machine…
    expect(edgeLabels(graph, 'Editor', 'contains')).toEqual(
      expect.arrayContaining(['contains->craftStateMachine:editor']),
    );

    // …and the machine owns what it declares, instead of the primitives
    // flattening into the component around it.
    expect(edgeLabels(graph, 'craftStateMachine:editor', 'contains')).toEqual(
      expect.arrayContaining([
        'contains->state:draft',
        'contains->mutation:save',
        'contains->craftComputed:isReading',
      ]),
    );
    expect(edgeLabels(graph, 'Editor', 'contains')).not.toEqual(
      expect.arrayContaining(['contains->state:draft']),
    );
  });

  it('connects a yielded state-machine source emission to its source node', async () => {
    const root = await fixture({
      'editor.ts': `
        ${CRAFT_STUBS}

        const Editor = craftComponent('Editor', function* () {
            const machine = yield* craftStateMachine(
              'editor',
              function* () {
                const change$ = yield* source$<string, 'change$'>('change$');
                return { change$ };
              },
              function* (_context, transit) {
                return {
                  idle: transitionStep(function* () {
                    yield* initStateMachine(() => transit());
                  }),
                };
              },
              function* () {
                return { idle: {} };
              },
              function* ({ context }) {
                return { change$: context.change$ };
              },
            );
            return button({
              *click() {
                yield* machine.change$.emit('next');
              },
            }, ['change']);
        });
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    const writes = edgesFrom(graph, 'Editor', 'writes');
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      details: {
        operation: 'emit',
        exposedThrough: 'state-machine',
      },
    });
    expect(
      writes.some(
        (edge) =>
          graph.nodes.find((node) => node.id === edge.to)?.label ===
          'change$ (source$)',
      ),
    ).toBe(true);
  });

  it('graphs a sourceGroup$ as one source written by each named member', async () => {
    const root = await fixture({
      'boxes.ts': `
        ${CRAFT_STUBS}

        const Boxes = craftComponent('Boxes', function* () {
            const patches$ = sourceGroup$<string[]>()('patches$', [
              'boxSelected',
              'boxMoved',
            ]);
            const boxes = yield* state('boxes', [], function* ({ set }) {
              yield* on$(patches$, (patches) => set(patches));
            });
            return div([
              button({ *click() { patches$.boxSelected(['select']); } }, ['select']),
              button({ *click() { patches$.boxMoved(['move']); } }, ['move']),
            ]);
        });
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    const [group] = nodeByLabel(graph, 'patches$ (sourceGroup$)');
    expect(group).toMatchObject({
      kind: 'source',
      details: { creator: 'sourceGroup$' },
    });
    const writes = edgesFrom(graph, 'Boxes', 'writes').filter(
      (edge) => edge.to === group?.id,
    );
    expect(writes).toHaveLength(1);
    expect(writes[0]?.details).toMatchObject({
      operation: 'emit',
      members: ['boxSelected', 'boxMoved'],
    });
    expect(
      graph.edges.some(
        (edge) => edge.from === group?.id && edge.kind === 'triggers',
      ),
    ).toBe(true);
  });
});

describe('analyzeDependencyGraph service access', () => {
  const accessOf = (
    graph: ReturnType<typeof analyzeDependencyGraph>,
    label: string,
  ) => {
    const details = nodeByLabel(graph, label)[0]?.details;
    return {
      access: details?.['accessCount'],
      provided: details?.['provideCount'],
    };
  };

  it('counts reads of the accessor, not its declaration, provision or type', async () => {
    const root = await fixture({
      'views.ts': `
        ${CRAFT_STUBS}

        export const { UsedView, provideUsedView } = craftService(
          { name: 'usedView', providedIn: 'toProvide' },
          function* () {},
        );
        export const { DeadView, provideDeadView } = craftService(
          { name: 'deadView', providedIn: 'toProvide' },
          function* () {},
        );
        export const { TypeOnlyView } = craftService(
          { name: 'typeOnlyView', providedIn: 'global' },
          function* () {},
        );
      `,
      'page.ts': `
        import { UsedView, provideUsedView, DeadView, provideDeadView, TypeOnlyView } from './views';

        export const providers = [provideUsedView(), provideDeadView()];
        export const label = () => UsedView.title;
        export type Shape = typeof TypeOnlyView;
      `,
      'page.spec.ts': `
        import { DeadView } from './views';
        export const fromATest = DeadView;
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    expect(accessOf(graph, 'usedView')).toEqual({ access: 1, provided: 1 });
    expect(accessOf(graph, 'deadView')).toEqual({ access: 0, provided: 1 });
    expect(accessOf(graph, 'typeOnlyView')).toEqual({ access: 0, provided: 0 });
  });

  it('keeps two services of the same name apart', async () => {
    const root = await fixture({
      'one.ts': `
        ${CRAFT_STUBS}
        export const { Api } = craftService({ name: 'Api', providedIn: 'global' }, function* () {});
      `,
      'two.ts': `
        ${CRAFT_STUBS}
        export const { Api } = craftService({ name: 'Api', providedIn: 'global' }, function* () {});
      `,
      'use.ts': `
        import { Api } from './one';
        export const read = () => Api.list;
      `,
    });

    const graph = analyzeDependencyGraph({
      rootDir: root,
      tsConfigFilePath: 'tsconfig.json',
    });

    const reads = nodeByLabel(graph, 'Api')
      .map((node) => [
        node.filePath?.split('/').pop(),
        node.details?.['accessCount'],
      ])
      .sort();
    expect(reads).toEqual([
      ['one.ts', 1],
      ['two.ts', 0],
    ]);
  });

  describe('links what the call-driven analysis cannot see', () => {
    const VIEWS = `
      ${CRAFT_STUBS}
      export const { StatusView, provideStatusView } = craftService(
        { name: 'statusView', providedIn: 'toProvide' },
        function* () {},
      );
      export const { UnitsView } = craftService(
        { name: 'unitsView', providedIn: 'global' },
        function* () {},
      );
      export const { OtherView, provideOtherView } = craftService(
        { name: 'otherView', providedIn: 'toProvide' },
        function* () {},
      );
    `;

    const edgesBetween = (
      graph: ReturnType<typeof analyzeDependencyGraph>,
      from: string,
      kind: string,
      toLabel: string,
    ) => {
      const fromIds = new Set(nodeByLabel(graph, from).map((n) => n.id));
      const toIds = new Set(
        graph.nodes
          .filter((n) => n.label === toLabel || n.label.endsWith('.' + toLabel))
          .map((n) => n.id),
      );
      return graph.edges.filter(
        (e) => e.kind === kind && fromIds.has(e.from) && toIds.has(e.to),
      );
    };

    it('draws a template read that is not a call, member by member', async () => {
      const root = await fixture({
        'views.ts': VIEWS,
        'badge.ts': `
          ${CRAFT_STUBS}
          import { StatusView } from './views';
          export const Badge = craftComponent('Badge', () =>
            span({}, StatusView.emoji.label),
          );
        `,
      });

      const graph = analyzeDependencyGraph({
        rootDir: root,
        tsConfigFilePath: 'tsconfig.json',
      });

      expect(
        edgesBetween(graph, 'Badge', 'depends-on', 'statusView'),
      ).toHaveLength(1);
      expect(
        edgesBetween(graph, 'Badge', 'uses-property', 'statusView.emoji'),
      ).toHaveLength(1);
      expect(
        edgesBetween(graph, 'Badge', 'uses-property', 'statusView.emoji.label'),
      ).toHaveLength(1);
    });

    it('draws provides for withProviders, and not for a service that is only read', async () => {
      const root = await fixture({
        'views.ts': VIEWS,
        'badge.ts': `
          ${CRAFT_STUBS}
          import { withProviders as bind } from '@craft-ts/core';
          import { StatusView, provideStatusView as installStatus, UnitsView } from './views';
          export const Badge = craftComponent('Badge', () =>
            span({}, StatusView.emoji),
          ).pipe(bind(() => [installStatus({ units: UnitsView() })]));
        `,
      });

      const graph = analyzeDependencyGraph({
        rootDir: root,
        tsConfigFilePath: 'tsconfig.json',
      });

      expect(edgesBetween(graph, 'Badge', 'provides', 'statusView')).toEqual([
        expect.objectContaining({
          details: {
            helper: 'installStatus',
            via: 'withProviders',
          },
        }),
      ]);
      expect(edgesBetween(graph, 'Badge', 'provides', 'unitsView')).toEqual([]);
    });

    it('recognizes a provider renamed by another module', async () => {
      const root = await fixture({
        'views.ts': VIEWS,
        'barrel.ts':
          "export { provideStatusView as wireStatus } from './views';",
        'badge.ts': `
          ${CRAFT_STUBS}
          import { withProviders } from '@craft-ts/core';
          import { wireStatus } from './barrel';
          import * as barrel from './barrel';
          import { StatusView, provideOtherView as other } from './views';
          export const Badge = craftComponent('Badge', () =>
            span({}, StatusView.emoji),
          ).pipe(withProviders(() => [wireStatus()]));
          export const Spaced = craftComponent('Spaced', () => []).pipe(
            withProviders(() => [barrel.wireStatus(), other()]),
          );
        `,
      });

      const graph = analyzeDependencyGraph({
        rootDir: root,
        tsConfigFilePath: 'tsconfig.json',
      });

      expect(edgesBetween(graph, 'Badge', 'provides', 'statusView')).toEqual([
        expect.objectContaining({
          details: { helper: 'wireStatus', via: 'withProviders' },
        }),
      ]);
      expect(
        edgesBetween(graph, 'Spaced', 'provides', 'statusView'),
      ).toHaveLength(1);
      expect(
        edgesBetween(graph, 'Spaced', 'provides', 'otherView'),
      ).toHaveLength(1);
    });

    it('draws provides for the providers of both withDynamicProviders branches', async () => {
      const root = await fixture({
        'views.ts': VIEWS,
        'badge.ts': `
          ${CRAFT_STUBS}
          import { withDynamicProviders } from '@craft-ts/component';
          import { StatusView, provideStatusView, provideOtherView } from './views';
          export const Badge = craftComponent('Badge', () =>
            span({}, StatusView.emoji),
          ).pipe(
            withDynamicProviders(() => ({
              when: () => true,
              then: () => [provideStatusView()],
              else: () => [provideOtherView()],
            })),
          );
        `,
      });

      const graph = analyzeDependencyGraph({
        rootDir: root,
        tsConfigFilePath: 'tsconfig.json',
      });

      expect(edgesBetween(graph, 'Badge', 'provides', 'statusView')).toEqual([
        expect.objectContaining({
          details: expect.objectContaining({ via: 'withDynamicProviders' }),
        }),
      ]);
      expect(edgesBetween(graph, 'Badge', 'provides', 'otherView')).toEqual([
        expect.objectContaining({
          details: expect.objectContaining({ via: 'withDynamicProviders' }),
        }),
      ]);
    });

    it('gives a piped operator to its receiver, and no provision to a `when` read', async () => {
      const root = await fixture({
        'views.ts': VIEWS,
        'view.ts': `
          ${CRAFT_STUBS}
          import { withDynamicProviders } from '@craft-ts/component';
          import { withProviders } from '@craft-ts/component';
          import * as core from '@craft-ts/core';
          import { StatusView, UnitsView, provideStatusView, provideOtherView } from './views';
          export const Child = craftComponent('Child', () => span({}, StatusView.emoji));
          export const Parent = craftComponent('Parent', () =>
            Child.pipe(
              withDynamicProviders(() => ({
                when: function* () {
                  return (yield* UnitsView()) !== undefined;
                },
                then: () => [provideStatusView()],
              })),
            ),
          );
          export const Direct = craftComponent('Direct', () => span({})).pipe(
            withDynamicProviders(() => ({
              when: function* () {
                return (yield* UnitsView()) !== undefined;
              },
              then: () => [provideStatusView()],
            })),
          );
          export const Chained = craftComponent('Chained', () => span({}))
            .pipe(withProviders(() => [provideStatusView()]))
            .pipe(core['withProviders'](() => [provideOtherView()]));
        `,
      });

      const graph = analyzeDependencyGraph({
        rootDir: root,
        tsConfigFilePath: 'tsconfig.json',
      });

      expect(
        edgesBetween(graph, 'Child', 'provides', 'statusView'),
      ).toHaveLength(1);
      expect(edgesBetween(graph, 'Parent', 'provides', 'statusView')).toEqual(
        [],
      );
      expect(edgesBetween(graph, 'Parent', 'provides', 'unitsView')).toEqual(
        [],
      );
      expect(edgesBetween(graph, 'Child', 'provides', 'unitsView')).toEqual([]);
      expect(
        edgesBetween(graph, 'Direct', 'provides', 'statusView'),
      ).toHaveLength(1);
      expect(edgesBetween(graph, 'Direct', 'provides', 'unitsView')).toEqual(
        [],
      );
      expect(
        edgesBetween(graph, 'Chained', 'provides', 'otherView'),
      ).toHaveLength(1);
      expect(
        edgesBetween(graph, 'Chained', 'provides', 'statusView'),
      ).toHaveLength(1);
    });

    it('does not mistake foreign or shadowed operators for provider bindings', async () => {
      const root = await fixture({
        'views.ts': VIEWS,
        'view.ts': `
          ${CRAFT_STUBS}
          import { withProviders as bind } from '@craft-ts/core';
          import * as core from '@craft-ts/core';
          import { withProviders } from './foreign';
          import { provideStatusView } from './views';
          export const Foreign = craftComponent('Foreign', () => []).pipe(withProviders(() => [provideStatusView()]));
          export const WrongModule = craftComponent('WrongModule', () => []).pipe(core.withDynamicProviders(() => ({ when: () => true, then: () => [provideStatusView()] })));
          function create(bind: unknown, core: unknown) {
            return craftComponent('Shadowed', () => [])
              .pipe(bind(() => [provideStatusView()]))
              .pipe(core.withProviders(() => [provideStatusView()]));
          }
        `,
        'foreign.ts':
          'export const withProviders = (callback: unknown) => callback;',
      });
      const graph = analyzeDependencyGraph({
        rootDir: root,
        tsConfigFilePath: 'tsconfig.json',
      });
      for (const component of ['Foreign', 'WrongModule', 'Shadowed']) {
        expect(
          edgesBetween(graph, component, 'provides', 'statusView'),
        ).toEqual([]);
      }
    });

    it('draws provides when withProviders reaches the file through a relative re-export', async () => {
      const root = await fixture({
        'views.ts': VIEWS,
        'ops.ts': "export { withProviders } from '@craft-ts/core';",
        'chained.ts': "export { withProviders as bound } from './ops';",
        'starred.ts': "export * from './ops';",
        'badge.ts': `
          ${CRAFT_STUBS}
          import { withProviders } from './ops';
          import { bound } from './chained';
          import { withProviders as viaStar } from './starred';
          import * as ops from './ops';
          import { provideStatusView, provideOtherView } from './views';
          export const Direct = craftComponent('Direct', () => []).pipe(withProviders(() => [provideStatusView()]));
          export const Chained = craftComponent('Chained', () => []).pipe(bound(() => [provideOtherView()]));
          export const Starred = craftComponent('Starred', () => []).pipe(viaStar(() => [provideOtherView()]));
          export const Namespaced = craftComponent('Namespaced', () => []).pipe(ops.withProviders(() => [provideStatusView()]));
        `,
        // The operator's own file, reached through `export *` only.
        'libs/core/src/lib/with-providers.ts':
          'export const withProviders = (callback: unknown) => callback;',
        'core-barrel.ts': "export * from './libs/core/src/lib/with-providers';",
        'origin.ts': `
          ${CRAFT_STUBS}
          import { withProviders } from './core-barrel';
          import { provideOtherView } from './views';
          export const Origin = craftComponent('Origin', () => []).pipe(withProviders(() => [provideOtherView()]));
        `,
        'foreign-ops.ts': "export { withProviders } from './foreign';",
        'foreign.ts':
          'export const withProviders = (callback: unknown) => callback;',
        'foreign-badge.ts': `
          ${CRAFT_STUBS}
          import { withProviders } from './foreign-ops';
          import { provideStatusView } from './views';
          export const Foreign = craftComponent('Foreign', () => []).pipe(withProviders(() => [provideStatusView()]));
        `,
      });

      const graph = analyzeDependencyGraph({
        rootDir: root,
        tsConfigFilePath: 'tsconfig.json',
      });

      expect(edgeLabels(graph, 'Direct', 'provides')).toEqual([
        'provides->statusView',
      ]);
      expect(edgeLabels(graph, 'Chained', 'provides')).toEqual([
        'provides->otherView',
      ]);
      expect(edgeLabels(graph, 'Starred', 'provides')).toEqual([
        'provides->otherView',
      ]);
      expect(edgeLabels(graph, 'Namespaced', 'provides')).toEqual([
        'provides->statusView',
      ]);
      expect(edgeLabels(graph, 'Origin', 'provides')).toEqual([
        'provides->otherView',
      ]);
      // A re-export of a foreign operator is still foreign.
      expect(edgeLabels(graph, 'Foreign', 'provides')).toEqual([]);
    });

    it('attributes Core providers to the application or primitive scope', async () => {
      const root = await fixture({
        'views.ts': VIEWS,
        'application.ts': `
          ${CRAFT_STUBS}
          import { withProviders } from '@craft-ts/core';
          import { provideStatusView, provideOtherView } from './views';
          declare function craftAppConfig(...args: unknown[]): any;
          declare function provideCraftRootComponent(...args: unknown[]): unknown;
          const Root = craftComponent('Root', function* () {
            const value = yield* query('local', {}).pipe(withProviders(() => [provideStatusView()]));
            return div([]);
          });
          export const config = craftAppConfig()
            .pipe(withProviders(() => [provideOtherView(), provideCraftRootComponent(Root)]));
        `,
      });
      const graph = analyzeDependencyGraph({
        rootDir: root,
        tsConfigFilePath: 'tsconfig.json',
      });
      expect(edgeLabels(graph, 'config', 'provides')).toEqual([
        'provides->otherView',
      ]);
      expect(edgeLabels(graph, 'config', 'renders')).toEqual(['renders->Root']);
      expect(edgeLabels(graph, 'query:local', 'provides')).toEqual([
        'provides->statusView',
      ]);
      expect(edgeLabels(graph, 'Root', 'provides')).toEqual([]);
    });

    it('attributes the providers piped onto a service to the service', async () => {
      const root = await fixture({
        'views.ts': VIEWS,
        'service.ts': `
          ${CRAFT_STUBS}
          import { withProviders } from '@craft-ts/core';
          import { provideStatusView } from './views';
          export const { Checkout } = craftService(
            { name: 'checkout', providedIn: 'toProvide' },
            function* () {},
          ).pipe(withProviders(() => [provideStatusView()]));
        `,
      });
      const graph = analyzeDependencyGraph({
        rootDir: root,
        tsConfigFilePath: 'tsconfig.json',
      });
      expect(edgeLabels(graph, 'checkout', 'provides')).toEqual([
        'provides->statusView',
      ]);
    });

    it('draws a service reading another through an import', async () => {
      const root = await fixture({
        'views.ts': VIEWS,
        'consumer.ts': `
          ${CRAFT_STUBS}
          import { UnitsView } from './views';
          export const { Money } = craftService(
            { name: 'money', providedIn: 'global' },
            function* () {
              const units = yield* UnitsView();
            },
          );
        `,
      });

      const graph = analyzeDependencyGraph({
        rootDir: root,
        tsConfigFilePath: 'tsconfig.json',
      });

      expect(
        edgesBetween(graph, 'money', 'depends-on', 'unitsView').length,
      ).toBeGreaterThan(0);
    });

    it('keeps the proof on the service when a read has no node to own it', async () => {
      const root = await fixture({
        'views.ts': VIEWS,
        'guard.ts': `
          ${CRAFT_STUBS}
          import { UnitsView } from './views';
          export const guard = () => UnitsView.ready;
        `,
      });

      const graph = analyzeDependencyGraph({
        rootDir: root,
        tsConfigFilePath: 'tsconfig.json',
      });

      const details = nodeByLabel(graph, 'unitsView')[0]?.details;
      expect(details?.['accessCount']).toBe(1);
      expect(details?.['unownedAccessCount']).toBe(1);
      expect(details?.['unownedAccessSites']).toEqual([
        expect.objectContaining({ in: 'guard', line: expect.any(Number) }),
      ]);
    });

    it('does not take `other.StatusView` for a read of the service', async () => {
      const root = await fixture({
        'views.ts': VIEWS,
        'alias.ts': `
          export const holder = { StatusView: 1 };
          export const n = holder.StatusView;
        `,
      });

      const graph = analyzeDependencyGraph({
        rootDir: root,
        tsConfigFilePath: 'tsconfig.json',
      });

      expect(
        nodeByLabel(graph, 'statusView')[0]?.details?.['accessCount'],
      ).toBe(0);
    });
  });
});

describe('analyzeDependencyGraph generic components', () => {
  const app = (declaration: string) => `
    const { Rows, provideRows } = craftService(
      { name: 'Rows', providedIn: 'toProvide' },
      function* () {},
    );
    import { withProviders } from '@craft-ts/core';
    declare function craftGenericComponent(...args: unknown[]): unknown;
    declare function callProps(props: unknown): unknown;
    export const Table = ${declaration};
    export const Page = craftComponent('Page', () => div([Table({})]));
  `;
  const template = `function* () {
    const rows = yield* Rows();
    return div([button('open', { click: () => rows.open() })]);
  }`;

  const graphOf = async (declaration: string) => {
    const root = await fixture({
      'app.ts': CRAFT_STUBS + app(declaration),
    });
    const graph = analyzeDependencyGraph({
      tsConfigFilePath: join(root, 'tsconfig.json'),
    });
    // What differs between two roots, or between two spellings of the same
    // declaration, is left out.
    const relativeId = (id: string) => id.split(root).join('');
    return {
      nodes: graph.nodes
        .map((node) => `${node.kind} ${node.label} ${relativeId(node.id)}`)
        .sort(),
      edges: graph.edges
        .map(
          (edge) =>
            `${relativeId(edge.from)} ${edge.kind} ${relativeId(edge.to)}`,
        )
        .sort(),
    };
  };

  it('reads a generic table as it reads the plain one, providers included', async () => {
    const plain = await graphOf(
      `craftComponent('Table', ${template}).pipe(withProviders(() => [provideRows()]))`,
    );
    const generic = await graphOf(
      `craftGenericComponent('Table', ${template}, callProps, { providers: () => [provideRows()] })`,
    );

    expect(plain.edges.some((edge) => / provides .*Rows/.test(edge))).toBe(
      true,
    );
    expect(generic).toEqual(plain);
  });
});
