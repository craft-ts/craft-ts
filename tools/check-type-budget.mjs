#!/usr/bin/env node
/**
 * Type-cost budget for component composition (issue #40).
 *
 * A component type used to carry the whole tree its template rendered, so a
 * chain of 7–8 nested components hit TS2589 and the DI proof degraded. This
 * script keeps that from coming back: it generates compositions on the fly,
 * type-checks each one with `tsc --extendedDiagnostics`, and fails when
 *
 * - a fixture does not compile (TS2589, TS2321, TS7056, or a DI proof that no
 *   longer matches — every fixture asserts its proof with a typed constant);
 * - the cost of one more level of nesting exceeds its budget. The slope is
 *   measured between two depths, so it is independent of the fixed cost of
 *   loading the libraries and of the machine;
 * - the total instantiation count of a fixture exceeds its budget.
 *
 * Beyond component chains, it also budgets the other type-heavy shapes of the
 * API: a `query` whose typed pipe stacks five insertions, a `craftService`
 * with thirty members, and `craftRoutes` nested four levels deep with a
 * provider and a guard at each level, and one route file with two hundred
 * sibling routes proven by a single `ValidateCascadeRoutesFile`. Their budgets
 * are the measured cost plus about 15 %.
 *
 * Every measure runs with a single type checker. TypeScript 7 shares the files
 * between several by default, and the count then depends on that sharing: the
 * same slope reads 1830, 2397 or 2867 for one unchanged cost of 1848.
 *
 * Two cover the call that starts an application: a thousand minimal routes,
 * then five hundred realistic ones, in one collection. They count that call
 * alone, by subtracting the same fixture without it.
 *
 * Two more cover the providers of an application: how many it can list
 * (`app-providers`, and a variant led by a provider of a large type), and what
 * an open value one of them supplies discharges (`empty-provider-refuses`: the
 * proof must still refuse a service nobody provides, with the exact message).
 *
 * The last one weighs what a library publishes: it emits the declarations of
 * `libs/ui` and caps the size of the heaviest file.
 *
 * Usage:
 *   node tools/check-type-budget.mjs            # check every scenario
 *   node tools/check-type-budget.mjs --json     # machine-readable report
 *   node tools/check-type-budget.mjs --only sealed-union
 */
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tscBinary } from './tsc.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const workDir = join(repoRoot, 'tmp', 'type-budget');
const tscPath = tscBinary(repoRoot);

const args = process.argv.slice(2);
const asJson = args.includes('--json');
const onlyIndex = args.indexOf('--only');
const only = onlyIndex >= 0 ? args[onlyIndex + 1] : undefined;

// -----------------------------------------------------------------------------
// Fixture generation
// -----------------------------------------------------------------------------

/** The message the route check gives for a service a component can provide. */
const missingProvider = (name) =>
  `Missing provider for the ${name} service in this component. Fix: withProviders(() => [provide${name}()])`;

const PREAMBLE = `import { craftComputed, craftService, state, withProviders, type ComponentDepsOf, type RouteCheckedDI } from '@craft-ts/core';
import { craftComponent, div, forNode, p, section, sealComponent, type Input } from '../../libs/component/src/index';

const { Counter } = craftService({ name: 'Counter', providedIn: 'toProvide' }, function* () {
  const count = yield* state('count', 0);
  yield* craftComputed('label', function* () {
    return \`\${yield* count()}\`;
  });
});
`;

const MISSING_COUNTER = `['${missingProvider('Counter')}']`;

/** A chain of `depth` components; the leaf yields `Counter`. */
function chain(depth, { sealed, prefix = 'C' }) {
  const wrap = (expression) =>
    sealed ? `sealComponent(${expression})` : expression;
  const lines = [
    `const ${prefix}${depth} = ${wrap(
      `craftComponent('${prefix}${depth}', function* () { const counter = yield* Counter(); return p(counter.label); })`,
    )};`,
  ];
  for (let level = depth - 1; level >= 1; level -= 1) {
    lines.push(
      `const ${prefix}${level} = ${wrap(
        `craftComponent('${prefix}${level}', () => div([p('title'), section([${prefix}${level + 1}()])]))`,
      )};`,
    );
  }
  return lines.join('\n');
}

/** Typed constant that only compiles while `Actual` is exactly `Expected`. */
const EXACT = `type Exact<Actual, Expected> = [Actual] extends [Expected] ? ([Expected] extends [Actual] ? true : false) : false;`;

/**
 * A query whose typed pipe stacks five insertions: a persister, a placeholder,
 * two reactions to a mutation and a plain generator member. Every insertion
 * output must survive the pipe, and the params exception keeps its literal tag.
 */
