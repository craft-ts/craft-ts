#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  analyzeDependencyGraph,
  writeDependencyGraph,
  type WriteDependencyGraphOptions,
} from '../scripts/dependency-graph.js';
import { loadDependencyGraphForCommand } from '../scripts/dependency-graph-cache.js';
import { churnFromGitLog } from '../scripts/graph-metrics.js';
import type { IstanbulCoverageMap } from '../scripts/graph-coverage.js';
import { createMarkdownDocsCollector } from '../scripts/graph-docs.js';
import { mergeStyleDump, type StyleDump } from '../scripts/style-graph.js';
import {
  paletteContrastMatrix,
  styleDebt,
  styleImpact,
  styleMatrix,
} from '../scripts/style-report.js';
import {
  analyzeTextContrast,
  formatTextContrastReport,
  textContrastExitCode,
  textContrastReport,
} from '../scripts/style-contrast.js';
import { assertReadableTsrx } from '../scripts/unreadable-tsrx.js';

const DEFAULT_STYLE_DUMP = 'tmp/craft-style-graph.json';

function readDump(path: string): StyleDump {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as StyleDump;
  } catch {
    throw new Error(
      `craft-graph: no style dump at '${path}'. It is written by the build plugin — give craftStyle({ dumpPath }) a path, run a build, or point at it with --style-dump.`,
    );
  }
}

/**
 * The style questions answer from the dump alone.
 *
 * They deliberately do **not** build the TypeScript program: the whole point of
 * asking "what does this token change affect?" is to answer it in the time it
 * takes to decide whether to run the visual suite. A question that costs a full
 * typecheck gets asked once and then never again.
 *
 * `--style-contrast` is the exception and is handled separately: a contrast
 * proof needs to know which element carries which class and what sits above
 * it, and no dump has ever seen a template.
 */
function runStyleQuery(argv: string[]): boolean {
  const impacted: string[] = [];
  let dumpPath = DEFAULT_STYLE_DUMP;
  let mode: 'impacted' | 'matrix' | 'debt' | 'palette' | undefined;

  for (let index = 0; index < argv.length; index += 1) {
    switch (argv[index]) {
      case '--impacted':
        mode = 'impacted';
        impacted.push(argv[++index]);
        break;
      case '--style-matrix':
        mode = 'matrix';
        break;
      case '--style-debt':
        mode = 'debt';
        break;
      case '--palette-contrast':
        mode = 'palette';
        break;
      case '--style-dump':
        dumpPath = argv[++index];
        break;
      default:
        break;
    }
  }
  if (!mode) return false;

  const dump = readDump(dumpPath);
  const report =
    mode === 'impacted'
      ? styleImpact(dump, impacted)
      : mode === 'matrix'
        ? styleMatrix(dump)
        : mode === 'palette'
          ? paletteContrastMatrix(dump)
          : styleDebt(dump);
  console.log(JSON.stringify(report, null, 2));
  return true;
}

/* ------------------------------------------------------------------------ *
 * Contrast
 * ------------------------------------------------------------------------ */

interface ContrastRun {
  readonly dumpPath: string;
  readonly json: boolean;
  /**
   * Whether a result nobody could prove is allowed through.
   *
   * Off by default, and the flag has to be typed. A tool whose default is
   * "unknown counts as fine" reports a clean bill on an application it
   * understood half of, which is the failure mode this whole analysis exists
   * to avoid — a green check that means nothing.
   */
  readonly allowIndeterminate: boolean;
  readonly graph: WriteDependencyGraphOptions;
}

function parseContrastRun(argv: string[]): ContrastRun | undefined {
  if (!argv.includes('--style-contrast')) return undefined;
  const graph: WriteDependencyGraphOptions = {
    rootDir: process.cwd(),
    outputPath: 'craft-dependency-graph',
    format: 'json',
  };
  let dumpPath = DEFAULT_STYLE_DUMP;
  let json = false;
  let allowIndeterminate = false;

  for (let index = 0; index < argv.length; index += 1) {
    switch (argv[index]) {
      case '--style-contrast':
        break;
      case '--style-dump':
        dumpPath = argv[++index];
        break;
      case '--json':
        json = true;
        break;
      case '--allow-indeterminate':
        allowIndeterminate = true;
        break;
      case '--project':
      case '--tsconfig':
        graph.tsConfigFilePath = argv[++index];
        break;
      case '--runExternalCode':
        graph.runExternalCode = true;
        break;
      case '--root':
        graph.rootDir = argv[++index];
        break;
      case '--include':
        graph.include = [...(graph.include ?? []), argv[++index]];
        break;
      default:
        throw new Error(
          `craft-graph --style-contrast: unknown argument ${argv[index]}.`,
        );
    }
  }
  return { dumpPath, json, allowIndeterminate, graph };
}

