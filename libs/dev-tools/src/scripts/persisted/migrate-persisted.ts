import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import {
  Node,
  Project,
  QuoteKind,
  SyntaxKind,
  type CallExpression,
  type Identifier,
  type ImportSpecifier,
  type SourceFile,
} from 'ts-morph';

// ---------------------------------------------------------------------------
// `insertQueryCache` on a `state`, a `mutation` or an `asyncProcess` becomes
// `insertPersisted`. A `query` keeps `insertQueryCache`.
//
// The rewrite edits the callee and the import specifier, nothing else. What
// cannot be decided (an insertion shared by a query and a state, one exported
// to other files, a memory-only cache) is left as is and reported.
// ---------------------------------------------------------------------------

const CORE = '@craft-ts/core';
const OLD = 'insertQueryCache';
const NEW = 'insertPersisted';
const PRIMITIVES = ['query', 'state', 'mutation', 'asyncProcess'] as const;
type Primitive = (typeof PRIMITIVES)[number];

export type PersistedMigrationDiagnosticCode =
  /** A call, or a reference, the codemod could not decide. */
  | 'PERSISTED_MANUAL'
  /** `insertPersisted` needs an identity: an in-memory cache has no equivalent. */
  | 'PERSISTED_MEMORY_ONLY'
  /** An option `insertPersisted` refuses on this primitive. */
  | 'PERSISTED_OPTION';

export type PersistedMigrationDiagnostic = {
  code: PersistedMigrationDiagnosticCode;
  filePath: string;
  line: number;
  message: string;
};

export type MigratePersistedFileResult = {
  changed: boolean;
  /** Calls rewritten to `insertPersisted`. */
  migrated: number;
  diagnostics: PersistedMigrationDiagnostic[];
};

export type MigratePersistedOptions = {
  rootDir?: string;
  tsConfigFilePath?: string;
  files?: readonly string[];
  write?: boolean;
  check?: boolean;
  json?: boolean;
  jsonFilePath?: string;
  failOnManual?: boolean;
  log?: (message: string) => void;
};

export type MigratePersistedResult = {
  changedFiles: string[];
  diagnostics: PersistedMigrationDiagnostic[];
  /** Calls rewritten (or to rewrite, without `--write`). */
  migratedCalls: number;
  exitCode: number;
};

type Edit = { start: number; end: number; text: string };

type Usage =
  | { kind: 'query' }
  | { kind: 'persisted'; primitive: Primitive; call: CallExpression }
  | { kind: 'unknown' };

/** Local names of the named imports of `names` from `@craft-ts/core`. */
function coreImports(sourceFile: SourceFile) {
  const specifiers: ImportSpecifier[] = [];
  const namespaces: string[] = [];
  for (const declaration of sourceFile.getImportDeclarations()) {
    if (declaration.getModuleSpecifierValue() !== CORE) continue;
    specifiers.push(...declaration.getNamedImports());
    const namespace = declaration.getNamespaceImport();
    if (namespace) namespaces.push(namespace.getText());
  }
  return { specifiers, namespaces };
}

const localName = (specifier: ImportSpecifier) =>
  specifier.getAliasNode()?.getText() ?? specifier.getName();

function primitiveOf(
  call: CallExpression,
  imports: ReturnType<typeof coreImports>,
): Primitive | undefined {
  const callee = call.getExpression();
  if (Node.isIdentifier(callee)) {
    const name = imports.specifiers
      .find((specifier) => localName(specifier) === callee.getText())
      ?.getName();
    return PRIMITIVES.find((primitive) => primitive === name);
  }
  if (
    Node.isPropertyAccessExpression(callee) &&
    imports.namespaces.includes(callee.getExpression().getText())
  ) {
    return PRIMITIVES.find((primitive) => primitive === callee.getName());
  }
  return undefined;
}