function queryPipe() {
  return `import { craftException, craftPipe, craftUnique, craftUse, insertPaginationPlaceholderData, insertReactOnMutation, insertQueryCache, mutation, query } from '@craft-ts/core';
${EXACT}
type User = { id: string; name: string };
declare const shouldFail: () => boolean;
const remove = craftUse(mutation('remove', {
  method: (id: string) => id,
  identifier: (id) => id,
  loader: async ({ params }) => ({ id: params, name: 'x' }) satisfies User,
}));
const users = craftUse(query('users', {
  params: () => shouldFail() ? craftException({ _tag: 'INVALID_PAGE' }, { reason: 'missing' as const }) : { page: 1 },
  identifier: (params) => \`\${params.page}\`,
  loader: async () => [] as User[],
}, function* (context) {
  yield* craftPipe(
    context,
    insertQueryCache(craftUnique({ storeName: 'budget', key: 'users' })),
    insertPaginationPlaceholderData({ initialValue: [] as User[] }),
    insertReactOnMutation(remove, {
      filter: ({ mutationIdentifier, queryResource }) => !!queryResource.value()?.some((user) => user.id === mutationIdentifier),
    }),
    insertReactOnMutation(remove, {
      filter: ({ queryResource }) => queryResource.value()?.length === 0,
      reload: { onMutationResolved: true },
    }),
    function* () {
      yield* craftComputed('pipeLabel', () => 'users');
    },
  );
}));
const pageValue = craftUse(users.currentPageData());
const placeholderValue = craftUse(users.isPlaceHolderData());
const labelValue = craftUse(users.pipeLabel());
type ParamsException = NonNullable<ReturnType<typeof users.exceptions>['params']>;
export const page: Exact<typeof pageValue, User[]> = true;
export const placeholder: Exact<typeof placeholderValue, boolean> = true;
export const member: Exact<typeof labelValue, string> = true;
export const paramsTag: Exact<ParamsException['_tag'], 'INVALID_PAGE'> = true;`;
}

/** A service exposing `count` members: states, computeds and methods. */
function wideService(count) {
  const members = [];
  for (let index = 0; index < count; index += 1) {
    const kind = index % 3;
    if (kind === 0)
      members.push(
        `  const value${index} = yield* state('value${index}', ${index});`,
      );
    if (kind === 1)
      members.push(
        `  yield* craftComputed('label${index}', function* () { return \`\${yield* value${index - 1}()}\`; });`,
      );
    if (kind === 2)
      members.push(
        `  yield* craftMethod('reset${index}', (next: number) => next + ${index});`,
      );
  }
  // The last computed and the last method: both ends of the member list.
  const lastLabel = count - 1 - ((count - 2 + 3) % 3);
  const lastReset = count - 1 - ((count - 3 + 3) % 3);
  return `import { craftMethod } from '@craft-ts/core';
const { Wide, provideWide } = craftService({ name: 'Wide', providedIn: 'toProvide' }, function* () {
${members.join('\n')}
});
const UsesWide = craftComponent('UsesWide', function* () {
  const wide = yield* Wide();
  const reset: (next: number) => unknown = wide.reset${lastReset};
  void reset;
  return div([p(wide.label${lastLabel}), p(wide.label1)]);
}).pipe(withProviders(() => [provideWide()]));
export const proven: RouteCheckedDI<ComponentDepsOf<typeof UsesWide>, never> = true;`;
}

/**
 * Route collections nested `depth` levels deep through `loadChildren`, each
 * level with its own provided service, a generator guard that yields it and a
 * lazy component whose DI proof depends on the provider of its route.
 */
function nestedRoutes(depth) {
  const lines = [
    `import { craftExpose, craftRoute, craftRoutes } from '@craft-ts/core';
import { loadCraftComponent } from '../../libs/component/src/index';`,
  ];
  for (let level = depth; level >= 1; level -= 1) {
    const child =
      level < depth
        ? `\n    loadChildren: () => level${level + 1}.level${level + 1}Routes,`
        : '';
    lines.push(`const { Guard${level}, provideGuard${level} } = craftService({ name: 'Guard${level}', providedIn: 'toProvide' }, function* () {
  yield* craftExpose('allowed', () => true);
});
const Page${level} = craftComponent('Page${level}',function* () {
  const guard = yield* Guard${level}();
  return section([p(guard.allowed() ? 'ok' : 'no')]);
});
export const proven${level}: RouteCheckedDI<ComponentDepsOf<typeof Page${level}>, 'Guard${level}'> = true;
const level${level} = craftRoutes('level${level}', [
  craftRoute('l${level}/:id${level}', {
    canActivate: function* () {
      const guard = yield* Guard${level}();
      return guard.allowed();
    },
    ...loadCraftComponent(async () => Page${level}),${child}
  }).withProviders(() => [provideGuard${level}()]),
]);`);
  }
  lines.push(`export const root = level1.level1Routes.toRoutes();
export const innermostParams = level${depth}.Level${depth}Id${depth}Params;`);
  return lines.join('\n');
}

/**
 * One route collection with `count` sibling routes, the shape of a real
 * application route file: each route has a path param, a provided service, a
 * generator guard that yields it and a lazy component whose DI proof depends
 * on the provider of its route. The collection is checked once, in the file,
 * with `ValidateCascadeRoutesFile`.
 */
