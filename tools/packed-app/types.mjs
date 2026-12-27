/**
 * Type-checks the installed packages as their user does: both module
 * resolutions, declarations included, on TypeScript 7 and TypeScript 6.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

import { tscBinary } from '../tsc.mjs';
import { assertCraftOrigin } from './origin.mjs';
import { run } from './run.mjs';

const witness = 'src/forgotten-provider.ts';
// What the compiler must say about it: another error would prove nothing.
const reason = `'services to provide': "Greeter"`;

export const resolutions = {
  bundler: { module: 'esnext', moduleResolution: 'bundler' },
  nodenext: { module: 'nodenext', moduleResolution: 'nodenext' },
};

/** One import per entry of every package, so no declaration goes unread. */
export function entryImports(packages) {
  return packages
    .flatMap(({ name, manifest }) =>
      Object.keys(manifest.exports)
        .filter((entry) => entry !== './package.json')
        .map((entry) => `${name}${entry.slice(1)}`),
    )
    .map(
      (specifier, index) => `export * as entry${index} from '${specifier}';\n`,
    )
    .join('');
}

/**
 * The forgotten provider must be the one thing that does not compile. No error
 * would mean the types turned into `any`; an error elsewhere, that a
 * declaration is broken.
 */
export function typeProblems(code, output) {
  const errors = output
    .split('\n')
    .filter((line) => /(?:^|: |\): )error TS\d+/.test(line));
  const elsewhere = errors.filter((line) => !line.startsWith(`${witness}(`));
  if (elsewhere.length > 0) return elsewhere;
  if (code === 0 || errors.length === 0 || !output.includes(reason)) {
    return [`${witness}: the missing provider is no longer reported.`];
  }
  return [];
}

function compilers(root) {
  return {
    'TS 7': tscBinary(root, {}),
    'TS 6': join(root, 'node_modules/typescript/bin/tsc'),
  };
}

export async function checkTypes({ root, consumer, packages, env }) {
  writeFileSync(join(consumer, 'src/entries.ts'), entryImports(packages));
  const failures = [];
  const versions = {};
  for (const [compiler, binary] of Object.entries(compilers(root))) {
    const version = await run(process.execPath, [binary, '--version'], { env });
    versions[compiler] = version.stdout.trim();
    for (const [resolution, options] of Object.entries(resolutions)) {
      const label = `${compiler} ${resolution}`;
      const config = `tsconfig.${resolution}.json`;
      writeFileSync(
        join(consumer, config),
        JSON.stringify({
          compilerOptions: {
            ...options,
            target: 'es2022',
            lib: ['es2022', 'dom', 'dom.iterable', 'esnext.disposable'],
            types: ['node', 'vite/client'],
            strict: true,
            noEmit: true,
            skipLibCheck: false,
          },
          include: ['src'],
        }),
      );
      const started = performance.now();
      const result = await run(
        process.execPath,
        [binary, '-p', config, '--pretty', 'false', '--listFiles'],
        { cwd: consumer, env },
      );
      const output = result.stdout + result.stderr;
      const problems = typeProblems(result.code, output);
      console.log(
        `types ${label}: ${problems.length === 0 ? 'ok' : `${problems.length} problem(s)`}, ${Math.round(performance.now() - started)} ms`,
      );
      if (problems.length > 0) {
        failures.push(`${label}:\n  ${problems.slice(0, 8).join('\n  ')}`);
      }
      assertCraftOrigin(
        output.split('\n').filter((line) => /^([/\\]|[A-Z]:)/.test(line)),
        consumer,
        packages.map(({ name }) => name),
        `tsc ${label}`,
      );
    }
  }
  console.log(`compilers: ${JSON.stringify(versions)}`);
  if (failures.length > 0) {
    throw new Error(`types of the installed packages:\n${failures.join('\n')}`);
  }
}