/** The other uses, in this file, of the variable or function declared as `name`. */
function referencesTo(name: Identifier): Identifier[] {
  const symbol = name.getSymbol();
  if (!symbol) return [];
  return name
    .getSourceFile()
    .getDescendantsOfKind(SyntaxKind.Identifier)
    .filter((node) => {
      if (node === name || node.getText() !== name.getText()) return false;
      const parent = node.getParent();
      const value = Node.isShorthandPropertyAssignment(parent)
        ? parent.getValueSymbol()
        : node.getSymbol();
      return value === symbol;
    });
}

/**
 * Which primitives the insertion built at `node` is attached to: the closest
 * primitive call around it, or else, through the variable or function that
 * holds it, around each of its uses in the file.
 */
function usagesOf(
  node: Node,
  imports: ReturnType<typeof coreImports>,
  seen = new Set<Node>(),
): Usage[] {
  for (
    let current: Node | undefined = node.getParent();
    current;
    current = current.getParent()
  ) {
    if (!Node.isCallExpression(current)) continue;
    const primitive = primitiveOf(current, imports);
    if (!primitive) continue;
    return primitive === 'query'
      ? [{ kind: 'query' }]
      : [{ kind: 'persisted', primitive, call: current }];
  }
  const holder = node.getFirstAncestor(
    (ancestor) =>
      (Node.isVariableDeclaration(ancestor) &&
        Node.isIdentifier(ancestor.getNameNode())) ||
      (Node.isFunctionDeclaration(ancestor) && !!ancestor.getNameNode()),
  );
  if (
    !holder ||
    seen.has(holder) ||
    !(Node.isVariableDeclaration(holder) || Node.isFunctionDeclaration(holder))
  ) {
    return [{ kind: 'unknown' }];
  }
  seen.add(holder);
  const exported = Node.isVariableDeclaration(holder)
    ? (holder.getVariableStatement()?.isExported() ?? false)
    : holder.isExported();
  const name = holder.getNameNode() as Identifier;
  const usages = referencesTo(name).flatMap((reference) =>
    usagesOf(reference, imports, seen),
  );
  if (exported || usages.length === 0) usages.push({ kind: 'unknown' });
  return usages;
}

/** The static value of an argument: a literal or call, following constants. */
function staticValue(node: Node, depth = 0): Node | undefined {
  if (depth > 5) return undefined;
  if (
    Node.isAsExpression(node) ||
    Node.isSatisfiesExpression(node) ||
    Node.isParenthesizedExpression(node)
  ) {
    return staticValue(node.getExpression(), depth + 1);
  }
  if (!Node.isIdentifier(node)) return node;
  let symbol = node.getSymbol();
  symbol = symbol?.getAliasedSymbol() ?? symbol;
  const declaration = symbol?.getDeclarations()[0];
  const initializer =
    declaration && Node.isVariableDeclaration(declaration)
      ? declaration.getInitializer()
      : undefined;
  return initializer && staticValue(initializer, depth + 1);
}

/** `craftUnique(…)`, or a helper of the project that returns one. */
function isIdentityCall(call: CallExpression): boolean {
  const callee = call.getExpression();
  if (callee.getText() === 'craftUnique') return true;
  const helper = staticValue(callee);
  const declaration = Node.isIdentifier(callee)
    ? callee.getSymbol()?.getDeclarations()[0]
    : undefined;
  const body =
    helper && Node.isArrowFunction(helper)
      ? helper.getBody()
      : declaration && Node.isFunctionDeclaration(declaration)
        ? declaration
            .getBody()
            ?.asKind(SyntaxKind.Block)
            ?.getStatements()
            .find(Node.isReturnStatement)
            ?.getExpression()
        : undefined;
  return (
    !!body &&
    Node.isCallExpression(body) &&
    body.getExpression().getText() === 'craftUnique'
  );
}

