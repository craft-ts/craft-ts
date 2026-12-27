import { transformWithOxc, type Plugin } from 'vite';
import { compile } from './compile.ts';

/**
 * `.tsrx` → appels hyperscript → JavaScript. Aucun HMR propre : la mise à jour
 * suit celle d'un module `.ts` ordinaire.
 */
export function craftTsrx(): Plugin {
  return {
    name: 'craft-tsrx',
    enforce: 'pre',
    // `lint-tsrx` pose un `tsconfig.json` temporaire dans le projet : Vite
    // rechargerait toutes les pages ouvertes à chaque lint.
    config: () => ({ server: { watch: { ignored: ['**/tsrx-lint-*/**'] } } }),
    // Vite n'applique les `paths` d'un tsconfig qu'aux importateurs TypeScript :
    // les imports d'un `.tsrx` sont résolus comme ceux d'un `.ts` voisin.
    resolveId(source, importer, options) {
      if (!importer?.endsWith('.tsrx')) return null;
      return this.resolve(source, `${importer}.ts`, {
        ...options,
        skipSelf: true,
      });
    },
    async transform(source, id) {
      const [filename] = id.split('?');
      if (!filename.endsWith('.tsrx') || id.includes('?raw')) return null;
      const result = compile(source, filename);
      const javascript = await transformWithOxc(
        result.code,
        `${filename}.ts`,
        { lang: 'ts', sourcemap: true },
        { ...result.map },
      );
      return { code: javascript.code, map: javascript.map };
    },
  };
}