function flatRoutes(count) {
  const lines = [
    `import { craftExpose, craftRoute, craftRoutes, type CanRun, type ValidateCascadeRoutesFile } from '@craft-ts/core';
import { loadCraftComponent } from '../../libs/component/src/index';`,
  ];
  const routes = [];
  for (let index = 1; index <= count; index += 1) {
    lines.push(`const { Guard${index}, provideGuard${index} } = craftService({ name: 'Guard${index}', providedIn: 'toProvide' }, function* () {
  yield* craftExpose('allowed', () => true);
});
const Page${index} = craftComponent('Page${index}', function* () {
  const guard = yield* Guard${index}();
  return section([p(guard.allowed() ? 'ok' : 'no')]);
});`);
    routes.push(`  craftRoute('r${index}/:id${index}', {
    canActivate: function* () {
      const guard = yield* Guard${index}();
      return guard.allowed();
    },
    ...loadCraftComponent(async () => Page${index}),
  }).withProviders(() => [provideGuard${index}()]),`);
  }
  lines.push(`export const { flatRoutes } = craftRoutes('flat', [
${routes.join('\n')}
]);
type _Checked = CanRun<ValidateCascadeRoutesFile<never, never, typeof flatRoutes, ${Array.from(
    { length: count },
    (_, index) => `'id${index + 1}'`,
  ).join(' | ')}>>;
export const root = flatRoutes.toRoutes();`);
  return lines.join('\n');
}

/**
 * A service yielding `count` services that each have to be provided, used by a
 * component. Its DI proof lists every one of them, in order.
 */
function manyDependencies(count) {
  const lines = [];
  const yields = [];
  const messages = [];
  for (let index = 1; index <= count; index += 1) {
    lines.push(
      `const { Dep${index} } = craftService({ name: 'Dep${index}', providedIn: 'toProvide' }, function* () { yield* craftComputed('v', () => ${index}); });`,
    );
    yields.push(`  yield* Dep${index}();`);
    messages.push(`'${missingProvider(`Dep${index}`)}'`);
  }
  lines.push(`const { Hub } = craftService({ name: 'Hub', providedIn: 'toProvide' }, function* () {
${yields.join('\n')}
  yield* craftComputed('sum', () => 0);
});
const UsesHub = craftComponent('UsesHub', function* () {
  const hub = yield* Hub();
  return p(hub.sum);
});
type Missing = RouteCheckedDI<ComponentDepsOf<typeof UsesHub>, 'Hub'>;
export const missingCount: Missing['length'] = ${count};
export const firstMissing: Missing[number] = ${messages[0]};`);
  return lines.join('\n');
}

/**
 * An application whose `withProviders` lists `count` services, and one route
 * whose component needs the first of them. The proof reads the names and the
 * values the application provides, as a route file does. With `wide`, the
 * list starts with `provideCraftSecurityPolicy`, a provider whose type is
 * large (the shape that used to hit TS2589 at forty providers).
 */
function appProviders(count, { wide }) {
  const lines = [
    `import { craftAppConfig, craftExpose, craftRoute, craftRoutes, provideCraftSecurityPolicy, type AppProvidedDependencyValuesOf, type AppProvidedServiceNamesOf, type ValidateCascadeRoutesFile } from '@craft-ts/core';
import { loadCraftComponent } from '../../libs/component/src/index';`,
  ];
  const providers = wide
    ? [
        `provideCraftSecurityPolicy({ dom: { allowedResourceOrigins: ['https://example.com'] } })`,
      ]
    : [];
  for (let index = 0; index < count; index += 1) {
    lines.push(`const { S${index}, provideS${index} } = craftService({ name: 'S${index}', providedIn: 'toProvide' }, function* () {
  yield* craftExpose('value', () => ${index});
});`);
    providers.push(`provideS${index}()`);
  }
  lines.push(`const Page = craftComponent('Page', function* () {
  const service = yield* S0();
  return p(String(service.value()));
});
const app = craftAppConfig().pipe(withProviders(() => [${providers.join(', ')}]));
export const { appRoutes } = craftRoutes('app', [
  craftRoute('page', { ...loadCraftComponent(async () => Page) }),
]);
type Proof = ValidateCascadeRoutesFile<AppProvidedServiceNamesOf<typeof app>, AppProvidedDependencyValuesOf<typeof app>, typeof appRoutes>;
${EXACT}
export const proven: Exact<Proof, true> = true;`);
  return lines.join('\n');
}

const START_IMPORTS = `import { craftAppConfig, craftException, craftExceptionHandler, craftExpose, craftRoute, craftRoutes, craftRouteTarget, provideCraftRouter } from '@craft-ts/core';
import { bootstrapCraft, CraftRouterOutlet, loadCraftComponent, provideCraftRootComponent } from '../../libs/component/src/index';`;

/**
 * The call that starts an application. Without it, the same fixture is the
 * baseline: what is left is the cost of the start check, which TypeScript
 * limits to five million instantiations.
 */
const START_CALL = `export const start = () => bootstrapCraft({ config });`;