function runContrast(run: ContrastRun): number {
  const dump = readDump(run.dumpPath);
  const analyzed = analyzeDependencyGraph({
    rootDir: run.graph.rootDir,
    ...(run.graph.tsConfigFilePath
      ? { tsConfigFilePath: run.graph.tsConfigFilePath }
      : {}),
    ...(run.graph.include ? { include: run.graph.include } : {}),
    ...(run.graph.runExternalCode ? { runExternalCode: true } : {}),
  });
  assertReadableTsrx(analyzed);
  const graph = mergeStyleDump(analyzed, dump);
  const report = textContrastReport(analyzeTextContrast(graph, dump), {
    allowIndeterminate: run.allowIndeterminate,
  });
  console.log(
    run.json
      ? JSON.stringify(report, null, 2)
      : formatTextContrastReport(report),
  );
  return textContrastExitCode(report);
}

/* ------------------------------------------------------------------------ *
 * The graph itself
 * ------------------------------------------------------------------------ */

interface GraphRun {
  readonly options: WriteDependencyGraphOptions;
  readonly cacheEnabled: boolean;
  /** `git log --since` value; churn is only read when it is given. */
  readonly churnSince?: string;
  /** Path of an Istanbul `coverage-final.json`, relative to the root. */
  readonly coveragePath?: string;
}

function readCoverage(rootDir: string, path: string): IstanbulCoverageMap {
  const absolute = resolve(rootDir, path);
  try {
    return JSON.parse(readFileSync(absolute, 'utf8')) as IstanbulCoverageMap;
  } catch {
    throw new Error(
      `craft-graph --coverage: cannot read ${absolute}. Write it with 'vitest run --coverage --coverage.reporter=json'.`,
    );
  }
}

/**
 * Commits per file since a date, read from git.
 *
 * Lives in the binary on purpose: the report builder receives the numbers and
 * never touches git, so it stays a pure function a test can call.
 */
function readGitChurn(
  rootDir: string,
  since: string,
): ReadonlyMap<string, number> {
  const git = (args: readonly string[], cwd: string): string => {
    const result = spawnSync('git', args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      throw new Error(
        `craft-graph --churn-since: git ${args[0]} failed: ${result.stderr.trim()}`,
      );
    }
    return result.stdout;
  };
  const repositoryRoot = git(['rev-parse', '--show-toplevel'], rootDir).trim();
  return churnFromGitLog(
    git(
      ['log', `--since=${since}`, '--name-only', '--pretty=format:'],
      repositoryRoot,
    ),
    repositoryRoot,
  );
}

function parseArgs(argv: string[]): GraphRun {
  const options: WriteDependencyGraphOptions = {
    rootDir: process.cwd(),
    outputPath: 'craft-dependency-graph',
    format: 'both',
  };
  let churnSince: string | undefined;
  let coveragePath: string | undefined;
  let cacheEnabled = true;
  const docs: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    switch (argument) {
      case '--project':
      case '--tsconfig':
        options.tsConfigFilePath = argv[++index];
        break;
      case '--runExternalCode':
        options.runExternalCode = true;
        break;
      case '--root':
        options.rootDir = argv[++index];
        break;
      case '--out':
        options.outputPath = argv[++index];
        break;
      case '--format': {
        const format = argv[++index];
        if (
          format !== 'json' &&
          format !== 'mermaid' &&
          format !== 'html' &&
          format !== 'both' &&
          format !== 'all' &&
          format !== 'report'
        ) {
          throw new Error(
            '--format must be json, mermaid, html, both, all, or report.',
          );
        }
        options.format = format;
        break;
      }
      case '--include':
        options.include = [...(options.include ?? []), argv[++index]];
        break;
      case '--no-cache':
        cacheEnabled = false;
        break;
      case '--feature-glob':
        options.report = { ...options.report, featureGlob: argv[++index] };
        break;
      case '--churn-since':
        churnSince = argv[++index];
        break;
      case '--coverage':
        coveragePath = argv[++index];
        break;
      case '--docs':
        docs.push(argv[++index]);
        break;
      case '--style-dump':
        index += 1;
        break;
      case '--help':
      case '-h':
        printHelp();
        process.exit(0);
        break;
      default:
        throw new Error(`Unknown argument: ${argument}`);
    }
  }
  if (docs.length > 0) {
    options.collectors = [
      ...(options.collectors ?? []),
      createMarkdownDocsCollector({ include: docs }),
    ];
  }
  return {
    options,
    cacheEnabled,
    ...(churnSince === undefined ? {} : { churnSince }),
    ...(coveragePath === undefined ? {} : { coveragePath }),
  };
}

