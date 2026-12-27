import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import {
  runPrimitivesMigration,
  type MigratePrimitivesResult,
} from './primitives/migrate-primitives.js';
import {
  runRoutesMigration,
  type MigrateRoutesResult,
} from './routes/migrate-routes.js';
import {
  runServicesMigration,
  type MigrateServicesResult,
} from './services/migrate-services.js';
import {
  migrateServiceAutoExpose,
  type MigrateServiceAutoExposeResult,
} from './services/migrate-service-auto-expose.js';
import {
  runInsertionsMigration,
  type MigrateInsertionsResult,
} from './insertions/migrate-insertions.js';
import {
  runPersistedMigration,
  type MigratePersistedResult,
} from './persisted/migrate-persisted.js';
import {
  runComponentsMigration,
  type MigrateComponentsResult,
} from './components/migrate-components.js';
import {
  runArchitectureMigration,
  type MigrateArchitectureResult,
} from './architecture/migrate-architecture.js';

export type MigrateOptions = {
  rootDir?: string;
  tsConfigFilePath?: string;
  configFilePath?: string;
  files?: readonly string[];
  write?: boolean;
  check?: boolean;
  json?: boolean;
  jsonFilePath?: string;
  failOnManual?: boolean;
  oxlint?: boolean;
  collectionName?: string;
  parentMount?: string;
  parentNames?: readonly string[];
  log?: (message: string) => void;
};

export type MigrateResult = {
  primitives: MigratePrimitivesResult;
  services: MigrateServicesResult;
  serviceExposure: MigrateServiceAutoExposeResult;
  insertions: MigrateInsertionsResult;
  persisted: MigratePersistedResult;
  routes: MigrateRoutesResult;
  components: MigrateComponentsResult;
  architecture: MigrateArchitectureResult;
  changedFiles: string[];
  diagnostics: {
    primitives: MigratePrimitivesResult['diagnostics'];
    services: MigrateServicesResult['diagnostics'];
    serviceExposure: MigrateServiceAutoExposeResult['diagnostics'];
    insertions: MigrateInsertionsResult['diagnostics'];
    persisted: MigratePersistedResult['diagnostics'];
    routes: MigrateRoutesResult['diagnostics'];
    components: MigrateComponentsResult['diagnostics'];
  };
  exitCode: number;
};

export async function runMigration(
  options: MigrateOptions = {},
): Promise<MigrateResult> {
  const log = options.log ?? console.log;
  const stepLog = options.json ? () => undefined : log;
  const shared = {
    rootDir: options.rootDir,
    tsConfigFilePath: options.tsConfigFilePath,
    files: options.files,
    write: options.write,
    check: options.check,
    failOnManual: options.failOnManual,
    log: stepLog,
  };

  if (!options.json) log('1/8 Migrating primitives and Signal Forms...');
  const primitives = await runPrimitivesMigration({
    ...shared,
    oxlint: options.oxlint,
  });

  if (!options.json) log('2/8 Migrating Angular services...');
  const services = await runServicesMigration({
    ...shared,
    configFilePath: options.configFilePath,
    oxlint: options.oxlint,
  });

  // craftService exposes the named primitives it yields: its `return` goes.
  if (!options.json) log('3/8 Migrating craftService exposure...');
  const rootDir = resolve(options.rootDir ?? process.cwd());
  const serviceExposure = await migrateServiceAutoExpose({
    paths: options.files?.length
      ? options.files.map((file) => resolve(rootDir, file))
      : [
          join(rootDir, '**/*.ts'),
          `!${join(rootDir, '**/node_modules/**')}`,
          `!${join(rootDir, '**/dist/**')}`,
          `!${join(rootDir, '**/.angular/**')}`,
          `!${join(rootDir, '**/*.d.ts')}`,
        ],
    write: options.write === true,
    log: stepLog,
  });

  // Insertions expose what they yield: object-returning insertions become
  // generators.
  if (!options.json) log('4/8 Migrating primitive insertions...');
  const insertions = await runInsertionsMigration({
    ...shared,
    oxlint: options.oxlint,
  });

  if (!options.json) log('5/8 Renaming persisted insertions...');
  const persisted = await runPersistedMigration(shared);

  if (!options.json) log('6/8 Migrating Angular routes...');
  const routes = await runRoutesMigration({
    ...shared,
    collectionName: options.collectionName,
    parentMount: options.parentMount,
    parentNames: options.parentNames,
  });

  if (!options.json) log('7/8 Migrating Craft components and directives...');
  const components = await runComponentsMigration({
    ...shared,
    oxlint: options.oxlint,
  });

  if (!options.json) log('8/8 Scaffolding architecture tests...');
  const architecture = await runArchitectureMigration({
    rootDir: options.rootDir,
    tsConfigFilePath: options.tsConfigFilePath,
    write: options.write,
    check: options.check,
    log: stepLog,
  });

  const result: MigrateResult = {
    primitives,
    services,
    serviceExposure,
    insertions,
    persisted,
    routes,
    components,
    architecture,
    changedFiles: [
      ...new Set([
        ...primitives.changedFiles,
        ...services.changedFiles,
        ...serviceExposure.changedFiles,
        ...insertions.changedFiles,
        ...persisted.changedFiles,
        ...routes.changedFiles,
        ...components.changedFiles,
        ...architecture.changedFiles,
      ]),
    ],
    diagnostics: {
      primitives: primitives.diagnostics,
      services: services.diagnostics,
      serviceExposure: serviceExposure.diagnostics,
      insertions: insertions.diagnostics,
      persisted: persisted.diagnostics,
      routes: routes.diagnostics,
      components: components.diagnostics,
    },
    exitCode: Math.max(
      primitives.exitCode,
      services.exitCode,
      options.failOnManual && serviceExposure.diagnostics.length > 0 ? 1 : 0,
      insertions.exitCode,
      persisted.exitCode,
      routes.exitCode,
      components.exitCode,
      architecture.exitCode,
    ),
  };

  if (options.jsonFilePath) {
    const path = resolve(options.jsonFilePath);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  }

  if (options.json) log(JSON.stringify(result, null, 2));
  else {
    const manualCount =
      primitives.diagnostics.length +
      services.diagnostics.length +
      serviceExposure.diagnostics.length +
      insertions.diagnostics.filter((item) => item.manual).length +
      persisted.diagnostics.length +
      routes.diagnostics.length +
      components.diagnostics.length;
    log(
      `Migration complete: ${result.changedFiles.length} changed file(s), ${manualCount} manual diagnostic(s).`,
    );
    if (manualCount > 0) {
      log(
        'Review the diagnostics, then run the project type-check, tests and production build.',
      );
    }
  }

  return result;
}