/** Whether the call persists (an identity is its first argument). */
function formOf(call: CallExpression): 'identity' | 'memory' | 'unknown' {
  const [first, second] = call.getArguments();
  if (!first) return 'memory';
  if (second) return 'identity';
  const value = staticValue(first);
  if (value && Node.isCallExpression(value)) {
    return isIdentityCall(value) ? 'identity' : 'unknown';
  }
  if (value && Node.isObjectLiteralExpression(value)) {
    const names = value
      .getProperties()
      .map((property) =>
        Node.isPropertyAssignment(property) ||
        Node.isShorthandPropertyAssignment(property)
          ? property.getName()
          : undefined,
      );
    return names.includes('storeName') || names.includes('key')
      ? 'identity'
      : 'memory';
  }
  return 'unknown';
}

/** The options `insertPersisted` refuses on the primitive of `usage`. */
function refusedOptions(
  call: CallExpression,
  usage: Extract<Usage, { kind: 'persisted' }>,
): string[] {
  const options = call.getArguments()[1];
  const value = options && staticValue(options);
  if (!value || !Node.isObjectLiteralExpression(value)) return [];
  const config = usage.call.getArguments()[1];
  const reloads =
    usage.primitive === 'asyncProcess' &&
    !!config &&
    Node.isObjectLiteralExpression(config) &&
    !!config.getProperty('params');
  return [
    'gcTime',
    ...(reloads
      ? []
      : ['staleTime', 'waitForParamsSrcToBeEqualToPreviousValue']),
  ].filter((name) => !!value.getProperty(name));
}

