import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import {
  Node,
  Project,
  QuoteKind,
  SyntaxKind,
  VariableDeclarationKind,
  ts,
  type ArrowFunction,
  type CallExpression,
  type FunctionExpression,
  type ImportDeclaration,
  type ObjectLiteralElementLike,
  type ObjectLiteralExpression,
  type ReturnStatement,
  type SourceFile,
  type VariableDeclaration,
  type YieldExpression,
} from 'ts-morph';

const execFileAsync = promisify(execFile);

// ---------------------------------------------------------------------------
// Insertions that return an object -> insertions that expose what they yield.
//
// Before, an insertion returned its API:
//
//   state('counter', 0, ({ update }) => ({
//     increment: () => update((c) => c + 1),
//     reset: on$(reset$, () => set(0)),
//   }));
//
// Now an insertion is ALWAYS a generator function of its context that never
// returns; its API is what it yields (the craftService mechanism):
//
//   state('counter', 0, function* ({ update }) {
//     yield* craftMethod('increment', () => update((c) => c + 1));
//     yield* on$(reset$, () => set(0));
//   });
//
// Every insertion function given to an insertion-taking primitive or pipe is
// rewritten, innermost first, by editing the raw text (nothing else in the
// file is reprinted). What cannot be rewritten safely (a spread, several
// returns, an early return, a `this`...) is left as is and reported as a
// manual diagnostic with its file:line.
// ---------------------------------------------------------------------------

export type InsertionMigrationDiagnosticCode =
  /** An insertion function the codemod could not rewrite. */
  | 'INSERTION_MANUAL'
  /** A helper / named insertion defined in the project that is old-style. */
  | 'INSERTION_HELPER_MANUAL'
  /** A rewritten insertion that deserves a look (non-blocking). */
  | 'INSERTION_REVIEW';

export type InsertionMigrationDiagnostic = {
  code: InsertionMigrationDiagnosticCode;
  filePath: string;
  line: number;
  message: string;
  /** `true` blocks (left unchanged); `false` is a review notice. */
  manual: boolean;
};

export type MigrateInsertionsOptions = {
  rootDir?: string;
  tsConfigFilePath?: string;
  files?: readonly string[];
  write?: boolean;
  check?: boolean;
  json?: boolean;
  jsonFilePath?: string;
  failOnManual?: boolean;
  eslint?: boolean;
  /** Also rewrite ```ts / ```typescript fences of the Markdown files. */
  markdown?: boolean;
  log?: (message: string) => void;
};

export type MigrateInsertionsResult = {
  changedFiles: string[];
  files: Array<{ filePath: string; changed: boolean; migrated: number }>;
  diagnostics: InsertionMigrationDiagnostic[];
  /** Old-style insertions found before the migration. */
  legacyInsertions: number;
  /** Old-style insertions still on disk (after `--write`, the manual ones). */
  remainingLegacyInsertions: number;
  eslintRan: boolean;
  exitCode: number;
};

// --- what is an insertion ---------------------------------------------------

/**
 * Callee -> the arguments that are insertions. A function there is an
 * insertion; an identifier / call is a helper (checked, never rewritten).
 */
const INSERTION_ARGUMENTS: Readonly<
  Record<string, (args: readonly Node[]) => readonly Node[]>
> = {
  // `state('name', config, ...insertions)` — the unnamed `state(config)`
  // takes no insertion.
  state: (args) => args.slice(2),
  query: (args) => args.slice(2),
  mutation: (args) => args.slice(2),
  asyncProcess: (args) => args.slice(2),
  queryParams: (args) => args.slice(2),
  pathParams: (args) => args.slice(2),
  // `@craft-ts/effect` adapters forward their insertions to the core primitive.
  queryEffect: (args) => args.slice(2),
  mutationEffect: (args) => args.slice(2),
  asyncProcessEffect: (args) => args.slice(2),
  insertSubFormField: (args) => args.slice(2),
  insertSelect: (args) => args.slice(1),
  insertSelectResource: (args) => args.slice(1),
  // Aliases of `insertSelectResource` scoped to a resource kind.
  insertQuerySelect: (args) => args.slice(1),
  insertMutationSelect: (args) => args.slice(1),
  insertAsyncProcessSelect: (args) => args.slice(1),
  insertSelectFormTree: (args) => args.slice(1),
  // `makeFormTreeInsert(hostName, needShape, insertion)`: a single slot.
  makeFormTreeInsert: (args) => args.slice(2, 3),
  insertByIdentifierQuery: (args) => args.slice(0, 1),
  // `insertForm(parallelConfig?, ...insertions)`: the config is an object.
  insertForm: (args) => args,
  // `craftStateMachine(name?, contextFactory, transitions, current, insertion?)`
  craftStateMachine: (args) => {
    const named = isNameLiteral(args[0]) || args.length >= 5;
    const index = named ? 4 : 3;
    return args.slice(index, index + 1);
  },
  insertStatePipe: (args) => args,
  insertQueryPipe: (args) => args,
  insertQueryParamsPipe: (args) => args,
  insertMutationPipe: (args) => args,
  insertAsyncProcessPipe: (args) => args,
  insertStateMachinePipe: (args) => args,
  craftPipe: (args) => args.slice(1),
};

/**
 * Creators of a NAMED primitive, with the index of their name argument: such
 * a value is yielded under the key that exposed it.
 */
const NAMED_PRIMITIVE_NAME_ARG: Readonly<Record<string, number>> = {
  state: 0,
  query: 0,
  mutation: 0,
  asyncProcess: 0,
  queryParams: 0,
  craftComputed: 0,
  craftMethod: 0,
  craftEffect: 0,
  craftExpose: 0,
  craftStateMachine: 0,
  source$: 0,
  fromEventToSource$: 1,
  queryEffect: 0,
  mutationEffect: 0,
  asyncProcessEffect: 0,
};

/** Primitives whose name argument is optional and may be inserted. */
const NAMEABLE_WHEN_UNNAMED = new Set(['craftComputed', 'craftStateMachine']);

/** Inside libs/core/src: the file that defines each added symbol. */
const CORE_SYMBOL_FILE: Readonly<Record<string, string>> = {
  craftMethod: 'lib/craft-method',
  craftComputed: 'lib/craft-computed',
  craftExpose: 'lib/craft-primitive-gen',
  craftPrivate: 'lib/craft-primitive-gen',
};

// --- entry point -------------------------------------------------------------

