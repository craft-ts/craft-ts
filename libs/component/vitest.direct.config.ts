/// <reference types="vitest" />
// The component specs again, with the second render engine installed.
import { defineConfig } from 'vitest/config';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import component, { directEngineSpecs } from './vitest.config.ts';

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  ...component,
  cacheDir: '../../node_modules/.vite/libs/component-direct',
  test: {
    ...component.test,
    name: 'craft-ts-component-direct',
    exclude: (component.test?.exclude ?? []).filter(
      (pattern) => pattern !== directEngineSpecs,
    ),
    setupFiles: [
      ...[component.test?.setupFiles ?? []].flat(),
      path.join(projectRoot, 'src/lib/render/direct/engine.vitest-setup.ts'),
    ],
  },
});
