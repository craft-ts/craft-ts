import baseConfig from '../../eslint.config.mjs';
import craftRules from '../../libs/dev-tools/src/eslint-rules/index.cjs';

export default [
  ...baseConfig,
  {
    // Vite loads its config before the workspace TypeScript aliases exist.
    files: ['vite.config.ts'],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          enforceBuildableLibDependency: true,
          allow: ['^\\.\\./\\.\\./libs/style/src/plugin/vite\\.ts$'],
          depConstraints: [{ sourceTag: '*', onlyDependOnLibsWithTags: ['*'] }],
        },
      ],
    },
  },
  {
    files: ['src/**/*.ts', 'src/**/*.js'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            'effector',
            'effector/*',
            'effector-react',
            'effector-react/*',
            'patronum',
            'patronum/*',
            'unique-names-generator',
            'rxjs',
            'rxjs/*',
            '@angular/*',
            'react',
            'react/*',
            'react-dom',
            'react-dom/*',
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.ts'],
    ignores: ['**/*.spec.ts', '**/*.test.ts'],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { 'craft-ts': craftRules },
    rules: {
      ...craftRules.configs.recommended.rules,
      ...craftRules.configs.declarative.rules,
      ...craftRules.configs.typedCss.rules,
    },
  },
];
