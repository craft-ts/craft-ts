import { defineConfig } from 'oxlint';
import baseConfig, { ignorePatterns } from '../../oxlint.config.mts';
import craftRules from '../../libs/dev-tools/src/oxlint-rules/index.cjs';

export default defineConfig({
  extends: [baseConfig],
  ignorePatterns: [...ignorePatterns, '**/architecture/catalog.ts'],
  overrides: [
    {
      // Le préréglage sécurité couvre TOUT le code source, serveur compris :
      // c'est là que vivent les adapters et la lecture des en-têtes.
      files: ['**/src/**/*.ts'],
      excludeFiles: ['**/src/**/*.spec.ts', '**/src/**/*.test.ts'],
      rules: {
        ...craftRules.configs.security.rules,
      },
    },
    {
      // The design system is the only way to style the lab: the same style
      // rules as `recommended`, which this app does not take as a whole.
      files: ['**/src/**/*.ts'],
      rules: {
        ...craftRules.configs.style.rules,
      },
    },
    {
      files: ['**/src/**/*.ts'],
      rules: {
        'craft-ts/no-craft-use': 'warn',
        'craft-ts/prefer-direct-craft-service-exposure': 'error',
        'craft-ts/require-craft-service-input-scope': 'error',
        'craft-ts/require-direct-craft-component-template': 'error',
        'craft-ts/require-reactive-template-bindings': 'error',
        'craft-ts/require-craft-component-for-exported-node-factory': 'error',
        'craft-ts/no-reserved-component-input-name': 'error',
        'craft-ts/no-explicit-craft-insertion-type': 'error',
        'craft-ts/no-explicit-craft-template-return-type': 'error',
        'craft-ts/no-craft-primitive-type-assertion': 'error',
        'craft-ts/prefer-insert-deep-yieldable': 'error',
        'craft-ts/no-external-state-transition': 'error',
        'craft-ts/no-type-assertions-in-craft-code': 'error',
      },
    },
    {
      // SSR transport, asset and typecheck files adapt untyped Node/browser
      // boundaries; keep the assertion ban strict for the Craft application.
      files: [
        '**/src/production-server.ts',
        '**/src/node-adapter.ts',
        '**/src/demo-typecheck-indicator.ts',
      ],
      rules: {
        'craft-ts/no-type-assertions-in-craft-code': 'off',
      },
    },
    {
      // These provider-context rules belong at the route/config boundary. The
      // SSR pages intentionally contain renderer-specific examples that are not
      // the subject of this app-level architecture check.
      files: ['**/src/app/app.routes.ts', '**/src/app/app.config.ts'],
      rules: {
        'craft-ts/no-manual-route-provider-list': 'error',
        'craft-ts/no-widened-route-provider-context': 'error',
        'craft-ts/require-lazy-load-with-retry': 'error',
        '@nx/enforce-module-boundaries': 'off',
      },
    },
    {
      files: ['**/src/**/*.spec.ts', '**/src/**/*.test.ts'],
      rules: {
        'craft-ts/no-throw': 'off',
        'craft-ts/no-async-await': 'off',
        '@typescript-eslint/no-non-null-assertion': 'off',
      },
    },
    {
      files: ['**/vite.config.ts', '**/vitest.config.ts'],
      rules: {
        '@nx/enforce-module-boundaries': 'off',
      },
    },
  ],
});
