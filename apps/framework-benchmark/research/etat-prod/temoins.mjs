#!/usr/bin/env node
// Sonde P1, le classement des tests (règle 3) : remettre une chose retirée
// par-dessus le correctif, dans l'arbre jetable courant (le dossier où l'on est).
//   cd <arbre jetable> && node <ici>/temoins.mjs R   (ou M, RM)
// R : tout état s'inscrit au registre. M : les craftMethod et les fonctions
// exposées par un état s'inscrivent au rejeu. Le script modifie les sources en place : sauver les
// fichiers avant, les recopier après. Il lève si un motif ne colle plus.
import { readFileSync, writeFileSync } from 'node:fs';

const choix = process.argv[2] ?? '';
if (!/^[RM]+$/.test(choix)) throw new Error('Usage : temoins.mjs [R][M]');
const base = 'libs/core/src/lib/';

function remplacer(fichier, avant, apres) {
  const parts = readFileSync(base + fichier, 'utf8').split(avant);
  if (parts.length !== 2)
    throw new Error(`${fichier} : ${parts.length - 1} fois : ${avant}`);
  writeFileSync(base + fichier, parts.join(apres));
}

if (choix.includes('R'))
  remplacer(
    'craft-primitive-registry.ts',
    `  return (
    recordingScopeToken !== undefined &&`,
    `  if (injector !== null) return true;
  return (
    recordingScopeToken !== undefined &&`,
  );

if (choix.includes('M')) {
  const importRejeu = `import { ɵregisterCraftReplayMethod } from './craft-method-replay-registry';`;
  remplacer(
    'craft-method.ts',
    `import { injectFnWrapper } from './fn-wrapper';`,
    `import { injectFnWrapper } from './fn-wrapper';\n${importRejeu}`,
  );
  remplacer(
    'craft-method.ts',
    `      executeCraftMethod(factory, methodInjector, self, args);\n`,
    `      executeCraftMethod(factory, methodInjector, self, args);
    ɵregisterCraftReplayMethod(methodInjector, (_r, args) =>
      callable(...(args as Args)),
    );\n`,
  );
  remplacer(
    'craft-method.ts',
    `    return executeCraftMethod(factory, methodInjector, this, args);\n  };\n`,
    `    return executeCraftMethod(factory, methodInjector, this, args);\n  };
  ɵregisterCraftReplayMethod(methodInjector, (receiver, args) =>
    callable.apply(receiver as This, args as Args),
  );\n`,
  );
  remplacer(
    'state.ts',
    `import { injectFnWrapper } from './fn-wrapper';`,
    `import { injectFnWrapper } from './fn-wrapper';\n${importRejeu}`,
  );
  remplacer(
    'state.ts',
    `            exposedAcc[key] = exposedMethod;
          } else {`,
    `            ɵregisterCraftReplayMethod(methodInjector, (_receiver, args) => {
              const result = runInCraftContext(methodInjector, () =>
                exposedMethod(...args),
              );
              return isGenerator(result)
                ? runCraftGenerator({
                    iterator: result,
                    injector: methodInjector,
                    hostScope: 'function',
                    invalidYieldErrorMessage: STATE_INVALID_YIELD_ERROR_MESSAGE,
                    multipleAppStartErrorMessage: STATE_APP_START_ERROR_MESSAGE,
                    onAppStartNotSupportedErrorMessage:
                      STATE_APP_START_ERROR_MESSAGE,
                  }).value
                : result;
            });
            exposedAcc[key] = exposedMethod;
          } else {`,
  );
}
