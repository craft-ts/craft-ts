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
