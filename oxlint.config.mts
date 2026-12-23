import { fileURLToPath } from 'node:url';
import { defineConfig } from 'oxlint';

/** What no project lints, on top of what `.gitignore` excludes. A config that
 * extends this one repeats it: Oxlint does not inherit `ignorePatterns`. */
export const ignorePatterns = [
  // Other projects' sources, kept for reference.
  '.references',
  '**/dist',
  '**/out-tsc',
  '**/vitest.config.*.timestamp*',
];

/**
 * The lint of the whole workspace. A project adds its own rules in the
 * `oxlint.config.mts` beside its `project.json`, which extends this one; Oxlint
 * applies to each file the nearest config.
 */
export default defineConfig({
  plugins: ['typescript'],
  // Every rule is named below: an Oxlint upgrade must not turn one on.
  categories: { correctness: 'off' },
  jsPlugins: [
    { name: '@nx', specifier: '@nx/eslint-plugin' },
    {
      name: 'craft-ts',
      specifier: fileURLToPath(
        new URL(
          './libs/dev-tools/src/eslint-rules/oxlint.cjs',
          import.meta.url,
        ),
      ),
    },
  ],
  ignorePatterns,
  rules: {
    'for-direction': 'error',
    'no-async-promise-executor': 'error',
    'no-case-declarations': 'error',
    'no-compare-neg-zero': 'error',
    'no-cond-assign': ['error', 'except-parens'],
    'no-constant-binary-expression': 'error',
    'no-constant-condition': ['error', { checkLoops: 'allExceptWhileTrue' }],
    'no-control-regex': 'error',
    'no-debugger': 'error',
    'no-delete-var': 'error',
    'no-dupe-else-if': 'error',
    'no-duplicate-case': 'error',
    'no-empty': ['error', { allowEmptyCatch: false }],
    'no-empty-character-class': 'error',
    'no-empty-pattern': ['error', { allowObjectPatternsAsParameters: false }],
    'no-empty-static-block': 'error',
    'no-ex-assign': 'error',
    'no-extra-boolean-cast': 'error',
    'no-fallthrough': [
      'error',
      { allowEmptyCase: false, reportUnusedFallthroughComment: false },
    ],
    'no-global-assign': ['error', { exceptions: [] }],
    'no-invalid-regexp': 'error',
    'no-irregular-whitespace': [
      'error',
      {
        skipComments: false,
        skipJSXText: false,
        skipRegExps: false,
        skipStrings: true,
        skipTemplates: false,
      },
    ],
    'no-loss-of-precision': 'error',
    'no-misleading-character-class': ['error', { allowEscape: false }],
    'no-nonoctal-decimal-escape': 'error',
    'no-prototype-builtins': 'error',
    'no-regex-spaces': 'error',
    'no-self-assign': ['error', { props: true }],
    'no-shadow-restricted-names': ['error', { reportGlobalThis: false }],
    'no-sparse-arrays': 'error',
    'no-unsafe-finally': 'error',
    'no-unsafe-optional-chaining': [
      'error',
      { disallowArithmeticOperators: false },
    ],
    'no-unused-labels': 'error',
    'no-unused-private-class-members': 'error',
    'no-useless-backreference': 'error',
    'no-useless-catch': 'error',
    'no-useless-escape': ['error', { allowRegexCharacters: [] }],
    'use-isnan': [
      'error',
      { enforceForIndexOf: false, enforceForSwitchCase: true },
    ],
    'valid-typeof': ['error', { requireStringLiterals: false }],
    'no-var': 'error',
    'prefer-const': [
      'error',
      { destructuring: 'any', ignoreReadBeforeAssign: false },
    ],
    'prefer-rest-params': 'error',
    'prefer-spread': 'error',
    '@typescript-eslint/ban-ts-comment': 'error',
    '@typescript-eslint/no-array-constructor': 'error',
    '@typescript-eslint/no-duplicate-enum-values': 'error',
    '@typescript-eslint/no-empty-object-type': 'error',
    '@typescript-eslint/no-explicit-any': 'warn',
    '@typescript-eslint/no-extra-non-null-assertion': 'error',
    '@typescript-eslint/no-misused-new': 'error',
    '@typescript-eslint/no-namespace': 'error',
    '@typescript-eslint/no-non-null-asserted-optional-chain': 'error',
    '@typescript-eslint/no-this-alias': 'error',
    '@typescript-eslint/no-unnecessary-type-constraint': 'error',
    '@typescript-eslint/no-unsafe-declaration-merging': 'error',
    '@typescript-eslint/no-unsafe-function-type': 'error',
    '@typescript-eslint/no-unused-expressions': [
      'error',
      {
        allowShortCircuit: false,
        allowTaggedTemplates: false,
        allowTernary: false,
      },
    ],
    '@typescript-eslint/no-unused-vars': [
      'error',
      {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
      },
    ],
    '@typescript-eslint/no-wrapper-object-types': 'error',
    '@typescript-eslint/prefer-as-const': 'error',
    '@typescript-eslint/prefer-namespace-keyword': 'error',
    '@typescript-eslint/triple-slash-reference': 'error',
    '@typescript-eslint/no-non-null-assertion': 'warn',
    '@typescript-eslint/adjacent-overload-signatures': 'error',
    '@typescript-eslint/no-empty-function': ['error', { allow: [] }],
    '@typescript-eslint/no-inferrable-types': 'error',
    '@typescript-eslint/no-empty-interface': 'error',
  },
  overrides: [
    {
      files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx'],
      rules: {
        '@nx/enforce-module-boundaries': [
          'error',
          {
            enforceBuildableLibDependency: true,
            // Every project carries `type:lib|app` and `publish:public|private`.
            // A published package installs only published packages; the
            // compile-time test helpers (`kind:test-utility`) are spec-only.
            depConstraints: [
              {
                sourceTag: 'publish:public',
                onlyDependOnLibsWithTags: [
                  'publish:public',
                  'kind:test-utility',
                ],
              },
              {
                sourceTag: 'type:lib',
                notDependOnLibsWithTags: ['type:app'],
              },
              {
                sourceTag: '*',
                onlyDependOnLibsWithTags: ['*'],
              },
            ],
          },
        ],
      },
    },
    {
      // Node loads these before any alias exists, so they import the Vite plugin,
      // the lint rules and the shared build options from source by path.
      files: [
        '**/oxlint.config.mts',
        '**/oxlint.published.config.mts',
        '**/architecture/load-graph.ts',
        '**/vite.config.{ts,mts}',
        '**/vitest.config.{ts,mts}',
      ],
      rules: {
        '@nx/enforce-module-boundaries': 'off',
      },
    },
    {
      // Test fixtures and browser scenarios deliberately model invalid or
      // partially-initialised values. Their assertions establish the narrowing.
      files: ['**/*.spec.ts', '**/*.test.ts', '**/e2e/**/*.ts'],
      rules: {
        '@typescript-eslint/no-explicit-any': 'off',
        '@typescript-eslint/no-non-null-assertion': 'off',
      },
    },
    {
      // These public type-level adapters preserve an unconstrained generic at
      // their framework boundary; replacing it with `unknown` would reject the
      // valid callback contracts they adapt.
      files: [
        '**/src/lib/server-function-middleware.ts',
        '**/src/lib/i18n.ts',
        '**/src/lib/css-vars.ts',
        '**/src/lib/kinds.ts',
        '**/src/lib/styles.ts',
      ],
      rules: {
        '@typescript-eslint/no-explicit-any': 'off',
      },
    },
    {
      // These integration adapters narrow values before their assertions or
      // transport hand-off, where a non-null assertion is the explicit contract.
      files: [
        '**/src/lib/commands/attest.ts',
        '**/src/lib/review/server.ts',
        '**/src/lib/visual-app/playwright.ts',
        '**/src/lib/review/template-agent.ts',
      ],
      rules: {
        '@typescript-eslint/no-non-null-assertion': 'off',
        '@typescript-eslint/no-empty-function': 'off',
      },
    },
  ],
});
