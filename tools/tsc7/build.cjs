// Library build with the TypeScript 7 compiler.
//
// `@nx/js:tsc` drives the compiler through its JavaScript API, which TypeScript 7
// no longer ships. This executor keeps what Nx did around the compiler — the
// path mappings to built dependencies, the assets and the published
// `package.json` — and compiles with the native `tsc` binary.

const { spawnSync } = require('node:child_process');
const { mkdirSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { dirname, join, relative, resolve, sep } = require('node:path');

const { updatePackageJson } = require('@nx/js');
const {
  CopyAssetsHandler,
  calculateProjectBuildableDependencies,
  createTmpTsConfig,
} = require('@nx/js/internal');

/**
 * The TypeScript 7 binary, resolved by package name: `node_modules/.bin/tsc` is
 * claimed by both `typescript` (6, kept for the compiler API) and this one.
 */
function tscBinary(root) {
  const manifest = require.resolve('@typescript/native/package.json', {
    paths: [root],
  });
  return join(dirname(manifest), 'bin', 'tsc');
}

module.exports = async function build(options, context) {
  const root = context.root;
  const projectName = context.projectName;
  const projectRoot = context.projectsConfigurations.projects[projectName].root;
  const outputPath = resolve(root, options.outputPath);
  if (!outputPath.startsWith(join(root, 'dist') + sep)) {
    throw new Error(
      `outputPath must stay under dist/, it is deleted before each build: ${options.outputPath}`,
    );
  }

  const { target, dependencies } = calculateProjectBuildableDependencies(
    context.taskGraph,
    context.projectGraph,
    root,
    projectName,
    context.targetName,
    context.configurationName,
  );

  // `@craft-ts/*` dependencies resolve to their built declarations, not to
  // their sources.
  const tsConfig = dependencies.length
    ? createTmpTsConfig(
        join(root, options.tsConfig),
        root,
        projectRoot,
        dependencies,
      )
    : join(root, options.tsConfig);

  // `references` is the one tsconfig key that `extends` does not inherit. The
  // build must not follow project references (`@nx/js:tsc` never did): they
  // would redirect imports to the references' own outputs.
  const buildTsConfig = join(root, 'tmp', projectRoot, 'tsconfig.tsc7.json');
  mkdirSync(dirname(buildTsConfig), { recursive: true });
  writeFileSync(
    buildTsConfig,
    JSON.stringify({
      // A bare `extends` would be read as a package name.
      extends: `./${relative(dirname(buildTsConfig), tsConfig)}`,
      compilerOptions: {
        // `composite` forbids dropping the incremental state, which would end
        // up in the published package.
        composite: false,
        incremental: false,
        // TypeScript 7 imports `__rewriteRelativeImportExtension` from `tslib`
        // (2.8+) where TypeScript 6 inlined it. Inlining keeps the published
        // output free of a `tslib` runtime import.
        importHelpers: false,
        noEmitOnError: true,
        outDir: outputPath,
        rootDir: join(root, projectRoot),
      },
    }),
  );

  rmSync(outputPath, { recursive: true, force: true });

  const { status, error } = spawnSync(
    process.execPath,
    [tscBinary(root), '-p', buildTsConfig, '--pretty', 'false'],
    { cwd: root, stdio: 'inherit' },
  );
  if (error) throw error;
  if (status !== 0) return { success: false };

  await new CopyAssetsHandler({
    projectDir: projectRoot,
    rootDir: root,
    outputDir: options.outputPath,
    assets: options.assets ?? [],
  }).processAllAssetsOnce();

  const { type } = JSON.parse(
    readFileSync(join(root, projectRoot, 'package.json'), 'utf8'),
  );
  updatePackageJson(
    {
      main: options.main,
      outputPath,
      projectRoot,
      rootDir: join(root, projectRoot),
      format: [type === 'module' ? 'esm' : 'cjs'],
    },
    context,
    target,
    dependencies,
  );

  return { success: true };
};