/** `count` routes of one collection that need nothing. */
function minimalApp(count) {
  const routes = Array.from(
    { length: count },
    (_, index) =>
      `  craftRoute('page-${index}', { ...loadCraftComponent(async () => Page) }),`,
  );
  return `${START_IMPORTS}
const Page = craftComponent('Page', () => p('page'));
const App = craftComponent('App', () => div([CraftRouterOutlet()]));
const { appRoutes } = craftRoutes('app', [
${routes.join('\n')}
]);
const config = craftAppConfig().pipe(withProviders(() => [provideCraftRootComponent(App), provideCraftRouter(appRoutes.toRoutes())]));`;
}

/**
 * `count` routes of one collection, as an application has them: every page is
 * its own component and reads two of the forty services the application
 * provides. Some routes take a parameter, provide a service, hold a guard, a
 * handled exception, a pending screen or an error screen, and one collection
 * of children goes three levels down.
 */
function realisticApp(count) {
  const services = Array.from({ length: 40 }, (_, index) => index);
  const lines = [
    START_IMPORTS,
    ...services.map(
      (
        index,
      ) => `const { S${index}, provideS${index} } = craftService({ name: 'S${index}', providedIn: 'toProvide' }, function* () {
${index < 10 ? '' : `  const dep = yield* S${index % 10}();\n  yield* craftExpose('dep', () => dep.value());\n`}  yield* craftExpose('value', () => ${index});
});`,
    ),
    `const Pending = craftComponent('Pending', function* () { const s = yield* S1(); return p(String(s.value())); });
const Failed = craftComponent('Failed', function* () { const s = yield* S2(); return p(String(s.value())); });
const App = craftComponent('App', function* () { const s = yield* S3(); return div([p(String(s.value())), CraftRouterOutlet()]); });`,
  ];
  const route = (id, children) => {
    const [first, second] = [id % 40, (id * 7 + 3) % 40];
    const own = id % 3 === 0;
    const param = id % 2 === 0;
    if (own) {
      lines.push(
        `const { Own${id}, provideOwn${id} } = craftService({ name: 'Own${id}', providedIn: 'toProvide' }, function* () { yield* craftExpose('text', () => 'own'); });`,
      );
    }
    lines.push(`const Page${id} = craftComponent('Page${id}', function* (${param ? 'inputs: { id: Input<string> }' : ''}) {
  const first = yield* S${first}();
  const second = yield* S${second}();
${own ? `  const own = yield* Own${id}();\n` : ''}  return section([p(String(first.value() + second.value()))${param ? ', p(inputs.id)' : ''}${own ? ', p(own.text())' : ''}]);
});`);
    const fields = [`...loadCraftComponent(async () => Page${id})`];
    if (id % 3 === 1) {
      fields.push(
        `pendingComponent: craftRouteTarget(Pending)`,
        `errorComponent: { component: Failed }`,
      );
    }
    if (id % 8 === 0) {
      fields.push(
        `canActivate: function* () { const s = yield* S${first}(); return s.value() > 100 ? craftException({ _tag: 'NOPE' }) : true; }`,
      );
    } else if (id % 4 === 0) {
      fields.push(
        `canActivate: function* () { const s = yield* S${first}(); return s.value() < 100; }`,
      );
    }
    if (children) fields.push(`loadChildren: async () => ${children}Routes`);
    const handlers =
      id % 8 === 0
        ? `, { NOPE: craftExceptionHandler(function* ({ renderComponent }) { return renderComponent({ component: Failed }); }) }`
        : '';
    return `  craftRoute('r${id}${param ? '/:id' : ''}', { ${fields.join(', ')} }${handlers})${own ? `.withProviders(() => [provideOwn${id}()])` : ''},`;
  };
  const collection = (name, from, length, children) => {
    const routes = Array.from({ length }, (_, index) =>
      route(from + index, index === 0 ? children : undefined),
    );
    lines.push(
      `const { ${name}Routes } = craftRoutes('${name}', [\n${routes.join('\n')}\n]);`,
    );
  };
  collection('third', count + 20, 5);
  collection('second', count + 10, 5, 'third');
  collection('first', count, 5, 'second');
  collection('app', 0, count, 'first');
  lines.push(
    `const config = craftAppConfig().pipe(withProviders(() => [provideCraftRootComponent(App), provideCraftRouter(appRoutes.toRoutes()), ${services.map((index) => `provideS${index}()`).join(', ')}]));`,
  );
  return lines.join('\n');
}

/**
 * An application providing a service with no output, and a route whose
 * component needs a service nobody provides. The open value the first one
 * supplies must discharge nothing: the proof refuses with the exact message.
 */
