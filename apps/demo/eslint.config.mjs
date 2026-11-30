import playwright from 'eslint-plugin-playwright';
import baseConfig from '../../eslint.config.mjs';
import craftRules from '../../libs/dev-tools/src/eslint-rules/index.cjs';
import { craftDemoRules } from './craft-eslint-rules.mjs';

const craftSourceFiles = ['**/src/**/*.ts'];
const testFiles = ['**/*.spec.ts', '**/*.test.ts', '**/e2e/**/*.ts'];
const unitTestFiles = ['**/src/**/*.spec.ts', '**/src/**/*.test.ts'];

export default [
  playwright.configs['flat/recommended'],
  ...baseConfig,
  {
    // Le préréglage sécurité couvre TOUT le code source, serveur compris :
    // c'est là que vivent les registres de server functions, les adapters et
    // la lecture des en-têtes.
    files: ['**/src/**/*.ts'],
    ignores: ['**/src/**/*.spec.ts', '**/src/**/*.test.ts'],
    plugins: {
      'craft-ts': craftRules,
    },
    rules: {
      ...craftRules.configs.security.rules,
    },
  },
  {
    ignores: ['**/architecture/catalog.ts'],
  },
  {
    // Craft rules describe authored application code. Specs, architecture
    // proofs, and Playwright tests are separate executable boundaries.
    files: craftSourceFiles,
    ignores: ['**/*.spec.ts', '**/*.test.ts'],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.app.json', './tsconfig.spec.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      'craft-ts': craftRules,
    },
    rules: {
      ...craftDemoRules,
      '@typescript-eslint/no-empty-object-type': 'off',
    },
  },
  {
    // These files are a teaching catalogue. A number of them intentionally
    // contrast the recommended Craft architecture with a compact, local
    // alternative, so the examples can explain the trade-off in one place.
    // Keep the recommendations enabled for application source outside this
    // catalogue, where they should guide production code.
    files: ['**/src/app/examples/**/*.ts'],
    rules: {
      // The catalogue may explain legacy APIs, but authored examples follow
      // the same template and generator constraints as the rest of the app.
      'craft-ts/no-craft-service-component-same-file': 'off',
      'craft-ts/prefer-deep-yieldable-for-item': 'off',
      'craft-ts/prefer-route-query-params-for-filter-state': 'off',
      'craft-ts/prefer-browser-boundaries': 'off',
    },
  },
  {
    // `effect-ui` is the first port of the Effect UI examples, kept as the
    // "before" of `effect-ui-direct`. The declarative-pattern rules are what
    // tells the two apart, so they are off here only.
    files: ['**/src/app/examples/effect-ui/**/*.ts'],
    rules: Object.fromEntries(
      Object.keys(craftRules.configs.declarative.rules).map((rule) => [
        rule,
        'off',
      ]),
    ),
  },
  {
    // `effect-ui-direct` is the reference for the declarative style: browser
    // globals go through their @craft-ts boundary there, as in production code.
    files: ['**/src/app/examples/effect-ui-direct/**/*.ts'],
    rules: { 'craft-ts/prefer-browser-boundaries': 'error' },
  },
  {
    // The demo registry, actor, trace and log files are protocol adapters:
    // their assertions narrow untyped browser/WebSocket payloads at the
    // boundary, rather than asserting Craft primitive values.
    files: [
      '**/src/app/function-registry.ts',
      '**/src/app/function-registry-entry.ts',
      '**/src/app/function-registry-bridge.ts',
      '**/src/app/log-forwarder.ts',
      '**/src/app/page-actor.ts',
      '**/src/app/template-trace-demo.ts',
      '**/src/demo-typecheck-indicator.ts',
    ],
    rules: {
      'craft-ts/no-type-assertions-in-craft-code': 'off',
    },
  },
  {
    // These teaching examples deliberately show the adapter boundary where
    // route/input values are narrowed before calling the demo API.
    files: [
      '**/src/app/examples/primitives/exceptions/exceptions.ts',
      '**/src/app/examples/primitives/mutation/mutation.ts',
      '**/src/app/examples/primitives/query/query.ts',
      '**/src/app/examples/routes/slow-page/slow-page.routes.ts',
      '**/src/app/examples/routes/view-transitions/view-transitions.routes.ts',
      '**/src/app/guard/auth.guard.ts',
    ],
    rules: {
      'craft-ts/no-type-assertions-in-resource-loader': 'off',
    },
  },
  {
    // These boundaries intentionally expose synchronous JavaScript-style
    // error contracts instead of the application's no-throw contract.
    files: [
      '**/src/app/app.config.ts',
      '**/src/app/function-registry.ts',
      '**/src/app/function-registry-entry.ts',
      '**/src/app/function-registry-bridge.ts',
      '**/src/app/page-actor.ts',
      '**/src/app/query-params.utils.ts',
      '**/src/app/template-trace-demo.ts',
    ],
    rules: {
      'craft-ts/no-throw': 'off',
    },
  },
  {
    files: [
      '**/src/app/function-registry-bridge.ts',
      '**/src/app/page-actor.ts',
      '**/src/app/query-params.utils.ts',
    ],
    rules: {
      // These adapters validate external protocol/URL values and may use
      // async/await at their infrastructure boundary.
      'craft-ts/no-async-await': 'off',
    },
  },
  {
    // These adapters own infrastructure lifetimes rather than Craft state;
    // their native timer handles are not part of a Craft primitive.
    files: [
      '**/src/app/function-registry-bridge.ts',
      '**/src/app/log-forwarder.ts',
      '**/src/app/function-registry-entry.ts',
    ],
    rules: {
      'craft-ts/no-direct-temporal-globals': 'off',
    },
  },
  {
    // Development tooling outside the app's Craft state: the registry stamps
    // its own log entries, and the type-check indicator polls the Vite server.
    // Neither is recorded nor replayed.
    files: [
      '**/src/app/function-registry.ts',
      '**/src/demo-typecheck-indicator.ts',
    ],
    rules: {
      'craft-ts/no-direct-temporal-globals': 'off',
    },
  },
  {
    // Vite/Vitest config files are Node tooling boundaries and intentionally
    // import the shared workspace plugin through a relative path.
    files: ['**/vite.config.ts', '**/vitest.config.ts'],
    rules: {
      '@nx/enforce-module-boundaries': 'off',
    },
  },
  {
    // Tests may use DOM globals and non-null assertions to express setup and
    // assertions directly; these rules remain enabled for production Craft.
    files: testFiles,
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
  {
    // Vitest specs use expect in shared setup helpers; this is not Playwright
    // test code and should not be checked by Playwright's test-boundary rule.
    files: unitTestFiles,
    rules: {
      'playwright/no-standalone-expect': 'off',
    },
  },
  {
    // The benchmark and Chromium-only witness are deliberately opt-in / scoped
    // to one browser project rather than skipped tests in normal test runs.
    files: [
      '**/e2e/pixel-art-scheduling.bench.spec.ts',
      '**/e2e/scroll-state-witness.spec.ts',
    ],
    rules: {
      'playwright/no-skipped-test': 'off',
    },
  },
];