export async function runInsertionsMigration(
  options: MigrateInsertionsOptions = {},
): Promise<MigrateInsertionsResult> {
  const rootDir = resolve(options.rootDir ?? process.cwd());
  const tsConfigFilePath = options.tsConfigFilePath
    ? resolve(options.tsConfigFilePath)
    : defaultTsConfig(rootDir);
  // The rewrite is syntactic: with explicit files, only those are loaded (a
  // whole monorepo does not fit in memory).
  const explicitTsFiles = (options.files ?? [])
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.d.ts'))
    .map((file) => resolve(rootDir, file));
  const project = new Project({
    ...(existsSync(tsConfigFilePath) ? { tsConfigFilePath } : {}),
    manipulationSettings: { quoteKind: QuoteKind.Single },
    skipAddingFilesFromTsConfig: explicitTsFiles.length > 0,
  });
  if (explicitTsFiles.length > 0) {
    project.addSourceFilesAtPaths(explicitTsFiles);
  } else {
    project.addSourceFilesAtPaths([
      join(rootDir, '**/*.ts'),
      ...[
        'node_modules',
        'dist',
        '.angular',
        '.nx',
        '.git',
        '.jj',
        '.claude',
        'tmp',
      ].map((dir) => `!${join(rootDir, `**/${dir}/**`)}`),
      `!${join(rootDir, '**/*.d.ts')}`,
    ]);
  }

  const selected = options.files?.length
    ? new Set(options.files.map((file) => resolve(rootDir, file)))
    : undefined;
  const sourceFiles = project.getSourceFiles().filter((file) => {
    const path = resolve(file.getFilePath());
    return (
      isInside(path, rootDir) &&
      !path.endsWith('.d.ts') &&
      (!selected || selected.has(path))
    );
  });

  // Helpers are looked up before any file is rewritten.
  const diagnostics: InsertionMigrationDiagnostic[] = findLegacyHelpers(
    sourceFiles,
    rootDir,
  );

  const touched: SourceFile[] = [];
  const files: MigrateInsertionsResult['files'] = [];
  let legacyInsertions = 0;
  let remainingAfter = 0;

  for (const sourceFile of sourceFiles) {
    const outcome = migrateInsertionsInSourceFile(sourceFile);
    diagnostics.push(...outcome.diagnostics);
    legacyInsertions += outcome.legacyBefore;
    remainingAfter += outcome.legacyAfter;
    files.push({
      filePath: sourceFile.getFilePath(),
      changed: outcome.changed,
      migrated: outcome.legacyBefore - outcome.legacyAfter,
    });
    if (outcome.changed) touched.push(sourceFile);
  }

  // Markdown: the files named on the command line, or every *.md of the root
  // with --markdown.
  const markdownFiles = await markdownFilesToMigrate(options, rootDir);
  const markdownWrites: Array<{ path: string; text: string }> = [];
  for (const path of markdownFiles) {
    const outcome = migrateInsertionsInMarkdown(
      await readFile(path, 'utf8'),
      path,
    );
    diagnostics.push(...outcome.diagnostics);
    legacyInsertions += outcome.legacyBefore;
    remainingAfter += outcome.legacyAfter;
    files.push({
      filePath: path,
      changed: outcome.changed,
      migrated: outcome.legacyBefore - outcome.legacyAfter,
    });
    if (outcome.changed) markdownWrites.push({ path, text: outcome.text });
  }

  if (options.write) {
    await Promise.all(touched.map((file) => file.save()));
    await Promise.all(
      markdownWrites.map(({ path, text }) => writeFile(path, text, 'utf8')),
    );
  }

  let eslintRan = false;
  if (options.write && options.eslint !== false && touched.length > 0) {
    await runEslint(
      touched.map((file) => file.getFilePath()),
      rootDir,
    );
    eslintRan = true;
  }

  const remainingLegacyInsertions = options.write
    ? remainingAfter
    : legacyInsertions;
  const result: MigrateInsertionsResult = {
    changedFiles: [
      ...touched.map((file) => file.getFilePath()),
      ...markdownWrites.map(({ path }) => path),
    ],
    files,
    diagnostics,
    legacyInsertions,
    remainingLegacyInsertions,
    eslintRan,
    exitCode:
      (options.check && remainingLegacyInsertions > 0) ||
      (options.failOnManual && diagnostics.some((item) => item.manual))
        ? 1
        : 0,
  };

  if (options.jsonFilePath) {
    const path = resolve(options.jsonFilePath);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  }
  const log = options.log ?? console.log;
  if (options.json) log(JSON.stringify(result, null, 2));
  else logSummary(result, log, options.write === true);
  return result;
}

async function markdownFilesToMigrate(
  options: MigrateInsertionsOptions,
  rootDir: string,
): Promise<string[]> {
  const listed = (options.files ?? [])
    .map((file) => resolve(rootDir, file))
    .filter((file) => file.endsWith('.md'));
  if (listed.length > 0 || options.files?.length) return listed;
  if (!options.markdown) return [];
  const project = new Project({ useInMemoryFileSystem: false });
  // `getFileSystem().glob` honours the same negations as the TS scan.
  const paths = project
    .getFileSystem()
    .globSync([
      join(rootDir, '**/*.md'),
      `!${join(rootDir, '**/node_modules/**')}`,
      `!${join(rootDir, '**/dist/**')}`,
      `!${join(rootDir, '**/.angular/**')}`,
    ]);
  return [...paths].map((path) => resolve(path)).sort();
}

// --- one source file ---------------------------------------------------------

export type MigrateInsertionsFileOptions = {
  /** Path used in diagnostics (the Markdown file for a code fence). */
  filePath?: string;
  /** Added to the line numbers of the diagnostics. */
  lineOffset?: number;
  /**
   * Whether missing imports are added. `'when-imports'` adds them only when
   * the file already has import declarations (a docs snippet often has none).
   */
  addImports?: boolean | 'when-imports';
};

export type MigrateInsertionsFileResult = {
  changed: boolean;
  diagnostics: InsertionMigrationDiagnostic[];
  legacyBefore: number;
  legacyAfter: number;
};

type Edit = {
  start: number;
  end: number;
  text: string;
  /** The `yield*` this edit wraps in `craftPrivate(...)`. */
  wrapOf?: Node;
};

/** The `@craft-ts/core` helpers the rewrite writes. */
type Helper = 'craftComputed' | 'craftExpose' | 'craftMethod' | 'craftPrivate';

type FileState = {
  filePath: string;
  lineOffset: number;
  needs: Set<string>;
  diagnostics: InsertionMigrationDiagnostic[];
  computedLocal: string | undefined;
  /** How the file already refers to a helper (`hide`, `craft.craftPrivate`). */
  helpers: Partial<Record<Helper, string>>;
};

/** Rewrites every old-style insertion of an already loaded source file. */
export function migrateInsertionsInSourceFile(
  sourceFile: SourceFile,
  options: MigrateInsertionsFileOptions = {},
): MigrateInsertionsFileResult {
  const original = sourceFile.getFullText();
  const state: FileState = {
    filePath: options.filePath ?? sourceFile.getFilePath(),
    lineOffset: options.lineOffset ?? 0,
    needs: new Set(),
    diagnostics: [],
    computedLocal: angularComputedLocal(sourceFile),
    helpers: helperReferences(sourceFile),
  };

  const candidates = legacyInsertionFunctions(sourceFile);
  const legacyBefore = candidates.length;
  // Innermost first: an outer insertion renders its inner ones' new text.
  const ordered = candidates
    .map((fn) => ({ fn, depth: fn.getAncestors().length }))
    .sort((a, b) => b.depth - a.depth)
    .map(({ fn }) => fn);

  let edits: Edit[] = [];
  for (const fn of ordered) {
    const outcome = rewriteInsertion(fn, edits, state);
    if ('manual' in outcome) {
      report(state, fn, outcome.manual, true, 'INSERTION_MANUAL');
      continue;
    }
    const start = fn.getStart();
    const end = fn.getEnd();
    edits = edits.filter((edit) => !(edit.start >= start && edit.end <= end));
    edits.push({ start, end, text: outcome.text });
    state.needs = new Set([...state.needs, ...outcome.needs]);
    for (const notice of outcome.notices) {
      report(state, fn, notice, false, 'INSERTION_REVIEW');
    }
  }

  if (edits.length > 0) {
    sourceFile.replaceWithText(applyEdits(original, edits));
    const addImports = options.addImports ?? true;
    if (
      addImports === true ||
      (addImports === 'when-imports' &&
        sourceFile.getImportDeclarations().length > 0)
    ) {
      runTextEdits(sourceFile, addMissingImports(sourceFile, state.needs));
    }
    runTextEdits(sourceFile, [
      ...unusedImportRemoval(sourceFile, 'craftUse'),
      ...(state.computedLocal
        ? unusedImportRemoval(sourceFile, state.computedLocal, '@angular/core')
        : []),
    ]);
  }

  return {
    changed: sourceFile.getFullText() !== original,
    diagnostics: state.diagnostics,
    legacyBefore,
    legacyAfter: legacyInsertionFunctions(sourceFile).length,
  };
}

/** Convenience: migrate a TypeScript text (a fixture, a docs snippet...). */
export function migrateInsertionsInText(
  text: string,
  options: MigrateInsertionsFileOptions & { fileName?: string } = {},
): MigrateInsertionsFileResult & { text: string } {
  const project = new Project({
    useInMemoryFileSystem: true,
    manipulationSettings: { quoteKind: QuoteKind.Single },
  });
  const sourceFile = project.createSourceFile(
    options.fileName ?? '/snippet.ts',
    text,
    { overwrite: true },
  );
  const outcome = migrateInsertionsInSourceFile(sourceFile, options);
  return { ...outcome, text: sourceFile.getFullText() };
}

// --- markdown ------------------------------------------------------------------

/**
 * Rewrites the insertions of every ```ts / ```typescript fence. A fence that
 * does not parse as TypeScript (an elided `…`, a partial snippet) is skipped.
 */
export function migrateInsertionsInMarkdown(
  text: string,
  filePath = 'README.md',
): MigrateInsertionsFileResult & { text: string } {
  const lines = text.split('\n');
  const diagnostics: InsertionMigrationDiagnostic[] = [];
  let legacyBefore = 0;
  let legacyAfter = 0;
  const project = new Project({
    useInMemoryFileSystem: true,
    manipulationSettings: { quoteKind: QuoteKind.Single },
  });

  const output: string[] = [];
  let snippetIndex = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const open =
      /^([ \t]*)(`{3,}|~{3,})[ \t]*(ts|typescript)(?:[ \t].*)?$/.exec(line);
    if (!open) {
      output.push(line);
      continue;
    }
    const [, indent, fence] = open;
    const closing = new RegExp(
      `^[ \\t]*${fence![0] === '`' ? '`' : '~'}{${fence!.length},}[ \\t]*$`,
    );
    let end = index + 1;
    while (end < lines.length && !closing.test(lines[end]!)) end += 1;
    if (end >= lines.length) {
      // Unclosed fence: leave the rest of the file alone.
      output.push(...lines.slice(index));
      break;
    }
    const body = lines
      .slice(index + 1, end)
      .map((bodyLine) =>
        bodyLine.startsWith(indent!)
          ? bodyLine.slice(indent!.length)
          : bodyLine,
      );
    const code = body.join('\n');
    let migrated: string | undefined;
    const sourceFile = project.createSourceFile(
      `/snippet-${snippetIndex++}.ts`,
      code,
      { overwrite: true },
    );
    if (!hasParseErrors(sourceFile)) {
      const outcome = migrateInsertionsInSourceFile(sourceFile, {
        filePath,
        lineOffset: index + 1,
        addImports: 'when-imports',
      });
      diagnostics.push(...outcome.diagnostics);
      legacyBefore += outcome.legacyBefore;
      legacyAfter += outcome.legacyAfter;
      if (outcome.changed) migrated = sourceFile.getFullText();
    } else if (looksLikeLegacyInsertion(code)) {
      diagnostics.push({
        code: 'INSERTION_REVIEW',
        filePath,
        line: index + 1,
        message:
          'this code fence does not parse as TypeScript (elided code?) and seems to hold an old-style insertion; migrate it by hand.',
        manual: false,
      });
    }
    project.removeSourceFile(sourceFile);
    output.push(line);
    output.push(
      ...(migrated === undefined
        ? lines.slice(index + 1, end)
        : migrated
            .split('\n')
            .map((codeLine) =>
              codeLine === '' ? '' : `${indent}${codeLine}`,
            )),
    );
    output.push(lines[end]!);
    index = end;
  }
  const result = output.join('\n');
  return {
    text: result,
    changed: result !== text,
    diagnostics,
    legacyBefore,
    legacyAfter,
  };
}

const INSERTION_CALL = new RegExp(
  `\\b(?:${Object.keys(INSERTION_ARGUMENTS)
    .map((name) => name.replace(/\$/g, '\\$'))
    .join('|')})\\s*\\(`,
);

function looksLikeLegacyInsertion(code: string): boolean {
  return INSERTION_CALL.test(code) && /=>\s*\(\s*\{|\breturn\s*\{/.test(code);
}

function hasParseErrors(sourceFile: SourceFile): boolean {
  const parseDiagnostics = (
    sourceFile.compilerNode as unknown as { parseDiagnostics?: unknown[] }
  ).parseDiagnostics;
  return (parseDiagnostics?.length ?? 0) > 0;
}

// --- finding insertions ----------------------------------------------------------

type InsertionFunction = ArrowFunction | FunctionExpression;

/** Every argument in an insertion position of an insertion-taking call. */
function insertionArguments(sourceFile: SourceFile): Node[] {
  const result: Node[] = [];
  for (const call of sourceFile.getDescendantsOfKind(
    SyntaxKind.CallExpression,
  )) {
    const name = insertionCalleeName(call);
    if (!name) continue;
    for (const argument of INSERTION_ARGUMENTS[name]!(call.getArguments())) {
      result.push(argument);
    }
  }
  return result;
}

/**
 * The insertion-taking callee name when it is one of ours: imported from
 * `@craft-ts/*` or a relative module (under its alias or through a namespace
 * import), or not imported nor declared at all (a docs snippet).
 */
function insertionCalleeName(call: CallExpression): string | undefined {
  const name = craftCalleeName(call);
  return name !== undefined && Object.hasOwn(INSERTION_ARGUMENTS, name)
    ? name
    : undefined;
}

/** A module that provides craft-ts: `@craft-ts/*` or a relative module. */
function isCraftModule(module: string): boolean {
  return /^@craft-ts\//.test(module) || module.startsWith('.');
}

/**
 * The craft-ts function `call` invokes, resolved through the binding its
 * callee refers to AT THE CALL SITE: `makeState(...)` is `state` where
 * `makeState` is `import { state as makeState }` from a craft-ts module — not
 * where a parameter or a local `makeState` shadows that import;
 * `craft.state(...)` is `state` where `craft` is a craft-ts namespace import.
 * An identifier nothing declares (a docs snippet) is taken by its name; a
 * local declaration is not ours, except at the top level of the core library
 * itself (which defines the primitives). A callee imported from any other
 * module is not ours either (`undefined`).
 */
function craftCalleeName(call: CallExpression): string | undefined {
  const callee = call.getExpression();
  if (Node.isPropertyAccessExpression(callee)) {
    const object = callee.getExpression();
    if (!Node.isIdentifier(object)) return undefined;
    const binding = resolveBinding(object.compilerNode);
    return binding.kind === 'import' &&
      binding.namespace &&
      isCraftModule(binding.module)
      ? callee.getName()
      : undefined;
  }
  if (!Node.isIdentifier(callee)) return undefined;
  const local = callee.getText();
  const binding = resolveBinding(callee.compilerNode);
  switch (binding.kind) {
    case 'unbound':
      return local;
    case 'import':
      return !binding.namespace && isCraftModule(binding.module)
        ? binding.imported
        : undefined;
    case 'local':
      return ts.isSourceFile(binding.scope) &&
        isCoreSourceFile(call.getSourceFile())
        ? local
        : undefined;
    default:
      return undefined;
  }
}

// --- bindings ------------------------------------------------------------------
//
// The rewrite is syntactic (a whole monorepo does not fit in a type checker),
// so the binding an identifier refers to is found by walking its lexical
// scopes.

type Binding =
  | {
      kind: 'import';
      module: string;
      /** The exported name (`undefined` for a namespace import). */
      imported: string | undefined;
      namespace: boolean;
    }
  | { kind: 'parameter'; fn: ts.Node }
  | { kind: 'local'; scope: ts.Node }
  | { kind: 'unbound' };

const declarationsByScope = new WeakMap<ts.Node, Map<string, Binding>>();

function isFunctionLikeScope(node: ts.Node): node is ts.SignatureDeclaration {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
  );
}

function bindingNames(name: ts.BindingName, into: string[] = []): string[] {
  if (ts.isIdentifier(name)) {
    into.push(name.text);
  } else {
    for (const element of name.elements) {
      if (ts.isBindingElement(element)) bindingNames(element.name, into);
    }
  }
  return into;
}

/** The names a statement declares in its block (`var` aside). */
function lexicalDeclarations(
  statement: ts.Node,
  scope: ts.Node,
  names: Map<string, Binding>,
): void {
  const local: Binding = { kind: 'local', scope };
  if (ts.isVariableStatement(statement)) {
    lexicalDeclarations(statement.declarationList, scope, names);
  } else if (ts.isVariableDeclarationList(statement)) {
    if (!(statement.flags & ts.NodeFlags.BlockScoped)) return;
    for (const declaration of statement.declarations) {
      for (const name of bindingNames(declaration.name)) names.set(name, local);
    }
  } else if (
    (ts.isFunctionDeclaration(statement) ||
      ts.isClassDeclaration(statement) ||
      ts.isEnumDeclaration(statement) ||
      ts.isModuleDeclaration(statement)) &&
    statement.name &&
    ts.isIdentifier(statement.name)
  ) {
    names.set(statement.name.text, local);
  } else if (ts.isImportEqualsDeclaration(statement)) {
    names.set(statement.name.text, local);
  } else if (ts.isImportDeclaration(statement)) {
    const clause = statement.importClause;
    if (!clause || clause.isTypeOnly) return;
    const module = (statement.moduleSpecifier as ts.StringLiteral).text;
    if (clause.name) {
      names.set(clause.name.text, {
        kind: 'import',
        module,
        imported: 'default',
        namespace: false,
      });
    }
    const bindings = clause.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) {
      names.set(bindings.name.text, {
        kind: 'import',
        module,
        imported: undefined,
        namespace: true,
      });
    } else if (bindings) {
      for (const specifier of bindings.elements) {
        if (specifier.isTypeOnly) continue;
        names.set(specifier.name.text, {
          kind: 'import',
          module,
          imported: (specifier.propertyName ?? specifier.name).text,
          namespace: false,
        });
      }
    }
  }
}

/** The `var` declarations of a function or file body (hoisted). */
function hoistedVars(
  root: ts.Node,
  scope: ts.Node,
  names: Map<string, Binding>,
): void {
  const visit = (node: ts.Node): void => {
    if (isFunctionLikeScope(node) || ts.isClassLike(node)) return;
    if (
      ts.isVariableDeclarationList(node) &&
      !(node.flags & ts.NodeFlags.BlockScoped)
    ) {
      for (const declaration of node.declarations) {
        for (const name of bindingNames(declaration.name)) {
          names.set(name, { kind: 'local', scope });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(root, visit);
}

/** The names `node` declares for the code it contains, when it is a scope. */
function scopeDeclarations(node: ts.Node): Map<string, Binding> {
  const cached = declarationsByScope.get(node);
  if (cached) return cached;
  const names = new Map<string, Binding>();
  if (ts.isSourceFile(node)) {
    hoistedVars(node, node, names);
    node.statements.forEach((statement) =>
      lexicalDeclarations(statement, node, names),
    );
  } else if (ts.isBlock(node) || ts.isModuleBlock(node)) {
    node.statements.forEach((statement) =>
      lexicalDeclarations(statement, node, names),
    );
  } else if (ts.isCaseBlock(node)) {
    for (const clause of node.clauses) {
      clause.statements.forEach((statement) =>
        lexicalDeclarations(statement, node, names),
      );
    }
  } else if (
    ts.isForStatement(node) ||
    ts.isForInStatement(node) ||
    ts.isForOfStatement(node)
  ) {
    if (node.initializer && ts.isVariableDeclarationList(node.initializer)) {
      lexicalDeclarations(node.initializer, node, names);
    }
  } else if (ts.isCatchClause(node)) {
    if (node.variableDeclaration) {
      for (const name of bindingNames(node.variableDeclaration.name)) {
        names.set(name, { kind: 'local', scope: node });
      }
    }
  } else if (ts.isClassExpression(node) && node.name) {
    names.set(node.name.text, { kind: 'local', scope: node });
  } else if (isFunctionLikeScope(node)) {
    const body = (node as ts.FunctionLikeDeclaration).body;
    if (body) hoistedVars(body, node, names);
    for (const parameter of node.parameters) {
      for (const name of bindingNames(parameter.name)) {
        names.set(name, { kind: 'parameter', fn: node });
      }
    }
    if (ts.isFunctionExpression(node) && node.name) {
      if (!names.has(node.name.text)) {
        names.set(node.name.text, { kind: 'local', scope: node });
      }
    }
    if (!ts.isArrowFunction(node) && !names.has('arguments')) {
      names.set('arguments', { kind: 'local', scope: node });
    }
  }
  declarationsByScope.set(node, names);
  return names;
}

/** What `identifier` refers to where it is written. */
function resolveBinding(identifier: ts.Identifier): Binding {
  const name = identifier.text;
  for (let node = identifier.parent; node; node = node.parent) {
    const binding = scopeDeclarations(node).get(name);
    if (binding) return binding;
  }
  return { kind: 'unbound' };
}

function legacyInsertionFunctions(sourceFile: SourceFile): InsertionFunction[] {
  const result = new Set<InsertionFunction>();
  for (const argument of insertionArguments(sourceFile)) {
    const fn = unwrapExpression(argument);
    if (
      (Node.isArrowFunction(fn) || Node.isFunctionExpression(fn)) &&
      isLegacyInsertion(fn)
    ) {
      result.add(fn);
    }
  }
  return [...result];
}

/**
 * An arrow or a plain function is always old-style (an insertion must be a
 * generator function); a generator is old-style when it returns a value.
 */
function isLegacyInsertion(fn: InsertionFunction): boolean {
  if (Node.isArrowFunction(fn)) return true;
  if (!fn.isGenerator()) return true;
  return ownReturns(fn).some((statement) => statement.getExpression());
}

// --- rewriting one insertion -----------------------------------------------------

type Rewrite =
  | { text: string; needs: Set<string>; notices: string[] }
  | { manual: string };

function rewriteInsertion(
  fn: InsertionFunction,
  edits: readonly Edit[],
  state: FileState,
): Rewrite {
  if (fn.isAsync())
    return { manual: 'an async insertion cannot be a generator.' };
  if (Node.isArrowFunction(fn) && usesOuterThisOrArguments(fn)) {
    return {
      manual:
        'this arrow insertion reads `this` / `arguments`, which a function* would rebind.',
    };
  }

  const needs = new Set<string>();
  const notices: string[] = [];
  const body = fn.getBody();
  const indent = lineIndent(fn);
  const statementIndent = `${indent}  `;
  let bodyText: string;

  if (!Node.isBlock(body)) {
    const expression = unwrapExpression(body);
    if (Node.isObjectLiteralExpression(expression)) {
      const planned = planObject(expression, edits, state, statementIndent, []);
      if ('manual' in planned) return planned;
      planned.needs.forEach((need) => needs.add(need));
      bodyText =
        planned.lines.length === 0
          ? '{}'
          : `{\n${statementIndent}${planned.lines.join(`\n${statementIndent}`)}\n${indent}}`;
    } else if (isPipeCall(expression)) {
      const call = textWithEdits(expression, edits);
      bodyText = `{\n${statementIndent}yield* ${reindent(call, indent, statementIndent)};\n${indent}}`;
    } else {
      return {
        manual: `the insertion returns ${describe(expression)}, which cannot be turned into yields.`,
      };
    }
  } else {
    const returns = ownReturns(fn);
    const statements = body.getStatements();
    const last = statements[statements.length - 1];
    const bodyEdits: Array<Edit & { tail?: true }> = edits.filter(
      (edit) => edit.start >= body.getStart() && edit.end <= body.getEnd(),
    );
    const exposed: ExposedBinding[] = [];

    if (returns.length > 1) {
      return { manual: 'the insertion has several `return` statements.' };
    }
    const tail = returns[0];
    if (tail && tail !== last) {
      return { manual: 'the insertion returns before its last statement.' };
    }

    if (Node.isFunctionExpression(fn) && fn.isGenerator()) {
      // Before, the insertion exposed ONLY the object it returned: nothing it
      // yielded. Now everything it yields is exposed, so every delegation the
      // return did not list becomes private, wherever the control flow
      // reaches it: the named primitives it yields, and any other `yield*`
      // that may yield an exposure request (a helper, a conditional, a
      // variable…). `craftPrivate` relays every yield and only strips the
      // exposure requests: the wrap is always safe.
      const yields = namedYields(body, tail);
      const craftPrivate = () => helperReference(state, needs, 'craftPrivate');
      const wraps = otherDelegations(fn, body, tail).flatMap((yielded) =>
        privateWrap(yielded, craftPrivate),
      );
      bodyEdits.push(...wraps);
      const planned =
        tail && tail.getExpression()
          ? planTail(tail, [...edits, ...wraps], state, yields, exposed)
          : undefined;
      if (planned && 'manual' in planned) return planned;
      for (const yielded of yields) {
        const claim = exposed.find((item) => item.yielded === yielded);
        if (claim) {
          bodyEdits.push(
            ...nameEdits(yielded.call, yielded.primitive, claim.key),
          );
          continue;
        }
        bodyEdits.push(
          {
            start: yielded.call.getStart(),
            end: yielded.call.getStart(),
            text: `${craftPrivate()}(`,
          },
          {
            start: yielded.call.getEnd(),
            end: yielded.call.getEnd(),
            text: ')',
          },
        );
      }
      if (tail && planned) {
        planned.needs.forEach((need) => needs.add(need));
        bodyEdits.push({ ...tailEdit(tail, planned.lines), tail: true });
      }
    } else if (tail && tail.getExpression()) {
      const planned = planTail(tail, edits, state, [], exposed);
      if ('manual' in planned) return planned;
      planned.needs.forEach((need) => needs.add(need));
      bodyEdits.push({ ...tailEdit(tail, planned.lines), tail: true });
    }
    // The tail edit renders the inner edits of the return statement itself.
    const tailEdits = bodyEdits.filter((edit) => edit.tail);
    const kept = tail
      ? bodyEdits.filter(
          (edit) =>
            edit.tail ||
            tailEdits.length === 0 ||
            !(edit.start >= tail.getStart() && edit.end <= tail.getEnd()),
        )
      : bodyEdits;
    bodyText = applyEdits(
      body.getText(),
      kept.map(({ tail: _tail, ...edit }) => ({
        ...edit,
        start: edit.start - body.getStart(),
        end: edit.end - body.getStart(),
      })),
    );
  }

  if (fn.getReturnTypeNode()) {
    notices.push(
      `the return type annotation "${truncate(fn.getReturnTypeNode()!.getText())}" was dropped (an insertion is now a generator that yields its API).`,
    );
  }
  const typeParameters = fn.getTypeParameters();
  const typeParams = typeParameters.length
    ? `<${typeParameters.map((parameter) => textWithEdits(parameter, edits)).join(', ')}>`
    : '';
  const name = Node.isFunctionExpression(fn) ? fn.getName() : undefined;
  const text = `function* ${name ? `${name}` : ''}${typeParams}(${parametersText(fn, edits)}) ${bodyText}`;
  return { text, needs, notices };
}

type Planned = { lines: string[]; needs: Set<string> } | { manual: string };

/** The yields replacing `return <tail>;`. */
function planTail(
  tail: ReturnStatement,
  edits: readonly Edit[],
  state: FileState,
  yields: YieldedPrimitive[],
  exposed: ExposedBinding[],
): Planned {
  let expression = unwrapExpression(tail.getExpressionOrThrow());
  if (
    Node.isYieldExpression(expression) &&
    expression.getText().startsWith('yield*') &&
    expression.getExpression()
  ) {
    // `return yield* craftPipe(...)`: what the pipe yields is the API.
    const returned = expression;
    edits = edits.filter((edit) => edit.wrapOf !== returned);
    expression = unwrapExpression(expression.getExpressionOrThrow());
  }
  if (Node.isObjectLiteralExpression(expression)) {
    return planObject(
      expression,
      edits,
      state,
      lineIndent(tail),
      yields,
      exposed,
    );
  }
  if (isPipeCall(expression)) {
    return {
      lines: [`yield* ${textWithEdits(expression, edits)};`],
      needs: new Set(),
    };
  }
  return {
    manual: `the insertion returns ${describe(expression)}, which cannot be turned into yields.`,
  };
}

function tailEdit(tail: ReturnStatement, lines: readonly string[]): Edit {
  if (lines.length > 0) {
    return {
      start: tail.getStart(),
      end: tail.getEnd(),
      text: lines.join(`\n${lineIndent(tail)}`),
    };
  }
  return wholeLineRemoval(tail);
}

type ExposedBinding = { yielded: YieldedPrimitive; key: string };

/** One statement (with its comments) per property of the returned object. */
function planObject(
  object: ObjectLiteralExpression,
  edits: readonly Edit[],
  state: FileState,
  statementIndent: string,
  yields: YieldedPrimitive[],
  exposed: ExposedBinding[] = [],
): Planned {
  const needs = new Set<string>();
  const lines: string[] = [];
  const byBinding = new Map(
    yields
      .filter((y) => y.binding && Node.isIdentifier(y.binding.getNameNode()))
      .map((y) => [y.binding!.getName(), y] as const),
  );
  const properties = object.getProperties();
  const text = object.getSourceFile().getFullText();
  const trailingOf = new Map<ObjectLiteralElementLike, string>();

  for (const [index, property] of properties.entries()) {
    const comments = leadingComments(property, properties[index - 1], text);
    const trailing = trailingComment(property, text);
    if (trailing) trailingOf.set(property, trailing.text);

    const planned = planProperty(
      property,
      edits,
      state,
      statementIndent,
      byBinding,
      exposed,
    );
    if ('manual' in planned) return planned;
    planned.needs.forEach((need) => needs.add(need));
    lines.push(...comments);
    if (planned.line === undefined) {
      if (trailing) lines.push(trailing.text);
      continue;
    }
    lines.push(trailing ? `${planned.line} ${trailing.text}` : planned.line);
  }
  // Comments left before the closing brace.
  const lastProperty = properties[properties.length - 1];
  const closing = object.getEnd() - 1;
  let from = object.getStart() + 1;
  if (lastProperty) {
    const trailing = trailingComment(lastProperty, text);
    from = trailing ? trailing.end : lastProperty.getEnd();
  }
  lines.push(...commentsIn(text, from, closing));
  return { lines, needs };
}

type PlannedProperty =
  | { line: string | undefined; needs: Set<string> }
  | { manual: string };

function planProperty(
  property: ObjectLiteralElementLike,
  edits: readonly Edit[],
  state: FileState,
  statementIndent: string,
  byBinding: ReadonlyMap<string, YieldedPrimitive>,
  exposed: ExposedBinding[],
): PlannedProperty {
  const needs = new Set<string>();
  const fromIndent = lineIndent(property);
  const shift = (value: string) => reindent(value, fromIndent, statementIndent);
  const expose = (key: string, valueText: string): PlannedProperty => ({
    line: `yield* ${helperReference(state, needs, 'craftExpose')}(${quote(key)}, ${shift(valueText)});`,
    needs,
  });
  /** `{ x }` / `k: x` where `x = yield* <named primitive>`: exposed as is. */
  const exposeBinding = (key: string, binding: string): boolean => {
    const yielded = byBinding.get(binding);
    if (!yielded || exposed.some((item) => item.yielded === yielded)) {
      return false;
    }
    if (!canName(yielded.call, yielded.primitive)) return false;
    exposed.push({ yielded, key });
    return true;
  };

  if (Node.isSpreadAssignment(property)) {
    return {
      manual: `the returned object spreads "${truncate(property.getText())}"; yield its members one by one.`,
    };
  }
  if (
    Node.isGetAccessorDeclaration(property) ||
    Node.isSetAccessorDeclaration(property)
  ) {
    return {
      manual: `the accessor "${property.getName()}" cannot be yielded.`,
    };
  }

  if (Node.isShorthandPropertyAssignment(property)) {
    const key = property.getName();
    if (exposeBinding(key, key)) return { line: undefined, needs };
    return expose(key, textWithEdits(property.getNameNode(), edits));
  }

  const key = propertyKey(property);
  if (key === undefined) {
    return {
      manual: `the computed key of "${truncate(property.getText())}" cannot become a yielded name.`,
    };
  }

  if (Node.isMethodDeclaration(property)) {
    if (usesOwnThis(property)) {
      return {
        manual: `the method "${key}" reads \`this\` (the returned object), which no longer exists.`,
      };
    }
    return {
      line: `yield* ${helperReference(state, needs, 'craftMethod')}(${quote(key)}, ${shift(methodAsFunctionText(property, edits))});`,
      needs,
    };
  }

  if (!Node.isPropertyAssignment(property)) {
    return {
      manual: `"${truncate((property as Node).getText())}" cannot be yielded.`,
    };
  }

  const initializer = property.getInitializerOrThrow();
  const value = unwrapExpression(initializer);

  if (Node.isIdentifier(value) && exposeBinding(key, value.getText())) {
    return { line: undefined, needs };
  }

  if (Node.isArrowFunction(value) || Node.isFunctionExpression(value)) {
    return {
      line: `yield* ${helperReference(state, needs, 'craftMethod')}(${quote(key)}, ${shift(textWithEdits(initializer, edits))});`,
      needs,
    };
  }

  // `k: yield* <named primitive>(...)` in a generator insertion.
  let call: Node = value;
  if (Node.isYieldExpression(value) && value.getText().startsWith('yield*')) {
    const operand = value.getExpression();
    if (operand) call = unwrapExpression(operand);
  }
  // `craftUse(<primitive>(...))`
  if (Node.isCallExpression(call) && craftCalleeName(call) === 'craftUse') {
    const [inner] = call.getArguments();
    if (call.getArguments().length === 1 && inner) {
      const unwrapped = unwrapExpression(inner);
      if (Node.isCallExpression(unwrapped)) call = unwrapped;
    }
  }

  if (Node.isCallExpression(call)) {
    const callee = craftCalleeName(call);
    const isComputed = isAngularComputedCall(call, state);
    // `k: yield* <primitive>` becomes `yield* <primitive named k>`: the
    // primitive itself is the exposure, it is not wrapped in craftPrivate.
    const own = Node.isYieldExpression(value)
      ? edits.filter((edit) => edit.wrapOf !== value)
      : edits;

    if (callee === 'on$') {
      return { line: `yield* ${shift(textWithEdits(call, own))};`, needs };
    }

    if (isComputed && call !== value) {
      // `craftUse(computed(...))` — leave the craftUse value as is.
      return expose(key, textWithEdits(initializer, edits));
    }
    if (isComputed) {
      const args = call.getArguments();
      if (args.length === 0)
        return expose(key, textWithEdits(initializer, edits));
      const calleeNode = call.getExpression();
      const openParen = call.getFirstChildByKindOrThrow(
        SyntaxKind.OpenParenToken,
      );
      const callText = textWithEdits(call, [
        ...own,
        {
          start: calleeNode.getStart(),
          end: openParen.getStart(),
          text: helperReference(state, needs, 'craftComputed'),
        },
        {
          start: args[0]!.getStart(),
          end: args[0]!.getStart(),
          text: `${quote(key)}, `,
        },
      ]);
      return { line: `yield* ${shift(callText)};`, needs };
    }

    if (callee === 'source$') {
      const renamed = source$Edits(call, key);
      if (renamed) {
        return {
          line: `yield* ${shift(textWithEdits(call, [...own, ...renamed]))};`,
          needs,
        };
      }
      return expose(key, textWithEdits(initializer, edits));
    }

    if (
      callee &&
      Object.hasOwn(NAMED_PRIMITIVE_NAME_ARG, callee) &&
      canName(call, callee)
    ) {
      return {
        line: `yield* ${shift(textWithEdits(call, [...own, ...nameEdits(call, callee, key)]))};`,
        needs,
      };
    }
  }

  return expose(key, textWithEdits(initializer, edits));
}

/** `source$<T>('n', o)` -> `source$<T, 'k'>('k', o)`. */
function source$Edits(call: CallExpression, key: string): Edit[] | undefined {
  const result: Edit[] = [];
  const [name] = call.getArguments();
  if (name && !isNameLiteral(name)) return undefined;
  if (name) {
    result.push({
      start: name.getStart(),
      end: name.getEnd(),
      text: quote(key),
    });
  } else {
    const open = call.getFirstChildByKindOrThrow(SyntaxKind.OpenParenToken);
    result.push({ start: open.getEnd(), end: open.getEnd(), text: quote(key) });
  }
  const typeArguments = call.getTypeArguments();
  if (typeArguments.length === 1) {
    const end = typeArguments[0]!.getEnd();
    result.push({ start: end, end, text: `, ${quote(key)}` });
  } else if (typeArguments.length === 2) {
    result.push({
      start: typeArguments[1]!.getStart(),
      end: typeArguments[1]!.getEnd(),
      text: quote(key),
    });
  }
  return result;
}

// --- yields already in a generator insertion -----------------------------------

type YieldedPrimitive = {
  call: CallExpression;
  primitive: string;
  binding?: VariableDeclaration;
};

/**
 * Every `yield* <named primitive>` of an insertion body, whatever the control
 * flow that reaches it (blocks, branches, loops, `try`, `switch`, labels,
 * nested expressions): the runtime exposes them all. Nested functions and
 * classes are not part of the body; `skip` (the tail return) is left out.
 *
 * `binding` is set only for `const x = yield* <primitive>` declared at the top
 * level of the body: the only binding that holds the yielded value wherever
 * the tail return reads it (a `let` may be reassigned, a block-scoped one is
 * not the one the return sees).
 */
function namedYields(body: Node, skip?: Node): YieldedPrimitive[] {
  const result: YieldedPrimitive[] = [];
  const visit = (node: Node): void => {
    if (node === skip) return;
    if (
      Node.isFunctionExpression(node) ||
      Node.isArrowFunction(node) ||
      Node.isFunctionDeclaration(node) ||
      Node.isMethodDeclaration(node) ||
      Node.isGetAccessorDeclaration(node) ||
      Node.isSetAccessorDeclaration(node) ||
      Node.isClassDeclaration(node) ||
      Node.isClassExpression(node)
    ) {
      return;
    }
    if (Node.isYieldExpression(node) && node.getAsteriskToken()) {
      const operand = node.getExpression();
      const call = operand && unwrapExpression(operand);
      if (call && Node.isCallExpression(call)) {
        const primitive = craftCalleeName(call);
        if (primitive && Object.hasOwn(NAMED_PRIMITIVE_NAME_ARG, primitive)) {
          result.push({ call, primitive, binding: constBinding(node, body) });
        }
      }
    }
    node.forEachChild(visit);
  };
  body.forEachChild(visit);
  return result;
}

/**
 * The `yield*` delegations of an insertion body that may yield an exposure
 * request and that {@link namedYields} does not handle: a helper
 * (`yield* helper()`), a conditional, a variable, a pipe… — and, inside the
 * tail return, every delegation (the return's own primitives exclude
 * themselves where they become the exposure). Left out: `craftPrivate(...)`,
 * `on$(...)` (a listener is never exposed) and the readers of the insertion's
 * own context (`yield* state()`, `yield* insertions.reset()` where `state` /
 * `insertions` is a parameter of the insertion).
 */
function otherDelegations(
  fn: InsertionFunction,
  body: Node,
  tail: Node | undefined,
): YieldExpression[] {
  const result: YieldExpression[] = [];
  const inTail = (node: Node) =>
    tail !== undefined &&
    node.getStart() >= tail.getStart() &&
    node.getEnd() <= tail.getEnd();
  const visit = (node: Node): void => {
    if (
      Node.isFunctionExpression(node) ||
      Node.isArrowFunction(node) ||
      Node.isFunctionDeclaration(node) ||
      Node.isMethodDeclaration(node) ||
      Node.isGetAccessorDeclaration(node) ||
      Node.isSetAccessorDeclaration(node) ||
      Node.isClassDeclaration(node) ||
      Node.isClassExpression(node)
    ) {
      return;
    }
    if (Node.isYieldExpression(node) && node.getAsteriskToken()) {
      const operand = node.getExpression();
      if (operand && mayExpose(unwrapExpression(operand), fn, inTail(node))) {
        result.push(node);
      }
    }
    node.forEachChild(visit);
  };
  body.forEachChild(visit);
  return result;
}

function mayExpose(
  operand: Node,
  fn: InsertionFunction,
  inTail: boolean,
): boolean {
  if (!Node.isCallExpression(operand)) return true;
  const name = craftCalleeName(operand);
  if (name === 'craftPrivate' || name === 'on$') return false;
  if (name !== undefined && Object.hasOwn(NAMED_PRIMITIVE_NAME_ARG, name)) {
    return inTail;
  }
  return !isContextReader(operand, fn);
}

/** `state()`, `insertions.reset()`… where the root is a parameter of `fn`. */
function isContextReader(call: CallExpression, fn: InsertionFunction): boolean {
  let root = unwrapExpression(call.getExpression());
  while (Node.isPropertyAccessExpression(root)) {
    root = unwrapExpression(root.getExpression());
  }
  if (!Node.isIdentifier(root)) return false;
  const binding = resolveBinding(root.compilerNode);
  return binding.kind === 'parameter' && binding.fn === fn.compilerNode;
}

/**
 * Edits wrapping the operand of `yielded` in `craftPrivate(...)`; a
 * parenthesized operand reuses its parentheses (`yield* craftPrivate(a ? b : c)`).
 */
function privateWrap(
  yielded: YieldExpression,
  craftPrivate: () => string,
): Edit[] {
  const operand = yielded.getExpression();
  if (!operand) return [];
  const start = operand.getStart();
  if (Node.isParenthesizedExpression(operand)) {
    return [
      { start, end: start + 1, text: `${craftPrivate()}(`, wrapOf: yielded },
    ];
  }
  const end = operand.getEnd();
  return [
    { start, end: start, text: `${craftPrivate()}(`, wrapOf: yielded },
    { start: end, end, text: ')', wrapOf: yielded },
  ];
}

/** The top-level `const` declaration whose initializer is `yielded`. */
function constBinding(
  yielded: Node,
  body: Node,
): VariableDeclaration | undefined {
  let node = yielded;
  let parent = node.getParent();
  while (
    parent &&
    (Node.isParenthesizedExpression(parent) ||
      Node.isAsExpression(parent) ||
      Node.isSatisfiesExpression(parent) ||
      Node.isNonNullExpression(parent))
  ) {
    node = parent;
    parent = node.getParent();
  }
  if (!parent || !Node.isVariableDeclaration(parent)) return undefined;
  if (parent.getInitializer() !== node) return undefined;
  const statement = parent.getVariableStatement();
  if (
    !statement ||
    statement.getParent() !== body ||
    statement.getDeclarationKind() !== VariableDeclarationKind.Const
  ) {
    return undefined;
  }
  return parent;
}

function nameArgumentOf(
  call: CallExpression,
  primitive: string,
): Node | undefined {
  const argument = call.getArguments()[NAMED_PRIMITIVE_NAME_ARG[primitive]!];
  if (!argument) return undefined;
  if (isNameLiteral(argument)) return argument;
  // `craftMethod({ name: 'x', providers })`
  if (Node.isObjectLiteralExpression(argument)) {
    const name = argument.getProperty('name');
    if (name && Node.isPropertyAssignment(name)) {
      const initializer = name.getInitializer();
      if (initializer && isNameLiteral(initializer)) return initializer;
    }
  }
  return undefined;
}

function isUnnamed(call: CallExpression, primitive: string): boolean {
  if (!NAMEABLE_WHEN_UNNAMED.has(primitive)) return false;
  const first = call.getArguments()[0];
  return first !== undefined && !isNameLiteral(first);
}

function canName(call: CallExpression, primitive: string): boolean {
  return (
    nameArgumentOf(call, primitive) !== undefined || isUnnamed(call, primitive)
  );
}

/** Edits that set the primitive's name to `name` (inserting it when absent). */
function nameEdits(
  call: CallExpression,
  primitive: string,
  name: string,
): Edit[] {
  const literal = nameArgumentOf(call, primitive);
  if (literal) {
    const current = literal.getText().slice(1, -1);
    return current === name
      ? []
      : [
          {
            start: literal.getStart(),
            end: literal.getEnd(),
            text: quote(name),
          },
        ];
  }
  if (isUnnamed(call, primitive)) {
    const first = call.getArguments()[0]!;
    return [
      {
        start: first.getStart(),
        end: first.getStart(),
        text: `${quote(name)}, `,
      },
    ];
  }
  return [];
}

// --- helpers defined in the project ----------------------------------------------

/**
 * Helpers that still produce an old-style insertion: a named insertion used in
 * an insertion position (`state('x', 0, myInsertion)`), a helper called there
 * (`insertThing(...)`) or any `insert*` function, whose returned function
 * returns an object. They are reported, never rewritten.
 */
function findLegacyHelpers(
  sourceFiles: readonly SourceFile[],
  rootDir: string,
): InsertionMigrationDiagnostic[] {
  const diagnostics: InsertionMigrationDiagnostic[] = [];
  const seen = new Set<string>();
  const flag = (declaration: Node, name: string, how: string) => {
    const file = declaration.getSourceFile();
    const filePath = file.getFilePath();
    if (
      file.isDeclarationFile() ||
      file.isInNodeModules() ||
      filePath.includes('/node_modules/') ||
      !isInside(resolve(filePath), rootDir)
    ) {
      return;
    }
    const line = declaration.getStartLineNumber();
    const id = `${filePath}:${line}`;
    if (seen.has(id)) return;
    seen.add(id);
    diagnostics.push({
      code: 'INSERTION_HELPER_MANUAL',
      filePath,
      line,
      message: `"${name}" ${how} an old-style insertion (a function returning an object); rewrite it as a generator that yields its API.`,
      manual: true,
    });
  };

  for (const sourceFile of sourceFiles) {
    for (const argument of insertionArguments(sourceFile)) {
      const node = unwrapExpression(argument);
      if (Node.isIdentifier(node)) {
        for (const declaration of declarationsOf(node)) {
          if (isLegacyInsertionDeclaration(declaration)) {
            flag(declaration, node.getText(), 'is');
          }
        }
      } else if (Node.isCallExpression(node)) {
        const callee = node.getExpression();
        if (!Node.isIdentifier(callee)) continue;
        const resolved = craftCalleeName(node);
        if (resolved && Object.hasOwn(INSERTION_ARGUMENTS, resolved)) continue;
        for (const declaration of declarationsOf(callee)) {
          if (returnsLegacyInsertion(declaration)) {
            flag(declaration, callee.getText(), 'returns');
          }
        }
      }
    }
    // Any `insert*` helper of the project.
    for (const fn of sourceFile.getFunctions()) {
      const name = fn.getName();
      if (
        name &&
        /^insert[A-Z0-9_$]/.test(name) &&
        returnsLegacyInsertion(fn)
      ) {
        flag(fn, name, 'returns');
      }
    }
    for (const declaration of sourceFile.getVariableDeclarations()) {
      const name = declaration.getName();
      if (
        /^insert[A-Z0-9_$]/.test(name) &&
        returnsLegacyInsertion(declaration)
      ) {
        flag(declaration, name, 'returns');
      }
    }
  }
  return diagnostics.sort(
    (a, b) => a.filePath.localeCompare(b.filePath) || a.line - b.line,
  );
}

function declarationsOf(identifier: Node): Node[] {
  try {
    let symbol = identifier.getSymbol();
    if (!symbol) return [];
    const aliased = symbol.getAliasedSymbol();
    if (aliased) symbol = aliased;
    return symbol.getDeclarations();
  } catch {
    return [];
  }
}

/** The function a declaration defines (a function, or `const f = () => …`). */
function functionOf(declaration: Node): Node | undefined {
  if (Node.isFunctionDeclaration(declaration)) return declaration;
  if (Node.isVariableDeclaration(declaration)) {
    const initializer = declaration.getInitializer();
    const fn = initializer && unwrapExpression(initializer);
    if (fn && (Node.isArrowFunction(fn) || Node.isFunctionExpression(fn))) {
      return fn;
    }
  }
  return undefined;
}

function isLegacyInsertionDeclaration(declaration: Node): boolean {
  const fn = functionOf(declaration);
  return fn !== undefined && hasLegacyShape(fn);
}

function returnsLegacyInsertion(declaration: Node): boolean {
  const fn = functionOf(declaration);
  if (!fn) return false;
  return returnedExpressions(fn).some((expression) => {
    const returned = unwrapExpression(expression);
    return (
      (Node.isArrowFunction(returned) || Node.isFunctionExpression(returned)) &&
      hasLegacyShape(returned)
    );
  });
}

/** A function returning an object literal (or a craftPipe), i.e. an old insertion. */
function hasLegacyShape(fn: Node): boolean {
  return returnedExpressions(fn).some((expression) => {
    const returned = unwrapExpression(expression);
    return Node.isObjectLiteralExpression(returned) || isPipeCall(returned);
  });
}

function returnedExpressions(fn: Node): Node[] {
  if (Node.isArrowFunction(fn)) {
    const body = fn.getBody();
    if (!Node.isBlock(body)) return [body];
  }
  if (
    !Node.isArrowFunction(fn) &&
    !Node.isFunctionExpression(fn) &&
    !Node.isFunctionDeclaration(fn)
  ) {
    return [];
  }
  return ownReturns(fn)
    .map((statement) => statement.getExpression())
    .filter((expression): expression is NonNullable<typeof expression> =>
      Boolean(expression),
    );
}

// --- imports ---------------------------------------------------------------------

function runTextEdits(sourceFile: SourceFile, edits: readonly Edit[]): void {
  if (edits.length === 0) return;
  sourceFile.replaceWithText(applyEdits(sourceFile.getFullText(), edits));
}

/**
 * Adds the symbols the rewrite introduced and the file lacks, as text edits:
 * the import block is not reprinted.
 */
function addMissingImports(
  sourceFile: SourceFile,
  needs: ReadonlySet<string>,
): Edit[] {
  const available = new Set<string>();
  for (const declaration of sourceFile.getImportDeclarations()) {
    for (const specifier of declaration.getNamedImports()) {
      available.add(specifier.getAliasNode()?.getText() ?? specifier.getName());
    }
  }
  for (const fn of sourceFile.getFunctions()) {
    const name = fn.getName();
    if (name) available.add(name);
  }
  for (const declaration of sourceFile.getVariableDeclarations()) {
    available.add(declaration.getName());
  }
  const missing = [...needs].filter((name) => !available.has(name)).sort();
  if (missing.length === 0) return [];

  const groups = new Map<
    string,
    { declaration?: ImportDeclaration; module: string; names: string[] }
  >();
  for (const name of missing) {
    const target = importTarget(sourceFile, name);
    const key = target.declaration
      ? `declaration:${target.declaration.getStart()}`
      : `module:${target.module}`;
    const group = groups.get(key) ?? { ...target, names: [] };
    group.names.push(name);
    groups.set(key, group);
  }

  const text = sourceFile.getFullText();
  const edits: Edit[] = [];
  const newLines: string[] = [];
  for (const { declaration, module, names } of groups.values()) {
    if (!declaration) {
      newLines.push(`import { ${names.join(', ')} } from '${module}';`);
      continue;
    }
    const specifiers = declaration.getNamedImports();
    const last = specifiers[specifiers.length - 1]!;
    const afterLast = text.slice(last.getEnd());
    const trailingComma = /^\s*,/.test(afterLast);
    if (declaration.getText().includes('\n')) {
      // One specifier per line, trailing comma kept as found.
      const indent = lineIndent(last);
      const position = trailingComma
        ? last.getEnd() + afterLast.indexOf(',') + 1
        : last.getEnd();
      const added = names.map((name) => `\n${indent}${name}`).join(',');
      edits.push({
        start: position,
        end: position,
        text: trailingComma ? `${added},` : `,${added}`,
      });
    } else {
      edits.push({
        start: last.getEnd(),
        end: last.getEnd(),
        text: names.map((name) => `, ${name}`).join(''),
      });
    }
  }
  if (newLines.length > 0) {
    const declarations = sourceFile.getImportDeclarations();
    const anchor = declarations[declarations.length - 1];
    edits.push(
      anchor
        ? {
            start: anchor.getEnd(),
            end: anchor.getEnd(),
            text: newLines.map((line) => `\n${line}`).join(''),
          }
        : {
            start: 0,
            end: 0,
            text: `${newLines.join('\n')}\n${text.startsWith('\n') ? '' : '\n'}`,
          },
    );
  }
  return edits;
}

function importTarget(
  sourceFile: SourceFile,
  symbol: string,
): { declaration?: ImportDeclaration; module: string } {
  const valueImports = sourceFile
    .getImportDeclarations()
    .filter(
      (declaration) =>
        !declaration.isTypeOnly() &&
        !declaration.getNamespaceImport() &&
        declaration.getNamedImports().length > 0,
    );
  const fromCore = valueImports.find((declaration) =>
    /^@craft-ts\/core$/.test(declaration.getModuleSpecifierValue()),
  );
  if (fromCore) return { declaration: fromCore, module: '@craft-ts/core' };

  const coreSrc = coreSrcOf(sourceFile);
  if (coreSrc && CORE_SYMBOL_FILE[symbol]) {
    let module = relative(
      dirname(sourceFile.getFilePath()),
      join(coreSrc, CORE_SYMBOL_FILE[symbol]!),
    );
    if (!module.startsWith('.')) module = `./${module}`;
    const existing = valueImports.find((declaration) => {
      const specifier = declaration.getModuleSpecifierValue();
      return specifier === module || specifier === `${module}.js`;
    });
    return { declaration: existing, module };
  }

  // The helpers the rewrite adds (craftMethod, craftExpose, craftPrivate…)
  // are only guaranteed by `@craft-ts/core`: not by `@craft-ts/effect` nor by
  // a local barrel that happens to re-export `state`.
  return { module: '@craft-ts/core' };
}

function coreSrcOf(sourceFile: SourceFile): string | undefined {
  const match = /^(.*\/libs\/core\/src)\/lib\//.exec(sourceFile.getFilePath());
  return match?.[1];
}

function isCoreSourceFile(sourceFile: SourceFile): boolean {
  return coreSrcOf(sourceFile) !== undefined;
}

const HELPERS: readonly Helper[] = [
  'craftComputed',
  'craftExpose',
  'craftMethod',
  'craftPrivate',
];

/**
 * How the file already refers to each helper the rewrite writes: the local
 * name of its import from a craft-ts module (`hide` after
 * `import { craftPrivate as hide }`), else the member of a `@craft-ts/core`
 * namespace import (`craft.craftPrivate`). A helper missing here is written
 * under its own name and imported.
 */
function helperReferences(
  sourceFile: SourceFile,
): Partial<Record<Helper, string>> {
  const result: Partial<Record<Helper, string>> = {};
  const imports = sourceFile
    .getImportDeclarations()
    .filter((declaration) => !declaration.isTypeOnly());
  for (const helper of HELPERS) {
    for (const declaration of imports) {
      if (!isCraftModule(declaration.getModuleSpecifierValue())) continue;
      const specifier = declaration
        .getNamedImports()
        .find((named) => !named.isTypeOnly() && named.getName() === helper);
      if (specifier) {
        result[helper] =
          specifier.getAliasNode()?.getText() ?? specifier.getName();
        break;
      }
    }
    if (result[helper]) continue;
    const namespace = imports
      .find(
        (declaration) =>
          declaration.getModuleSpecifierValue() === '@craft-ts/core' &&
          declaration.getNamespaceImport(),
      )
      ?.getNamespaceImport()
      ?.getText();
    if (namespace) result[helper] = `${namespace}.${helper}`;
  }
  return result;
}

/** The text calling `helper`; adds it to `needs` when it must be imported. */
function helperReference(
  state: FileState,
  needs: Set<string>,
  helper: Helper,
): string {
  const existing = state.helpers[helper];
  if (existing) return existing;
  needs.add(helper);
  return helper;
}

/** `computed(...)` bound to Angular's `computed` at the call site. */
function isAngularComputedCall(
  call: CallExpression,
  state: FileState,
): boolean {
  const callee = call.getExpression();
  if (!Node.isIdentifier(callee) || callee.getText() !== state.computedLocal) {
    return false;
  }
  const binding = resolveBinding(callee.compilerNode);
  return (
    binding.kind === 'unbound' ||
    (binding.kind === 'import' &&
      binding.module === '@angular/core' &&
      binding.imported === 'computed')
  );
}

/** The local name of Angular's `computed`, when the file imports it. */
function angularComputedLocal(sourceFile: SourceFile): string | undefined {
  const imports = sourceFile.getImportDeclarations();
  for (const declaration of imports) {
    if (declaration.getModuleSpecifierValue() !== '@angular/core') continue;
    for (const specifier of declaration.getNamedImports()) {
      if (specifier.getName() === 'computed') {
        return specifier.getAliasNode()?.getText() ?? 'computed';
      }
    }
  }
  // A docs snippet without imports: `computed` is Angular's.
  const declared =
    imports.some((declaration) =>
      declaration
        .getNamedImports()
        .some(
          (specifier) =>
            (specifier.getAliasNode()?.getText() ?? specifier.getName()) ===
            'computed',
        ),
    ) ||
    sourceFile.getFunction('computed') !== undefined ||
    sourceFile.getVariableDeclaration('computed') !== undefined;
  return declared ? undefined : 'computed';
}

/** Text edits removing the import of `local` when nothing reads it any more. */
function unusedImportRemoval(
  sourceFile: SourceFile,
  local: string,
  module?: string,
): Edit[] {
  const used = sourceFile
    .getDescendantsOfKind(SyntaxKind.Identifier)
    .some(
      (identifier) =>
        identifier.getText() === local &&
        !Node.isImportSpecifier(identifier.getParent()) &&
        !isMemberName(identifier),
    );
  if (used) return [];
  const text = sourceFile.getFullText();
  const edits: Edit[] = [];
  for (const declaration of sourceFile.getImportDeclarations()) {
    if (module && declaration.getModuleSpecifierValue() !== module) continue;
    const specifiers = declaration.getNamedImports();
    for (const [index, specifier] of specifiers.entries()) {
      const name = specifier.getAliasNode()?.getText() ?? specifier.getName();
      if (name !== local) continue;
      if (
        specifiers.length === 1 &&
        !declaration.getDefaultImport() &&
        !declaration.getNamespaceImport()
      ) {
        edits.push(lineRemoval(declaration, text));
      } else if (aloneOnItsLine(specifier, text)) {
        edits.push(lineRemoval(specifier, text));
      } else if (index < specifiers.length - 1) {
        edits.push({
          start: specifier.getStart(),
          end: specifiers[index + 1]!.getStart(),
          text: '',
        });
      } else {
        edits.push({
          start: specifiers[index - 1]!.getEnd(),
          end: specifier.getEnd(),
          text: '',
        });
      }
    }
  }
  return edits;
}

function aloneOnItsLine(node: Node, text: string): boolean {
  const lineStart = text.lastIndexOf('\n', node.getStart() - 1) + 1;
  const lineEnd = text.indexOf('\n', node.getEnd());
  return (
    text.slice(lineStart, node.getStart()).trim() === '' &&
    /^\s*,?\s*$/.test(
      text.slice(node.getEnd(), lineEnd === -1 ? undefined : lineEnd),
    )
  );
}

/** Removes the lines `node` spans, line break included. */
function lineRemoval(node: Node, text: string): Edit {
  const lineStart = text.lastIndexOf('\n', node.getStart() - 1) + 1;
  const lineEnd = text.indexOf('\n', node.getEnd());
  return {
    start: lineStart,
    end: lineEnd === -1 ? text.length : lineEnd + 1,
    text: '',
  };
}

// --- text helpers ------------------------------------------------------------------

/**
 * Applies non-overlapping edits. Insertions at the same offset keep the order
 * they were collected in.
 */
function applyEdits(text: string, edits: readonly Edit[]): string {
  const ordered = edits
    .map((edit, sequence) => ({ ...edit, sequence }))
    .sort(
      (a, b) => b.start - a.start || b.end - a.end || b.sequence - a.sequence,
    );
  let result = text;
  for (const edit of ordered) {
    result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
  }
  return result;
}

/** The text of `node` with the edits that fall inside it applied. */
function textWithEdits(node: Node, edits: readonly Edit[]): string {
  return rangeWithEdits(
    node.getSourceFile(),
    node.getStart(),
    node.getEnd(),
    edits,
  );
}

function rangeWithEdits(
  sourceFile: SourceFile,
  start: number,
  end: number,
  edits: readonly Edit[],
): string {
  const inner = edits
    .filter((edit) => edit.start >= start && edit.end <= end)
    .map((edit) => ({
      ...edit,
      start: edit.start - start,
      end: edit.end - start,
    }));
  return applyEdits(sourceFile.getFullText().slice(start, end), inner);
}

/** The parameter list, as written between its parentheses. */
function parametersText(fn: InsertionFunction, edits: readonly Edit[]): string {
  const open = fn.getFirstChildByKind(SyntaxKind.OpenParenToken);
  const close = fn.getFirstChildByKind(SyntaxKind.CloseParenToken);
  if (open && close) {
    return rangeWithEdits(
      fn.getSourceFile(),
      open.getEnd(),
      close.getStart(),
      edits,
    );
  }
  return fn
    .getParameters()
    .map((parameter) => textWithEdits(parameter, edits))
    .join(', ');
}

/** The whitespace that starts the line `node` begins on. */
function lineIndent(node: Node): string {
  const text = node.getSourceFile().getFullText();
  const lineStart = text.lastIndexOf('\n', node.getStart() - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart))![0];
}

/**
 * Moves the continuation lines of `text` (an expression) from `fromIndent` to
 * `indent`. A line that starts inside a string or template literal is part of
 * the literal's value and is never touched.
 */
function reindent(text: string, fromIndent: string, indent: string): string {
  const delta = indent.length - fromIndent.length;
  if (delta === 0 || !text.includes('\n')) return text;
  const literals = literalRanges(text);
  // Unparsable: moving any line could change a literal's value.
  if (!literals) return text;
  const [first, ...rest] = text.split('\n');
  let offset = first!.length + 1;
  const moved = rest.map((line) => {
    const lineStart = offset;
    offset += line.length + 1;
    if (line.trim() === '') return line;
    if (literals.some(([start, end]) => start < lineStart && lineStart < end)) {
      return line;
    }
    if (delta > 0) return `${' '.repeat(delta)}${line}`;
    const strip = new RegExp(`^ {0,${-delta}}`);
    return line.replace(strip, '');
  });
  return [first, ...moved].join('\n');
}

/**
 * The `[start, end)` offsets of the string and template literal tokens of the
 * expression `text` (a template's head, middles and tail separately: the
 * `${…}` code between them may move), or `undefined` when it does not parse.
 */
function literalRanges(text: string): Array<[number, number]> | undefined {
  if (!/[`'"]/.test(text)) return [];
  // A generator body, so that `yield` parses as in the insertion.
  const prefix = 'function* __reindent() {\n(';
  const file = ts.createSourceFile(
    '/reindent.ts',
    `${prefix}${text}\n);\n}\n`,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.TS,
  );
  const parseDiagnostics = (
    file as unknown as { parseDiagnostics?: unknown[] }
  ).parseDiagnostics;
  if ((parseDiagnostics?.length ?? 0) > 0) return undefined;
  const ranges: Array<[number, number]> = [];
  const visit = (node: ts.Node): void => {
    switch (node.kind) {
      case ts.SyntaxKind.StringLiteral:
      case ts.SyntaxKind.NoSubstitutionTemplateLiteral:
      case ts.SyntaxKind.TemplateHead:
      case ts.SyntaxKind.TemplateMiddle:
      case ts.SyntaxKind.TemplateTail:
        ranges.push([
          node.getStart(file) - prefix.length,
          node.getEnd() - prefix.length,
        ]);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return ranges;
}

function wholeLineRemoval(node: Node): Edit {
  const text = node.getSourceFile().getFullText();
  const lineStart = text.lastIndexOf('\n', node.getStart() - 1) + 1;
  const onlyOnLine = text.slice(lineStart, node.getStart()).trim() === '';
  const lineEnd = text.indexOf('\n', node.getEnd());
  const restOfLine = text.slice(
    node.getEnd(),
    lineEnd === -1 ? text.length : lineEnd,
  );
  if (onlyOnLine && restOfLine.trim() === '' && lineEnd !== -1) {
    // Also drop the line break before it, so no blank line is left.
    const previousBreak = text.lastIndexOf('\n', lineStart - 2);
    return lineStart > 0 && previousBreak !== -1
      ? { start: lineStart - 1, end: lineEnd, text: '' }
      : { start: lineStart, end: lineEnd + 1, text: '' };
  }
  return { start: node.getStart(), end: node.getEnd(), text: '' };
}

/** Comments before `property` that are not the previous one's trailing comment. */
function leadingComments(
  property: Node,
  previous: Node | undefined,
  text: string,
): string[] {
  let from = property.getPos();
  if (previous) {
    const trailing = trailingComment(previous, text);
    if (trailing) from = Math.max(from, trailing.end);
  }
  return commentsIn(text, from, property.getStart());
}

/** A `// comment` / `/* comment *\/` on the same line, after the optional comma. */
function trailingComment(
  property: Node,
  text: string,
): { text: string; end: number } | undefined {
  const match = /^[ \t]*,?[ \t]*(\/\/[^\n]*|\/\*.*?\*\/)/.exec(
    text.slice(property.getEnd()),
  );
  if (!match) return undefined;
  const start = property.getEnd() + match[0].length - match[1]!.length;
  return { text: match[1]!.trimEnd(), end: start + match[1]!.length };
}

function commentsIn(text: string, from: number, to: number): string[] {
  const slice = text.slice(from, to);
  const comments: string[] = [];
  const pattern = /\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
  for (const match of slice.matchAll(pattern)) {
    comments.push(match[0].trimEnd());
  }
  return comments;
}

function propertyKey(property: Node): string | undefined {
  if (
    !Node.isPropertyAssignment(property) &&
    !Node.isMethodDeclaration(property)
  ) {
    return undefined;
  }
  const name = property.getNameNode();
  if (Node.isIdentifier(name)) {
    return name.getText();
  }
  if (
    Node.isStringLiteral(name) ||
    Node.isNoSubstitutionTemplateLiteral(name)
  ) {
    return name.getLiteralValue();
  }
  if (Node.isNumericLiteral(name)) return name.getText();
  return undefined;
}

/** An object-literal method as a function expression with the same signature. */
function methodAsFunctionText(method: Node, edits: readonly Edit[]): string {
  if (!Node.isMethodDeclaration(method)) return textWithEdits(method, edits);
  const typeParameters = method
    .getTypeParameters()
    .map((typeParameter) => textWithEdits(typeParameter, edits));
  const typeParams = typeParameters.length
    ? `<${typeParameters.join(', ')}>`
    : '';
  const parameters = method
    .getParameters()
    .map((parameter) => textWithEdits(parameter, edits))
    .join(', ');
  const returnType = method.getReturnTypeNode();
  const annotation = returnType ? `: ${textWithEdits(returnType, edits)}` : '';
  const keyword = `${method.isAsync() ? 'async ' : ''}function${method.isGenerator() ? '*' : ''}`;
  return `${keyword} ${typeParams}(${parameters})${annotation} ${textWithEdits(method.getBodyOrThrow(), edits)}`;
}

/** `this` read by the method itself (not by a nested non-arrow function). */
function usesOwnThis(fn: Node): boolean {
  return fn.getDescendantsOfKind(SyntaxKind.ThisKeyword).some((node) => {
    return thisOwner(node) === fn;
  });
}

/** `this` / `arguments` of an arrow insertion come from outside it. */
function usesOuterThisOrArguments(fn: ArrowFunction): boolean {
  return fn.getDescendants().some((node) => {
    const isThis = node.getKind() === SyntaxKind.ThisKeyword;
    const isArguments =
      Node.isIdentifier(node) &&
      node.getText() === 'arguments' &&
      !isMemberName(node);
    if (!isThis && !isArguments) return false;
    const owner = thisOwner(node);
    return owner === undefined || !owner.getAncestors().includes(fn);
  });
}

function thisOwner(node: Node): Node | undefined {
  return node.getFirstAncestor(
    (ancestor) =>
      Node.isFunctionExpression(ancestor) ||
      Node.isFunctionDeclaration(ancestor) ||
      Node.isMethodDeclaration(ancestor) ||
      Node.isGetAccessorDeclaration(ancestor) ||
      Node.isSetAccessorDeclaration(ancestor) ||
      Node.isConstructorDeclaration(ancestor) ||
      Node.isClassDeclaration(ancestor) ||
      Node.isClassExpression(ancestor),
  );
}

/** A property key or member name — not a reference to a binding. */
function isMemberName(identifier: Node): boolean {
  const parent = identifier.getParent();
  return (
    (Node.isPropertyAssignment(parent) &&
      parent.getNameNode() === identifier) ||
    (Node.isPropertyAccessExpression(parent) &&
      parent.getNameNode() === identifier) ||
    (Node.isMethodDeclaration(parent) && parent.getNameNode() === identifier) ||
    (Node.isPropertySignature(parent) && parent.getNameNode() === identifier)
  );
}

/** Return statements of `fn` itself — not those of nested functions. */
function ownReturns(fn: Node): ReturnStatement[] {
  return fn
    .getDescendantsOfKind(SyntaxKind.ReturnStatement)
    .filter((statement) => enclosingFunction(statement) === fn);
}

function enclosingFunction(node: Node): Node | undefined {
  return node.getFirstAncestor(
    (ancestor) =>
      Node.isFunctionExpression(ancestor) ||
      Node.isArrowFunction(ancestor) ||
      Node.isFunctionDeclaration(ancestor) ||
      Node.isMethodDeclaration(ancestor) ||
      Node.isGetAccessorDeclaration(ancestor) ||
      Node.isSetAccessorDeclaration(ancestor) ||
      Node.isConstructorDeclaration(ancestor),
  );
}

function isPipeCall(node: Node): node is CallExpression {
  return Node.isCallExpression(node) && craftCalleeName(node) === 'craftPipe';
}

function unwrapExpression(node: Node): Node {
  let current = node;
  while (
    Node.isParenthesizedExpression(current) ||
    Node.isAsExpression(current) ||
    Node.isSatisfiesExpression(current) ||
    Node.isNonNullExpression(current)
  ) {
    current = current.getExpression();
  }
  return current;
}

function isNameLiteral(node: Node | undefined): boolean {
  return (
    node !== undefined &&
    (Node.isStringLiteral(node) || Node.isNoSubstitutionTemplateLiteral(node))
  );
}

function quote(name: string): string {
  return `'${name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

function describe(node: Node): string {
  if (Node.isCallExpression(node))
    return `a call (${truncate(node.getText())})`;
  return `"${truncate(node.getText())}"`;
}

function truncate(text: string): string {
  const flat = text.replace(/\s+/g, ' ');
  return flat.length > 60 ? `${flat.slice(0, 57)}...` : flat;
}

function report(
  state: FileState,
  node: Node,
  message: string,
  manual: boolean,
  code: InsertionMigrationDiagnosticCode,
): void {
  state.diagnostics.push({
    code,
    filePath: state.filePath,
    line: node.getStartLineNumber() + state.lineOffset,
    message,
    manual,
  });
}

// --- plumbing ----------------------------------------------------------------------

function isInside(filePath: string, rootDir: string): boolean {
  const path = relative(rootDir, filePath);
  return path === '' || (!path.startsWith('..') && !isAbsolute(path));
}

function defaultTsConfig(rootDir: string): string {
  for (const name of ['tsconfig.app.json', 'tsconfig.json']) {
    const candidate = join(rootDir, name);
    if (existsSync(candidate)) return candidate;
  }
  return join(rootDir, 'tsconfig.json');
}

async function runEslint(files: readonly string[], rootDir: string) {
  try {
    await execFileAsync('npx', ['eslint', '--fix', ...files], { cwd: rootDir });
  } catch {
    // Lint findings are not migration failures.
  }
}

function logSummary(
  result: MigrateInsertionsResult,
  log: (message: string) => void,
  wrote: boolean,
): void {
  const manual = result.diagnostics.filter((item) => item.manual).length;
  log(
    `${wrote ? 'Migrated' : 'Would migrate'} ${result.changedFiles.length} file(s); ${result.legacyInsertions} old-style insertion(s) found, ${manual} manual diagnostic(s), ${result.diagnostics.length - manual} review notice(s).`,
  );
  for (const diagnostic of result.diagnostics) {
    log(
      `[${diagnostic.code}${diagnostic.manual ? '' : ' · review'}] ${diagnostic.filePath}:${diagnostic.line}: ${diagnostic.message}`,
    );
  }
}
