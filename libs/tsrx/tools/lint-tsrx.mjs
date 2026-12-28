// Lint les `.tsrx` d'un projet : node libs/tsrx/tools/lint-tsrx.mjs apps/demo
import { join } from 'node:path';
import { lintTsrx } from '../src/lint.ts';

const workspace = join(import.meta.dirname, '../../..');
const project = process.argv[2];
if (!project) throw new Error('usage : lint-tsrx.mjs <dossier du projet>');

// Une interruption arrête Oxlint ; ce processus survit assez pour retirer ses
// fichiers temporaires.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.on(signal, () => {
    process.exitCode = 1;
  });

const diagnostics = lintTsrx({
  project,
  cwd: workspace,
  oxlint: join(workspace, 'node_modules/.bin/oxlint'),
});
for (const { file, line, column, severity, code, message } of diagnostics)
  console.log(`${file}:${line}:${column}: ${severity} ${code}: ${message}`);

const errors = diagnostics.filter((d) => d.severity === 'error').length;
console.log(
  `${errors} erreur(s), ${diagnostics.length - errors} avertissement(s) dans les .tsrx`,
);
if (errors > 0) process.exitCode = 1;