function emptyProviderRefuses() {
  return `import { craftAppConfig, craftExpose, craftRoute, craftRoutes, type AppProvidedDependencyValuesOf, type AppProvidedServiceNamesOf, type ValidateCascadeRoutesFile } from '@craft-ts/core';
import { loadCraftComponent } from '../../libs/component/src/index';
const { provideEmpty } = craftService({ name: 'Empty', providedIn: 'toProvide' }, function* () {});
const { Missing } = craftService({ name: 'Missing', providedIn: 'toProvide' }, function* () {
  yield* craftExpose('value', () => 1);
});
const Page = craftComponent('Page', function* () {
  const service = yield* Missing();
  return p(String(service.value()));
});
const app = craftAppConfig().pipe(withProviders(() => [provideEmpty()]));
export const { appRoutes } = craftRoutes('app', [
  craftRoute('page', { ...loadCraftComponent(async () => Page) }),
]);
type Proof = ValidateCascadeRoutesFile<AppProvidedServiceNamesOf<typeof app>, AppProvidedDependencyValuesOf<typeof app>, typeof appRoutes>;
${EXACT}
export const refuses: Exact<Proof, ['Missing provider for the Missing service in path: "page". Fix: withProviders(() => [provideMissing()])']> = true;`;
}

/** Typed constants that only compile while the DI proof is exact. */
function proof(component) {
  return `
export const missing_${component}: RouteCheckedDI<ComponentDepsOf<typeof ${component}>, 'Other'> = ${MISSING_COUNTER};
export const proven_${component}: RouteCheckedDI<ComponentDepsOf<typeof ${component}>, 'Counter'> = true;
`;
}

/**
 * `count` generic tables, each one called four times: a generic component reads
 * its contract again at every call, so both the declarations and the calls are
 * costed. The refused call proves the row type is still inferred.
 */
function genericComponents(count) {
  const lines = [
    `import { callProps, craftGenericComponent } from '../../libs/component/src/index';
type Item = { id: string; name: string };
declare const items: Item[];`,
  ];
  for (let index = 0; index < count; index += 1) {
    lines.push(
      `const T${index} = craftGenericComponent('T${index}', <Row extends { id: string }>(inputs: { rows: Input<readonly Row[]>; label: Input<(row: Row) => string> }) => div([forNode(inputs.rows, { track: (row) => row.id }, (row) => p(function* () { return (yield* inputs.label())(yield* row()); }))]), callProps);`,
    );
    for (let call = 0; call < 4; call += 1) {
      lines.push(
        `export const call${index}_${call} = T${index}({ rows: function* () { return items; }, label: function* () { return (row: Item) => row.name; } });`,
      );
    }
  }
  lines.push(`// @ts-expect-error the label reads another row than the rows given
export const refused = T0({ rows: function* () { return items; }, label: function* () { return (row: { id: number }) => String(row.id); } });`);
  return lines.join('\n');
}

/**
 * `count` components, each one showing eight translations of its own through
 * the shortcut of a service (`p(I18n.translate('key'))`). Readers with the same
 * content have to be one type: a type per key makes the compiler check every
 * element again. The refused calls prove the key and its parameters are still
 * checked.
 */
function translations(count) {
  const groups = [];
  const components = [];
  for (let index = 0; index < count; index += 1) {
    const keys = Array.from({ length: 8 }, (_, key) => key);
    groups.push(
      `  g${index}: { ${keys.map((key) => `k${key}: msg\`text ${index} ${key}\``).join(', ')} },`,
    );
    components.push(
      `export const T${index} = craftComponent('T${index}', () => section([${keys.map((key) => `p(I18n.translate('g${index}.k${key}'))`).join(', ')}]));`,
    );
  }
  return `import { craftExpose } from '@craft-ts/core';
