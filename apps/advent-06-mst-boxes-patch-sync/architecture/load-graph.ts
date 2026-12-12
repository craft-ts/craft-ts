import { resolve } from 'node:path';
import { analyzeDependencyGraph, mergeStyleDump } from '@craft-ts/dev-tools';
import { loadStyleDump } from '../../../libs/style/src/plugin/vite.ts';

export const project = 'apps/advent-06-mst-boxes-patch-sync';
const rootDir = resolve(import.meta.dirname, '../../..');
const source = `${project}/src`;

export async function loadBoxesGraph() {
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
