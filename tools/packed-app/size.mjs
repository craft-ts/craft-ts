/**
 * What an application pays for the installed packages, against the reference
 * values written in `size-budget.json`. A package that loses `sideEffects`, or
 * an import that drags a whole package along, shows up here.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { assertCraftOrigin } from './origin.mjs';

const budgetFile = join(import.meta.dirname, 'size-budget.json');
const update = 'node tools/packed-app/check.mjs --update-size-budget';
const entry = '\0entry';

const used = [
  ['core: state', '@craft-ts/core', 'state'],
  ['core: query', '@craft-ts/core', 'query'],
  ['component: div', '@craft-ts/component', 'div'],
  ['style: all of it', '@craft-ts/style', '*'],
];

export function sizeCases(packageNames) {
  return [
    ...used.map(([name, from, binding]) => ({
      name,
      from,
      code:
        binding === '*'
          ? `import * as all from '${from}';console.log(all)`
          : `import {${binding}} from '${from}';console.log(${binding})`,
    })),
    // Imported and never read: a tree-shakable package adds nothing.
    ...packageNames.map((from) => ({
      name: `unused import: ${from}`,
      unused: true,
      code: `import * as all from '${from}'`,
    })),
  ];
}

/** Everything that keeps the measures from passing, as messages. */
export function sizeProblems(cases, measures, budget) {
  const measured = cases.flatMap(({ name, unused }) => {
    const { minified, gzip } = measures[name];
    if (unused) {
      return minified === 0
        ? []
        : [
            `${name}: ${minified} bytes minified, expected 0. Check "sideEffects" in its package.json.`,
          ];
    }
    const reference = budget.cases[name];
    if (!reference) {
      return [`${name}: no reference value. Record it with: ${update}`];
    }
    const limit = Math.floor(reference.gzip * (1 + budget.tolerance));
    return gzip <= limit
      ? []
      : [
          `${name}: ${gzip} bytes gzip, reference ${reference.gzip}, limit ${limit} (+${budget.tolerance * 100} %). If the growth is wanted, run: ${update}, and commit size-budget.json.`,
        ];
  });
  const stale = Object.keys(budget.cases)
    .filter((name) => !cases.some((item) => item.name === name))
    .map((name) => `${name}: in the budget, measured by nothing.`);
  return [...measured, ...stale];
}

async function bundle(rolldown, consumer, { name, code, from }) {
  const build = await rolldown({
    input: entry,
    cwd: consumer,
    platform: 'browser',
    transform: { define: { 'process.env.NODE_ENV': '"production"' } },
    plugins: [
      {
        name: 'entry',
        resolveId: (id) => (id === entry ? id : undefined),
        load: (id) => (id === entry ? code : undefined),
      },
    ],
    onLog(level, log) {
      // An unresolved import would be left out, and measure as very small.
      if (log.code === 'UNRESOLVED_IMPORT') throw new Error(log.message);
    },
  });
  try {
    const { output } = await build.generate({
      format: 'esm',
      codeSplitting: false,
      minify: true,
    });
    if (from) {
      assertCraftOrigin(output[0].moduleIds, consumer, [from], name);
    }
    const text = output[0].code.trim();
    return {
      minified: Buffer.byteLength(text),
      gzip: text ? gzipSync(text).length : 0,
    };
  } finally {
    await build.close();
  }
}

export async function checkSize({ consumer, packages, updateBudget }) {
  const { rolldown } = await import('rolldown');
  const cases = sizeCases(packages.map(({ name }) => name));
  const measures = {};
  for (const item of cases) {
    measures[item.name] = await bundle(rolldown, consumer, item);
    const { minified, gzip } = measures[item.name];
    console.log(`size ${item.name}: ${minified} minified, ${gzip} gzip`);
  }
  const { tolerance } = JSON.parse(readFileSync(budgetFile, 'utf8'));
  const budget = updateBudget
    ? {
        tolerance,
        cases: Object.fromEntries(
          cases
            .filter(({ unused }) => !unused)
            .map(({ name }) => [name, measures[name]]),
        ),
      }
    : JSON.parse(readFileSync(budgetFile, 'utf8'));
  const problems = sizeProblems(cases, measures, budget);
  if (problems.length > 0) {
    throw new Error(`size:\n${problems.join('\n')}`);
  }
  if (updateBudget) {
    writeFileSync(budgetFile, `${JSON.stringify(budget, null, 2)}\n`);
    console.log('size-budget.json updated.');
  }
}