import { createI18nRuntime, defineCatalog, defineLocale, integer, msg } from '@craft-ts/i18n';
const en = defineLocale('en-US', defineCatalog({
  counted: msg\`\${integer('count')} items\`,
${groups.join('\n')}
}));
const { I18n } = craftService({ name: 'I18n', providedIn: 'global' }, function* () {
  const runtime = createI18nRuntime({ locales: [en] as const, defaultLocale: 'en-US' });
  const language = yield* state('language', 'en-US' as const);
  yield* craftExpose('translate', runtime.bind(language));
});
${components.join('\n')}
export const counted = p(I18n.translate('counted', { count: 2 }));
// @ts-expect-error the message needs its count
export const missing = p(I18n.translate('counted'));
// @ts-expect-error the count is a number
export const mistyped = p(I18n.translate('counted', { count: 'two' }));
// @ts-expect-error no message has this key
export const unknownKey = p(I18n.translate('g0.none'));`;
}

/**
 * `count` rounds of three translations — without parameter, with one, and by
 * the translator itself — on one catalogue of 258 groups, three levels deep, in
 * two languages. The catalogue does not change with `count`, so the slope is
 * the cost of the calls: they must not walk the catalogue again.
 */
function translationCalls(count) {
  const level = (size, prefix, content) =>
    Array.from(
      { length: size },
      (_, index) => `${prefix}${index}: { ${content} }`,
    ).join(', ');
  const catalog = level(
    6,
    'a',
    level(6, 'b', level(6, 'c', 'plain: msg`text`, counted: msg`${count} x`')),
  );
  const calls = Array.from({ length: count }, (_, index) => {
    const group = `a${index % 6}.b${index % 5}.c${index % 4}`;
    return `  I18n.translate('${group}.plain');
  I18n.translate('${group}.counted', { count: 1 });
  translate('${group}.plain');`;
  });
  return `import { craftExpose } from '@craft-ts/core';
import { createI18nRuntime, defineLocale, integer, msg } from '@craft-ts/i18n';
const count = integer('count');
const en = defineLocale('en-US', { ${catalog} });
const fr = defineLocale('fr-FR', { ${catalog} });
const runtime = createI18nRuntime({ locales: [en, fr] as const, defaultLocale: 'en-US' });
const { I18n } = craftService({ name: 'I18n', providedIn: 'global' }, function* () {
  const language = yield* state('language', 'en-US' as const);
  yield* craftExpose('translate', runtime.bind(language));
});
const translate = runtime.bind(function* () {});
export function calls() {
${calls.join('\n')}
  // @ts-expect-error the message needs its count
  I18n.translate('a0.b0.c0.counted');
  // @ts-expect-error a group is not a message
  I18n.translate('a0.b0.c0');
  // @ts-expect-error no message has this key
  I18n.translate('a0.b0.c0.none');
}`;
}

const scenarios = [
  {
    name: 'chain',
    description: 'plain nested components (the reference case of issue #40)',
    depths: [8, 16],
    perLevelBudget: 10_700,
    source: (depth) => `${chain(depth, { sealed: false })}\n${proof('C1')}`,
  },
  {
    name: 'sealed-chain',
    description: 'sealComponent at every level, thirty-two levels down',
    depths: [16, 32],
    perLevelBudget: 11_625,
    source: (depth) => `${chain(depth, { sealed: true })}\n${proof('C1')}`,
  },
  {
    name: 'sealed-union',
    description: 'a node choosing between two deep sealed components',
    depths: [32],
    totalBudget: 2_245_000,
    source: (depth) => `${chain(depth, { sealed: true })}
declare const flag: boolean;
const Choice = craftComponent('Choice', () => div([flag ? C1() : C2(), flag ? C3() : C${Math.floor(depth / 2)}()]));
${proof('Choice')}`,
  },
  {
    name: 'sealed-for-rows',
    description:
      'keyed forNode rows mounting a sealed component sixteen levels deep',
    depths: [16],
    totalBudget: 2_080_000,
    source: (depth) => `${chain(depth, { sealed: true })}
const Row = sealComponent(craftComponent('Row', (inputs: { label: Input<string> }) => div([p(inputs.label), section([C1()])])));
const items = () => ['a', 'b'];
const List = craftComponent('List', () => div([forNode(items, { track: (item) => item }, (item) => Row({ label: item }))]));
${proof('List')}`,
  },
  {
    name: 'sealed-declaration',
    description:
      'emitting the declaration of an exported sealed component (no TS7056)',
    depths: [16],
    emitDeclarations: true,
    totalBudget: 2_050_000,
    source: (depth) => `${chain(depth, { sealed: true, prefix: 'D' })}
export const Exported = sealComponent(craftComponent('Exported', () => div([D1()])));
${proof('Exported')}`,
  },
  {
    name: 'query-pipe',
    description: 'a query whose typed pipe stacks five insertions',
    depths: [5],
    // 2_190_000 before issue #259: checking the declarations of the start check
    // adds 86 256 once per program, whatever the number of routes.
    // 2_301_351 with the named navigations, 47 588 more once per program that
    // imports `a`. The ceiling is that figure and 1 %.
    totalBudget: 2_325_000,
    source: () => queryPipe(),
  },
  {
    name: 'wide-service',
    description: 'a craftService exposing thirty members to a component',
    depths: [30],
    totalBudget: 1_913_000,
    source: (depth) => wideService(depth),
  },
  {
    name: 'nested-routes',
    description:
      'craftRoutes four levels deep with providers and guards at each level',
    depths: [4],
    totalBudget: 1_919_000,
    source: (depth) => nestedRoutes(depth),
  },
  {
    name: 'many-dependencies',
    description:
      'a service yielding forty services to provide (TS2589 from twenty-five before)',
    depths: [20, 40],
    perLevelBudget: 2_250,
    source: (depth) => manyDependencies(depth),
  },
  {
    name: 'flat-routes',
    description:
      'two hundred sibling routes proven by one ValidateCascadeRoutesFile (TS2589 before)',
    depths: [200],
    totalBudget: 7_250_000,
    source: (depth) => flatRoutes(depth),
  },
  {
    name: 'start-minimal-routes',
    description:
      'the start check of a thousand minimal routes in one collection (issue #259)',
    depths: [200, 1000],
    // 904_672 and 898 when the scenario was added, plus 15%. Before, a hundred
    // routes read 455_837, and four hundred and fifty stopped with TS2589.
    totalBudget: 1_040_000,
    perLevelBudget: 1_035,
    baseline: (depth) => minimalApp(depth),
    source: (depth) => `${minimalApp(depth)}\n${START_CALL}`,
  },
  {
    name: 'start-realistic-routes',
    description:
      'the start check of five hundred realistic routes in one collection (issue #259)',
    depths: [100, 500],
    // 1_513_720 when the scenario was added. The total stays under a third of
    // the five million where TypeScript stops: that is the margin to keep.
    totalBudget: 1_660_000,
    // 2_643 when the scenario was added, plus 15%.
    perLevelBudget: 3_040,
    baseline: (depth) => realisticApp(depth),
    source: (depth) => `${realisticApp(depth)}\n${START_CALL}`,
  },
  {
    name: 'app-providers',
    description:
      'an application providing eighty to a hundred and sixty services, proven for one route',
    depths: [80, 160],
    perLevelBudget: 2_125,
    source: (depth) => appProviders(depth, { wide: false }),
  },
  {
    name: 'app-providers-wide',
    description:
      'the same application with a wide provider (provideCraftSecurityPolicy) in front (TS2589 from forty providers before)',
    depths: [80, 160],
    perLevelBudget: 2_125,
    source: (depth) => appProviders(depth, { wide: true }),
  },
  {
    name: 'generic-component',
    description: 'twenty-five generic tables, each one called four times',
    depths: [25],
    // 2_070_674 when the scenario was added, plus 15%.
    totalBudget: 2_381_000,
    source: (depth) => genericComponents(depth),
  },
  {
    name: 'translations',
    description:
      'components showing eight translations each through a service shortcut',
    depths: [20, 40],
    // 3_795 when the scenario was added, plus 15%; 24_187 with a type per key.
    perLevelBudget: 4_365,
    source: (depth) => translations(depth),
  },
  {
    name: 'translation-calls',
    description:
      'translations of one deep catalogue in two languages, three calls a round',
    depths: [50, 250],
    // 221 when the scenario was added, plus 15%; 3_318 when each call walked
    // the catalogue.
    perLevelBudget: 254,
    source: (depth) => translationCalls(depth),
  },
  {
    name: 'empty-provider-refuses',
    description:
      'an application providing a service with no output still refuses a service nobody provides, with the exact message',
    depths: [1],
    // 1_913_047 inst when `@craft-ts/core` still had `after-recomputation.ts`,
    // 2_167_811 once that module is gone: the case type-checks no new type, it
    // reads a different module order. Importing only `craft-state-machine-runtime`
    // from that module's place gives 1_895_675, and the same fixture is 2_167_795
    // with the asyncProcess `GroupIdentifier` default put back to `string`.
    // 2_183_110 with the async feedback obligations (PR #159), 2_243_385 once
    // the element patterns of `template-contract.ts` infer the five parameters
    // `ElementNodeBase` gained (exceptions, handled, fields, pending, settled):
    // a base cost of the library, the fixture itself checks nothing new.
    // 2_370_161 on main with TypeScript 7.0.2, 2_418_052 with 7.1.2.
    // All of these were read with several checkers; a single one reads 1_613_262.
    totalBudget: 1_897_000,
    source: () => emptyProviderRefuses(),
  },
];

// Weight of the declaration files a library publishes. An alias that copies the
// props and the children of a node doubles them at every level of the template.
const declarationBudgets = [
  {
    name: 'ui-declarations',
    description: 'heaviest declaration file of libs/ui',
    project: 'libs/ui',
    // season-picker.d.ts reads 124_907 bytes. It was 502_979 while a node wrote
    // its dependencies as an alias over its props and its children.
    maxBytes: 150_000,
  },
];

// -----------------------------------------------------------------------------
// Running
// -----------------------------------------------------------------------------

function compile(name, depth, source, emitDeclarations) {
  const fixture = join(workDir, `${name}-${depth}.ts`);
  const config = join(workDir, `${name}-${depth}.tsconfig.json`);
  writeFileSync(fixture, `${PREAMBLE}\n${source}\n`);
  const compilerOptions = emitDeclarations
    ? {
        noEmit: false,
        declaration: true,
        emitDeclarationOnly: true,
        allowImportingTsExtensions: false,
        outDir: join(workDir, 'out'),
        rootDir: repoRoot,
      }
    : { noEmit: true };
  writeFileSync(
    config,
    JSON.stringify(
      {
        extends: join(repoRoot, 'libs/component/tsconfig.spec.json'),
        compilerOptions: {
          ...compilerOptions,
          composite: false,
          incremental: false,
        },
        files: [fixture],
        include: [],
      },
      null,
      2,
    ),
  );
  let output = '';
  try {
    output = execFileSync(
      process.execPath,
      // One checker: several add up the types each one resolves again, and that
      // sum changes with the way the files are shared between them.
      [
        tscPath,
        '-p',
        config,
        '--checkers',
        '1',
        '--extendedDiagnostics',
        '--pretty',
        'false',
      ],
      { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
  } catch (error) {
    output = `${error.stdout ?? ''}${error.stderr ?? ''}`;
  }
  const errors = output
    .split('\n')
    .filter((line) => /error TS\d+/.test(line))
    // Only the fixture's own diagnostics: the libraries are checked elsewhere.
    .filter((line) => line.includes(`${name}-${depth}.ts`));
  const instantiations = Number(
    /Instantiations:\s+(\d+)/.exec(output)?.[1] ?? Number.NaN,
  );
  return { depth, errors, instantiations };
}

/**
 * Emits the declarations of a library from its sources and weighs each file.
 * Every error counts here: a type too long to be written (TS7056) is reported
 * on the library, not on a fixture.
 */
function weighDeclarations({ name, project, maxBytes }) {
  const config = join(workDir, `${name}.tsconfig.json`);
  const outDir = join(workDir, name);
  const sources = join(repoRoot, project, 'src');
  writeFileSync(
    config,
    JSON.stringify(
      {
        extends: join(repoRoot, project, 'tsconfig.lib.json'),
        compilerOptions: {
          noEmit: false,
          declaration: true,
          declarationMap: false,
          emitDeclarationOnly: true,
          composite: false,
          incremental: false,
          outDir,
          rootDir: repoRoot,
        },
        include: [`${sources}/**/*.ts`],
        exclude: [`${sources}/**/*.spec.ts`, `${sources}/**/*.test.ts`],
        references: [],
      },
      null,
      2,
    ),
  );
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [tscPath, '-p', config, '--checkers', '1', '--pretty', 'false'],
    { cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  const errors = `${stdout}${stderr}`
    .split('\n')
    .filter((line) => /error TS\d+/.test(line));
  const emitted = join(outDir, project, 'src');
  const files = existsSync(emitted)
    ? readdirSync(emitted, { recursive: true })
        .filter((file) => file.endsWith('.d.ts'))
        .map((file) => ({ file, bytes: statSync(join(emitted, file)).size }))
        .sort((a, b) => b.bytes - a.bytes)
    : [];
  return {
    files,
    failures: [
      ...errors.slice(0, 5).map((line) => line.slice(0, 300)),
      ...(errors.length === 0 && status !== 0
        ? [`the compiler stopped with status ${status}`]
        : []),
      ...(files.length === 0 ? ['no declaration file was written'] : []),
      ...files
        .filter(({ bytes }) => bytes > maxBytes)
        .map(
          ({ file, bytes }) => `${file}: ${bytes} bytes, budget ${maxBytes}`,
        ),
    ],
  };
}

rmSync(workDir, { recursive: true, force: true });
mkdirSync(workDir, { recursive: true });

const report = [];
let failed = false;
for (const scenario of scenarios) {
  if (only && scenario.name !== only) continue;
  const runs = scenario.depths.map((depth) => {
    const run = compile(
      scenario.name,
      depth,
      scenario.source(depth),
      scenario.emitDeclarations,
    );
    if (!scenario.baseline) return run;
    // Only what the scenario adds to its baseline counts.
    const baseline = compile(
      `${scenario.name}-baseline`,
      depth,
      scenario.baseline(depth),
    );
    return {
      depth,
      errors: [...run.errors, ...baseline.errors],
      instantiations: run.instantiations - baseline.instantiations,
    };
  });
  const failures = [];
  for (const run of runs) {
    if (run.errors.length > 0) {
      failures.push(
        `depth ${run.depth}: ${run.errors.length} error(s)\n    ${run.errors.slice(0, 5).join('\n    ')}`,
      );
    }
    if (Number.isNaN(run.instantiations)) {
      failures.push(`depth ${run.depth}: no instantiation count reported`);
    }
    if (scenario.totalBudget && run.instantiations > scenario.totalBudget) {
      failures.push(
        `depth ${run.depth}: ${run.instantiations} instantiations, budget ${scenario.totalBudget}`,
      );
    }
  }
  let perLevel;
  if (scenario.perLevelBudget && runs.length === 2) {
    const [low, high] = runs;
    perLevel = Math.round(
      (high.instantiations - low.instantiations) / (high.depth - low.depth),
    );
    if (perLevel > scenario.perLevelBudget) {
      failures.push(
        `${perLevel} instantiations per nesting level, budget ${scenario.perLevelBudget}`,
      );
    }
  }
  if (failures.length > 0) failed = true;
  report.push({
    name: scenario.name,
    description: scenario.description,
    runs: runs.map(({ depth, instantiations, errors }) => ({
      depth,
      instantiations,
      errors: errors.length,
    })),
    perLevel,
    failures,
  });
}

for (const budget of declarationBudgets) {
  if (only && budget.name !== only) continue;
  const { files, failures } = weighDeclarations(budget);
  if (failures.length > 0) failed = true;
  report.push({
    name: budget.name,
    description: budget.description,
    runs: [],
    heaviest: files[0],
    failures,
  });
}

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  for (const entry of report) {
    const status = entry.failures.length === 0 ? 'ok  ' : 'FAIL';
    const runs = entry.heaviest
      ? `${entry.heaviest.file}: ${entry.heaviest.bytes} bytes`
      : entry.runs
          .map((run) => `depth ${run.depth}: ${run.instantiations} inst`)
          .join(', ');
    const slope =
      entry.perLevel === undefined ? '' : `, ${entry.perLevel}/level`;
    console.log(
      `${status} ${entry.name} — ${entry.description}\n     ${runs}${slope}`,
    );
    for (const failure of entry.failures) console.log(`     ✗ ${failure}`);
  }
}
process.exit(failed ? 1 : 0);
