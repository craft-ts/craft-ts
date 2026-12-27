#!/usr/bin/env node

import {
  runPersistedMigration,
  type MigratePersistedOptions,
} from '../scripts/persisted/migrate-persisted.js';

function parseArgs(argv: string[]): MigratePersistedOptions {
  const options: MigratePersistedOptions = {};
  const files: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] ?? '';
    const next = argv[index + 1];
    switch (argument) {
      case '--project':
      case '--tsconfig':
        options.tsConfigFilePath = argv[++index];
        break;
      case '--root':
        options.rootDir = argv[++index];
        break;
      case '--dry-run':
        options.write = false;
        break;
      case '--write':
        options.write = true;
        break;
      case '--check':
        options.check = true;
        break;
      case '--json':
        if (next && !next.startsWith('-')) options.jsonFilePath = argv[++index];
        else options.json = true;
        break;
      case '--fail-on-manual':
        options.failOnManual = true;
        break;
      case '--help':
        printHelp();
        process.exit(0);
        break;
      default:
        if (argument.startsWith('-'))
          throw new Error(`Unknown argument: ${argument}`);
        files.push(argument);
    }
  }
  options.files = files;
  return options;
}

function printHelp(): void {
  console.log(`Usage: craft-migrate-persisted [files...] [options]

Renames insertQueryCache to insertPersisted where it is attached to a state, a
mutation or an asyncProcess. A query keeps insertQueryCache.

Options:
  --project <path>       Application tsconfig.
  --root <dir>           Source root. Defaults to cwd.
  --dry-run              Analyze without writing (default).
  --write                Write migrated files.
  --check                Fail while something remains to migrate.
  --json [path]          Print JSON, or write it to path.
  --fail-on-manual       Fail when manual diagnostics are emitted.
`);
}

runPersistedMigration(parseArgs(process.argv.slice(2)))
  .then((result) => {
    process.exitCode = result.exitCode;
  })
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
