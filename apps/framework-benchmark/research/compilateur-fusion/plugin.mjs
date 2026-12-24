import { resolve } from 'node:path';
const here = resolve('tmp/perf-lab/plancher');
/**
 * flags : 'dom' | 'tags' | 'gabarit' (page de remplacement), 'inline' (composants remplacés par leur corps,
 * sauf App), 'service' (services résolus une fois dans App, leurs membres lus directement).
 */
export const plancher = (flags, root = process.cwd()) => ({
  name: 'plancher',
  enforce: 'pre',
  resolveId(source) {
    if (source.startsWith('../../../libs/'))
      return `${root}/${source.slice(9)}.ts`;
    const kind = ['dom', 'tags', 'gabarit', 'compile'].find((k) =>
      flags.includes(k),
    );
    if (kind && source.endsWith('/src/craft-page/main.ts'))
      return `${here}/${kind}.ts`;
  },
  transform(code, id) {
    const file = id.split('?')[0];
    if (
      flags.includes('verif') &&
      /(craft-page\/main|plancher\/compile)\.ts$/.test(file)
    )
      code =
        `import '${here}/verif.ts';\n${code}` +
        (file.endsWith('main.ts')
          ? '\nglobalThis.__injector = () => page.injector;'
          : '');
    if (!/\/src\/craft-page\/[^/]+\.ts$/.test(file))
      return flags.includes('verif') ? { map: null, code } : null;
    let out = code;
    if (flags.includes('inline') && out.includes('craftComponent('))
      out =
        'const __corps = (_n, f) => f;\n' +
        out
          .replaceAll(/\bcraftComponent\(/g, '__corps(')
          .replace("__corps('App'", "craftComponent('App'");
    if (flags.includes('service') && !/\/(store|main)\.ts$/.test(file)) {
      out = out.replaceAll(
        /yield\* (Page|CurrentUser)\.(\w+)\(\)/g,
        'yield* globalThis.__services.$1.$2()',
      );
      if (file.endsWith('/app.ts'))
        out =
          "import { executeYieldable as __exec } from '@craft-ts/core';\n" +
          out.replace(
            'page.injector = ɵinject(CraftInjector);',
            'page.injector = ɵinject(CraftInjector); globalThis.__services = __exec(function* () { return { Page: yield* Page(), CurrentUser: yield* CurrentUser() }; }, [], page.injector);',
          );
    }
    return out === code && !flags.includes('verif')
      ? null
      : { map: null, code: out };
  },
});
