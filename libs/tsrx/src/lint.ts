/**
 * Lint des `.tsrx`. Oxlint ne les lit pas : chacun est compilé dans un dossier
 * temporaire, hors des sources, Oxlint lint le TypeScript produit, puis chaque
 * diagnostic est ramené à sa position dans le `.tsrx`.
 */
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { compile, type CompileResult } from './compile.ts';
import { TsrxCompileError } from './error.ts';
import type { Position } from './output.ts';

/**
 * Règles levées dans les `.tsrx` seulement : un composant peut y dériver ses
 * propres données, pour une prise en main sans service. L'hyperscript les garde.
 */
const RELAXED_RULES = new Set(['craft-ts(no-craft-computed-in-component)']);

export interface LintDiagnostic {
  readonly file: string;
  /** À partir de 1 ; 0 quand le diagnostic ne désigne aucune position. */
  readonly line: number;
  readonly column: number;
  readonly severity: string;
  readonly code: string;
  readonly message: string;
}

export interface LintOptions {
  /** Dossier du projet : ses `.tsrx` sont sous `src`, à côté de `tsconfig.json`. */
  readonly project: string;
  /** Le binaire Oxlint, lancé depuis `cwd`. */
  readonly oxlint: string;
  readonly cwd: string;
}

/** Position `.tsrx` d'un décalage du code produit. */
export function sourceOffset(
  positions: readonly Position[],
  offset: number,
): number | undefined {
  let inside: Position | undefined;
  let before: Position | undefined;
  for (const position of positions) {
    const { generatedStart, generatedLength } = position;
    if (generatedStart > offset) continue;
    // Un signe ajouté par le compilateur revient au morceau qui le précède.
    if (!before || generatedStart > before.generatedStart) before = position;
    if (
      offset < generatedStart + generatedLength &&
      (!inside || generatedLength < inside.generatedLength)
    )
      inside = position;
  }
  if (!inside) return before?.sourceStart;
  return inside.sourceLength === inside.generatedLength
    ? inside.sourceStart + offset - inside.generatedStart
    : inside.sourceStart;
}

function lineColumn(source: string, offset: number) {
  const before = source.slice(0, offset).split('\n');
  return { line: before.length, column: before[before.length - 1].length + 1 };
}

function tsrxFiles(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === 'node_modules') return [];
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return tsrxFiles(path);
    return entry.name.endsWith('.tsrx') ? [path] : [];
  });
}

interface OxlintDiagnostic {
  readonly filename: string;
  readonly severity: string;
  readonly code?: string;
  readonly message: string;
  /** Décalages en octets UTF-8. */
  readonly labels: readonly { readonly span: { readonly offset: number } }[];
}

interface Copy {
  readonly file: string;
  readonly source: string;
  readonly compiled: CompileResult;
}

export function lintTsrx({
  project,
  oxlint,
  cwd,
}: LintOptions): LintDiagnostic[] {
  const root = resolve(cwd, project);
  const diagnostics: LintDiagnostic[] = [];
  const copies = new Map<string, Copy>();
  const folder = mkdtempSync(join(root, 'tsrx-lint-'));
  try {
    for (const file of tsrxFiles(join(root, 'src'))) {
      const source = readFileSync(file, 'utf8');
      let compiled: CompileResult;
      try {
        compiled = compile(source, file);
      } catch (error) {
        if (!(error instanceof TsrxCompileError)) throw error;
        diagnostics.push({
          file: relative(cwd, file),
          ...error.loc,
          severity: 'error',
          code: 'tsrx',
          message: error.message,
        });
        continue;
      }
      const copy = join(folder, relative(root, file).replace(/\.tsrx$/, '.ts'));
      mkdirSync(dirname(copy), { recursive: true });
      writeFileSync(copy, compiled.code);
      copies.set(copy, { file, source, compiled });
    }
    if (copies.size === 0) return diagnostics;

    // Les règles typées lisent le `tsconfig` le plus proche. `rootDirs` résout
    // les imports relatifs d'une copie comme depuis le fichier d'origine.
    writeFileSync(
      join(folder, 'tsconfig.json'),
      JSON.stringify({
        extends: '../tsconfig.json',
        compilerOptions: { rootDirs: ['.', '..'], types: [], noEmit: true },
        files: [...copies.keys()].map((copy) => relative(folder, copy)),
        include: ['../src/**/*.d.ts'],
        references: [],
      }),
    );

    const run = spawnSync(
      oxlint,
      [
        '--format',
        'json',
        // Les copies sont ignorées par git : Oxlint doit les lire malgré tout.
        '--no-ignore',
        ...[...copies.keys()].map((c) => relative(cwd, c)),
      ],
      { cwd, encoding: 'utf8', maxBuffer: 1 << 26 },
    );
    const start = run.stdout?.indexOf('{') ?? -1;
    if (run.error || start < 0)
      throw new Error(
        `Oxlint n’a pas rendu de rapport : ${run.error?.message ?? run.stdout + run.stderr}`,
      );
    const report: { diagnostics: OxlintDiagnostic[] } = JSON.parse(
      run.stdout.slice(start),
    );

    for (const diagnostic of report.diagnostics) {
      const { severity, code = 'oxlint', message } = diagnostic;
      // `--allow` ne l'emporte pas sur la configuration du projet.
      if (RELAXED_RULES.has(code)) continue;
      const copy = copies.get(resolve(cwd, diagnostic.filename));
      const span = diagnostic.labels[0]?.span;
      let at = { line: 0, column: 0 };
      if (copy && span) {
        const generated = Buffer.from(copy.compiled.code)
          .subarray(0, span.offset)
          .toString().length;
        const offset = sourceOffset(copy.compiled.positions, generated);
        if (offset !== undefined) at = lineColumn(copy.source, offset);
      }
      diagnostics.push({
        file: copy ? relative(cwd, copy.file) : diagnostic.filename,
        ...at,
        severity,
        code,
        message,
      });
    }
    if (
      run.status !== 0 &&
      !report.diagnostics.some((d) => d.severity === 'error')
    )
      throw new Error(`Oxlint a échoué (${run.status}) : ${run.stderr}`);
    return diagnostics;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
