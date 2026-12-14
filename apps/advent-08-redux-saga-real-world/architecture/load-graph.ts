import { resolve } from 'node:path';
import { analyzeDependencyGraph, mergeStyleDump } from '@craft-ts/dev-tools';
import { loadStyleDump } from '../../../libs/style/src/plugin/vite.ts';

export const project = 'apps/advent-08-redux-saga-real-world';
const rootDir = resolve(import.meta.dirname, '../../..');
const source = `${project}/src`;

export async function loadBrowserGraph() {
  const styles = await loadStyleDump(resolve(rootDir, source), {
    alias: { '@craft-ts/style': resolve(rootDir, 'libs/style/src/index.ts') },
  });
  return mergeStyleDump(
    analyzeDependencyGraph({
      rootDir,
      tsConfigFilePath: `${project}/tsconfig.json`,
      include: [`/${source}/`],
    }),
    styles,
  );
}