function migrateSourceFile(
  sourceFile: SourceFile,
  filePath: string,
): MigratePersistedFileResult & { edits: Edit[] } {
  const imports = coreImports(sourceFile);
  const diagnostics: PersistedMigrationDiagnostic[] = [];
  const edits: Edit[] = [];
  let migrated = 0;
  const report = (
    node: Node,
    code: PersistedMigrationDiagnosticCode,
    message: string,
  ) =>
    diagnostics.push({
      code,
      filePath,
      line: node.getStartLineNumber(),
      message,
    });
  const done = () => ({
    changed: edits.length > 0,
    migrated,
    diagnostics,
    edits,
  });

  for (const declaration of sourceFile.getExportDeclarations()) {
    if (declaration.getModuleSpecifierValue() !== CORE) continue;
    for (const specifier of declaration.getNamedExports()) {
      if (specifier.getName() !== OLD) continue;
      report(
        specifier,
        'PERSISTED_MANUAL',
        `${OLD} is re-exported: also re-export ${NEW}, and migrate the importers that attach it to a state, a mutation or an asyncProcess.`,
      );
    }
  }
  for (const declaration of sourceFile.getImportDeclarations()) {
    if (declaration.getModuleSpecifierValue() === CORE) continue;
    for (const specifier of declaration.getNamedImports()) {
      if (specifier.getName() !== OLD) continue;
      report(
        specifier,
        'PERSISTED_MANUAL',
        `${OLD} is imported from '${declaration.getModuleSpecifierValue()}', not from '${CORE}': migrate its uses by hand.`,
      );
    }
  }

  const bindings = imports.specifiers.filter(
    (specifier) => specifier.getName() === OLD,
  );
  const existing = imports.specifiers.find(
    (specifier) => specifier.getName() === NEW,
  );
  if (bindings.length === 0 && imports.namespaces.length === 0) return done();

  /** Decides one call; returns whether it must become `insertPersisted`. */
  const decide = (call: CallExpression): boolean => {
    const usages = usagesOf(call, imports);
    if (usages.every((usage) => usage.kind === 'query')) return false;
    const persisted = usages.filter((usage) => usage.kind === 'persisted');
    if (persisted.length !== usages.length) {
      report(
        call,
        'PERSISTED_MANUAL',
        persisted.length > 0 || usages.some((usage) => usage.kind === 'query')
          ? `This insertion is used by a query and by something else (or is exported): keep ${OLD} for the query and use ${NEW} for a state, a mutation or an asyncProcess.`
          : `Cannot tell which primitive receives this ${OLD}: on a state, a mutation or an asyncProcess, use ${NEW}.`,
      );
      return false;
    }
    const form = formOf(call);
    if (form !== 'identity') {
      report(
        call,
        form === 'memory' ? 'PERSISTED_MEMORY_ONLY' : 'PERSISTED_MANUAL',
        form === 'memory'
          ? `${OLD} without an identity is refused here, and ${NEW} needs one. On a state or a mutation it persisted nothing: remove it, or give it craftUnique({ storeName, key }). On an asyncProcess that reads isFresh, decide how to replace it.`
          : `Cannot tell whether this argument is an identity: if it is, use ${NEW}.`,
      );
      return false;
    }
    for (const usage of persisted) {
      for (const option of refusedOptions(call, usage)) {
        report(
          call,
          'PERSISTED_OPTION',
          `${NEW} refuses \`${option}\` on this ${usage.primitive}: remove it (nothing reloads there).`,
        );
      }
    }
    return true;
  };

  /** Callee nodes to rename, grouped by the import binding they use. */
  const plans = bindings.map((binding) => {
    const name = binding.getAliasNode() ?? binding.getNameNode();
    const references = referencesTo(name as Identifier).filter(
      (reference) =>
        !reference.getFirstAncestorByKind(SyntaxKind.ImportSpecifier),
    );
    const callees: Identifier[] = [];
    let kept = 0;
    for (const reference of references) {
      const parent = reference.getParent();
      if (
        Node.isCallExpression(parent) &&
        parent.getExpression() === reference
      ) {
        if (decide(parent)) callees.push(reference);
        else kept += 1;
      } else {
        kept += 1;
        report(
          reference,
          'PERSISTED_MANUAL',
          `${OLD} is used as a value: if it reaches a state, a mutation or an asyncProcess, use ${NEW}.`,
        );
      }
    }
    return { binding, callees, kept };
  });

  const migrating = plans.filter((plan) => plan.callees.length > 0);
  const namespaceCalls = sourceFile
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .flatMap((call) => {
      const callee = call.getExpression();
      return Node.isPropertyAccessExpression(callee) &&
        callee.getName() === OLD &&
        imports.namespaces.includes(callee.getExpression().getText())
        ? [{ call, name: callee.getNameNode() }]
        : [];
    });

  // A name already taken by something else would be shadowed or clash.
  const [first] = migrating;
  if (
    first &&
    !existing &&
    sourceFile
      .getDescendantsOfKind(SyntaxKind.Identifier)
      .some(
        (node) =>
          node.getText() === NEW &&
          !Node.isPropertyAccessExpression(node.getParent()) &&
          !Node.isImportSpecifier(node.getParent()),
      )
  ) {
    report(
      first.binding,
      'PERSISTED_MANUAL',
      `The name ${NEW} is already used in this file: rename it, then run the migration again.`,
    );
    return done();
  }

  const replace = (node: Node, text: string) =>
    edits.push({ start: node.getStart(), end: node.getEnd(), text });

  for (const { call, name } of namespaceCalls) {
    if (!decide(call)) continue;
    migrated += 1;
    replace(name, NEW);
  }

  let added = existing ? localName(existing) : undefined;
  for (const { binding, callees, kept } of migrating) {
    migrated += callees.length;
    const alias = binding.getAliasNode()?.getText();
    if (kept === 0 && alias) {
      // The alias stays: only what it names changes.
      replace(binding.getNameNode(), NEW);
      continue;
    }
    if (kept === 0 && !added) {
      added = NEW;
      replace(binding.getNameNode(), NEW);
    } else if (kept === 0) {
      // `insertPersisted` is already imported: drop the old specifier.
      const text = sourceFile.getFullText();
      let end = binding.getEnd();
      let start = binding.getStart();
      const after = /^\s*,/.exec(text.slice(end));
      if (after) {
        end += after[0].length;
        end += /^[ \t]*\n?[ \t]*/.exec(text.slice(end))?.[0].length ?? 0;
      } else {
        start -= /,\s*$/.exec(text.slice(0, start))?.[0].length ?? 0;
      }
      edits.push({ start, end, text: '' });
    } else if (!added) {
      added = NEW;
      const indent = /\n([ \t]*)$/.exec(
        sourceFile.getFullText().slice(0, binding.getStart()),
      );
      edits.push({
        start: binding.getEnd(),
        end: binding.getEnd(),
        text: indent ? `,\n${indent[1]}${NEW}` : `, ${NEW}`,
      });
    }
    for (const callee of callees) replace(callee, added ?? NEW);
  }

  return done();
}

