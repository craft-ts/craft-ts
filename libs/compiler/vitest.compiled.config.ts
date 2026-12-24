import { defineConfig } from 'vitest/config';
import component from '../component/vitest.config.ts';
import { compileTags } from './src/compile-tags.ts';

/** The whole suite of `libs/component`, its templates compiled first. */
export default defineConfig({
  ...component,
  cacheDir: '../../node_modules/.vite/libs/component-compiled',
  plugins: [
    {
      name: 'craft-compile-specs',
      enforce: 'pre',
      transform(source: string, id: string) {
        if (
          !/libs\/component\/(src|security)\/.*\.ts$/.test(id) ||
          !source.includes('craftComponent')
        )
          return null;
        const result = compileTags(source, id, {
          modules: /^@craft-ts\/component$|(^|\/)(hyperscript|index)$/,
        });
        return result.changed ? { code: result.code, map: result.map } : null;
      },
    },
  ],
  test: { ...component.test, name: 'craft-ts-component-compiled' },
});