function printHelp(): void {
  console.log(`Usage: craft-graph [options]

Builds a static CraftTS dependency graph from TypeScript and type metadata.
No runtime instrumentation is used.

Options:
  --project, --tsconfig <path> TypeScript application config.
  --root <dir>                 Workspace root. Defaults to cwd.
  --runExternalCode            Run the content mappers the tsconfig declares
                               (.tsrx for instance), which execute code of the
                               project. Without it they are reported unreadable.
  --out <path>                 Output basename. Defaults to craft-dependency-graph.
  --format <format>            json, mermaid, html, both, all, or report.
                               Defaults to both.
                               json/both/all also write a .architecture.ts catalog.
                               html creates one self-contained visualizer file.
                               report/all write <out>.report.md and .report.json:
                               god nodes, hotspots, cycles, unused methods and
                               architecture violations.
  --include <text>             Restrict analysis to source paths containing text.
  --no-cache                   Run analysis directly. By default, identical
                               TypeScript programs share the local graph cache.
  --feature-glob <glob>        Report relations between features, e.g.
                               'src/features/:feature/**'.
  --churn-since <date>         Weigh hotspots by the commits touching each file
                               since that date (any git --since value).
  --coverage <file>            Attach statement coverage from an Istanbul
                               coverage-final.json to the nodes, the report
                               (coverage per route) and the explorer.
  --docs <glob>                Link Markdown pages matching the glob to the
                               routes, components, services and primitives they
                               name in inline code. Repeatable.

Style queries, answered from the emitted dump without building the program:
  --impacted <--x>             Sheet classes a change to that custom property
                               can be seen in. Repeatable. Falls back to "all"
                               — and says so — for a name the graph does not know.
  --style-matrix               What the application costs to capture.
  --style-debt                 Escape hatches, unmet obligations, dangling
                               variables, and the components nobody styles.
  --palette-contrast           Every colour pair the palette can express, with
                               its light and dark ratios. Informative: it never
                               fails the run, because a pair nobody renders is
                               not a bug.
  --style-dump <path>          Defaults to ${DEFAULT_STYLE_DUMP}.

Text contrast, which does build the program because it needs the templates:
  --style-contrast             Proves WCAG 2.2 AA text contrast for every
                               element the graph knows holds text, in every
                               scenario the sheets can produce. Exits non-zero
                               on a violation.
  --json                       Machine-readable report, stable across runs.
  --allow-indeterminate        Downgrade unprovable results from error to
                               warning. Off by default: a check whose default
                               treats "unknown" as "fine" reports a clean bill
                               on an application it understood half of.
`);
}

const argv = process.argv.slice(2);

const contrast = parseContrastRun(argv);
if (contrast) {
  try {
    process.exitCode = runContrast(contrast);
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
} else if (!runStyleQuery(argv)) {
  Promise.resolve()
    .then(async () => {
      const { options, churnSince, coveragePath, cacheEnabled } =
        parseArgs(argv);
      const rootDir = resolve(options.rootDir ?? process.cwd());
      const outputOptions: WriteDependencyGraphOptions = {
        ...options,
        ...(coveragePath === undefined
          ? {}
          : { coverage: readCoverage(rootDir, coveragePath) }),
        ...(churnSince === undefined
          ? {}
          : {
              report: {
                ...options.report,
                churn: readGitChurn(rootDir, churnSince),
              },
            }),
      };
      const { graph, cache } = await loadDependencyGraphForCommand(options, {
        enabled: cacheEnabled,
      });
      // Before writing: an incomplete graph must not replace a complete one.
      assertReadableTsrx(graph);
      return { graph: await writeDependencyGraph(outputOptions, graph), cache };
    })
    .then(({ graph, cache }) => {
      console.log(
        `Craft graph cache: ${
          {
            hit: 'hit (restored analysis)',
            miss: 'miss (analysed and stored)',
            disabled: 'disabled (analysed)',
            unavailable: 'unavailable (analysed)',
          }[cache]
        }.`,
      );
      console.log(
        `Craft graph written: ${graph.nodes.length} nodes, ${graph.edges.length} edges.`,
      );
    })
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}