function applyEdits(text: string, edits: readonly Edit[]): string {
  return [...edits]
    .sort((a, b) => b.start - a.start)
    .reduce(
      (result, edit) =>
        result.slice(0, edit.start) + edit.text + result.slice(edit.end),
      text,
    );
}

export function migratePersistedInText(
  text: string,
  options: { fileName?: string } = {},
): MigratePersistedFileResult & { text: string } {
  const fileName = options.fileName ?? '/source.ts';
  const project = new Project({
    useInMemoryFileSystem: true,
    manipulationSettings: { quoteKind: QuoteKind.Single },
  });
  const sourceFile = project.createSourceFile(fileName, text);
  const { edits, ...result } = migrateSourceFile(sourceFile, fileName);
  return { ...result, text: applyEdits(text, edits) };
}

export async function runPersistedMigration(
  options: MigratePersistedOptions = {},
): Promise<MigratePersistedResult> {
  const log = options.log ?? console.log;
  const rootDir = resolve(options.rootDir ?? process.cwd());
  const tsConfigFilePath = options.tsConfigFilePath
    ? resolve(options.tsConfigFilePath)
    : join(rootDir, 'tsconfig.json');
  const selected = options.files?.length
    ? options.files.map((file) => resolve(rootDir, file))
    : undefined;
  const project = new Project({
    ...(existsSync(tsConfigFilePath) ? { tsConfigFilePath } : {}),
    manipulationSettings: { quoteKind: QuoteKind.Single },
    skipAddingFilesFromTsConfig: true,
  });
  project.addSourceFilesAtPaths(
    selected ?? [
      join(rootDir, '**/*.{ts,tsx}'),
      ...['node_modules', 'dist', '.angular', '.nx', '.git', 'tmp'].map(
        (dir) => `!${join(rootDir, `**/${dir}/**`)}`,
      ),
      `!${join(rootDir, '**/*.d.ts')}`,
    ],
  );

  const changedFiles: string[] = [];
  const diagnostics: PersistedMigrationDiagnostic[] = [];
  const writes: Array<{ path: string; text: string }> = [];
  let migratedCalls = 0;

  for (const sourceFile of project.getSourceFiles()) {
    const path = resolve(sourceFile.getFilePath());
    if (selected && !selected.includes(path)) continue;
    const text = sourceFile.getFullText();
    if (!text.includes(OLD)) continue;
    const outcome = migrateSourceFile(sourceFile, path);
    diagnostics.push(...outcome.diagnostics);
    migratedCalls += outcome.migrated;
    if (!outcome.changed) continue;
    changedFiles.push(path);
    writes.push({ path, text: applyEdits(text, outcome.edits) });
  }

  if (options.write) {
    await Promise.all(
      writes.map(({ path, text }) => writeFile(path, text, 'utf8')),
    );
  }

  const remaining = options.write ? 0 : migratedCalls;
  const exitCode =
    (options.check && (remaining > 0 || diagnostics.length > 0)) ||
    (options.failOnManual && diagnostics.length > 0)
      ? 1
      : 0;
  const result: MigratePersistedResult = {
    changedFiles,
    diagnostics,
    migratedCalls,
    exitCode,
  };

  if (options.jsonFilePath) {
    const path = resolve(options.jsonFilePath);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  }
  if (options.json) log(JSON.stringify(result, null, 2));
  else {
    for (const item of diagnostics) {
      log(
        `${relative(rootDir, item.filePath)}:${item.line} ${item.code} ${item.message}`,
      );
    }
    log(
      `${migratedCalls} call(s) ${options.write ? 'rewritten' : 'to rewrite'} to ${NEW} in ${changedFiles.length} file(s), ${diagnostics.length} manual diagnostic(s).`,
    );
  }
  return result;
}
