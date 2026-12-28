/**
 * The syntax tree, symbols and types the dependency graph reads, on top of the
 * TypeScript 7.1 API, answered by `tsrs` (the port of that compiler to Rust).
 *
 * Read-only: it keeps the names and the results of ts-morph for the part the
 * graph uses, so a collector reads the same way as before. It has no edits;
 * the migrations, which rewrite sources, still use ts-morph.
 *
 * `SyntaxKind` and `Node` must come from this module: TypeScript 7 numbers the
 * syntax kinds differently from TypeScript 6, which ts-morph embeds.
 *
 * Files are parsed by a child process. {@link Project.close} stops it: text and
 * syntax stay readable afterwards, symbols and types do not.
 */
import {
  existsSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { basename, dirname, extname, join } from 'node:path';
import * as ast from 'tsrs/ast';
import {
  API,
  SymbolFlags,
  TypeFlags,
  TypeFormatFlags,
  type Checker,
  type Program,
  type Signature as NativeSignature,
  type Symbol as NativeSymbol,
  type Type as NativeType,
} from 'tsrs/sync';
import { serverFS, type FileSystemCallbacks } from 'tsrs/fs';

export const SyntaxKind = ast.SyntaxKind;
export type SyntaxKind = ast.SyntaxKind;
export { SymbolFlags };
export const getLeadingCommentRanges = ast.getLeadingCommentRanges;

const K = ast.SyntaxKind;

/** The package whose compiler answers, for cache keys. */
export const nativeCompilerPackage: string = createRequire(
  import.meta.url,
).resolve('tsrs/package.json');

/**
 * Another compiler to ask, by the path of its binary: TypeScript 7.1 itself
 * speaks the same protocol, which lets a test compare the two graphs.
 */
export function compilerOverride(): string | undefined {
  const path = process.env['CRAFT_GRAPH_COMPILER'];
  if (!path) return undefined;
  // The API waits forever for the answer of a binary that does not exist.
  if (!existsSync(path)) {
    throw new Error(`CRAFT_GRAPH_COMPILER: no compiler at ${path}.`);
  }
  return path;
}

/* ------------------------------------------------------------------------ *
 * Project
 * ------------------------------------------------------------------------ */

/** Sees every file the compiler reads and every link it follows. */
export interface FileReadObserver {
  read(path: string, text: string): void;
  link(path: string, target: string): void;
}

export type ProjectOptions =
  | {
      readonly tsConfigFilePath: string;
      readonly observer?: FileReadObserver;
      /**
       * Lets the compiler start the `contentMappers` the tsconfig declares, as
       * `tsc --runExternalCode` does. That runs code of the analysed project.
       */
      readonly runExternalCode?: boolean;
    }
  /** Sources held in memory, by absolute path: for the tests of a collector. */
  | { readonly files: Readonly<Record<string, string>> };

function observedFileSystem(observer: FileReadObserver): FileSystemCallbacks {
  return {
    directoryExists: serverFS.useOS,
    fileExists: serverFS.useOS,
    getAccessibleEntries: serverFS.useOS,
    stat: serverFS.useOS,
    writeFile: serverFS.noop,
    removeFile: serverFS.noop,
    readFile: (path) => {
      let text: string;
      try {
        text = readFileSync(path, 'utf8');
      } catch {
        return undefined;
      }
      observer.read(path, text);
      return text;
    },
    realpath: (path) => {
      let target: string;
      try {
        target = realpathSync.native(path);
      } catch {
        return path;
      }
      if (target !== path) observer.link(path, target);
      return target;
    },
  };
}

const MEMORY_CONFIG = '/tsconfig.json';

function memoryFileSystem(
  sources: Readonly<Record<string, string>>,
): FileSystemCallbacks {
  const files = new Map([
    [
      MEMORY_CONFIG,
      JSON.stringify({
        compilerOptions: { noLib: true, types: [], module: 'esnext' },
        files: Object.keys(sources),
      }),
    ],
    ...Object.entries(sources),
  ]);
  const inside = (directory: string) => `${directory.replace(/\/$/, '')}/`;
  return {
    directoryExists: (directory) =>
      [...files.keys()].some((path) => path.startsWith(inside(directory))),
    fileExists: (path) => files.has(path),
    getAccessibleEntries: () => ({
      files: [],
      directories: [],
      symlinks: undefined,
    }),
    readFile: (path) => files.get(path),
    realpath: serverFS.identity,
    stat: serverFS.fakeStat,
    writeFile: serverFS.noop,
    removeFile: serverFS.noop,
  };
}

/** A project nobody closed gives its compiler process back once unreachable. */
const abandoned = new FinalizationRegistry<API>((api) => api.close());

export class Project {
  readonly #api: API;
  readonly #config: string;
  readonly #configured: Program;
  /** The configured program, or one that also holds the added files. */
  #program: Program;
  #checker: Checker;
  #sourceFiles: SourceFile[] | undefined;
  #generation = 0;
  #closed = false;
  readonly #nodes = new WeakMap<ast.Node, Node>();
  readonly #symbols = new WeakMap<NativeSymbol, Symbol>();
  readonly #types = new WeakMap<NativeType, Type>();

  constructor(options: ProjectOptions) {
    const config =
      'files' in options ? MEMORY_CONFIG : slashes(options.tsConfigFilePath);
    this.#config = config;
    const fs =
      'files' in options
        ? memoryFileSystem(options.files)
        : options.observer && observedFileSystem(options.observer);
    const tsserverPath = compilerOverride();
    this.#api = new API({
      cwd: dirname(config),
      ...(fs ? { fs } : {}),
      ...(tsserverPath ? { tsserverPath } : {}),
      ...('runExternalCode' in options && options.runExternalCode
        ? { runExternalCode: true }
        : {}),
    });
    try {
      const [project] = this.#api
        .createSnapshot({ openProjects: [config] })
        .getProjects();
      if (!project) throw new Error(`No TypeScript project at ${config}.`);
      this.#configured = this.#program = project.program;
      this.#checker = project.checker;
    } catch (error) {
      this.#api.close();
      throw error;
    }
    abandoned.register(this, this.#api, this);
  }

  /** Stops the compiler process. Safe to call twice. */
  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    abandoned.unregister(this);
    this.#api.close();
  }

  /** The files of the project outside `node_modules`, by directory depth. */
  getSourceFiles(): SourceFile[] {
    this.#sourceFiles ??= inDirectoryOrder(
      this.#program
        .getSourceFileNames()
        .filter((path) => path.startsWith('/') || /^[a-z]:\//i.test(path))
        .filter((path) => !path.includes('/node_modules/')),
      this.#program.getRootFileNames(),
    ).flatMap((path) => this.getSourceFile(path) ?? []);
    return [...this.#sourceFiles];
  }

  getSourceFile(path: string): SourceFile | undefined {
    const file = this.#program.getSourceFile(slashes(path));
    return file && this.wrap(file);
  }

  getSourceFileOrThrow(path: string): SourceFile {
    const file = this.getSourceFile(path);
    if (!file) throw new Error(`No source file ${path} in the project.`);
    return file;
  }

  /**
   * Every file the program read, declarations and `node_modules` included.
   * `mapping` is what a content-mapped file adds to `text`: what was written,
   * and where each part of `text` comes from.
   */
  getProgramFiles(): {
    fileName: string;
    text: string;
    mapping?: string;
  }[] {
    return this.#program.getSourceFileNames().flatMap((path) => {
      const file = this.#program.getSourceFile(path);
      if (!file) return [];
      const { fileName, text } = file;
      return file.contentMapper === undefined
        ? [{ fileName, text }]
        : [
            {
              fileName,
              text,
              mapping: JSON.stringify([
                file.originalText,
                file.spanMap?.segments,
              ]),
            },
          ];
    });
  }

  /**
   * The content-mapped files nothing could be read from, and why. Without this
   * a mapper that fails leaves an empty module behind, and no trace.
   */
  getContentMappingFailures(): {
    filePath?: string;
    line?: number;
    message: string;
  }[] {
    const configured = [
      ...this.#program.getConfigFileParsingDiagnostics(),
      ...this.#program.getProgramDiagnostics(),
    ]
      .filter(({ text }) => /content mapper/i.test(text))
      .map(({ text }) => ({ message: text }));
    const unread = this.getSourceFiles().flatMap((sourceFile) =>
      sourceFile.compilerNode.contentMapper === undefined
        ? []
        : this.#program
            .getSyntacticDiagnostics(sourceFile.getFilePath())
            .map(({ text, pos }) => ({
              filePath: sourceFile.getFilePath(),
              line: sourceFile.getLineAndColumnAtPos(Math.max(pos, 0)).line,
              message: text,
            })),
    );
    return [...configured, ...unread];
  }

  getCompilerOptions(): Readonly<Record<string, unknown>> {
    return { ...this.#program.getCompilerOptions() };
  }

  /**
   * Reads more files under the same options, specs for instance. The files the
   * project already had keep their nodes and their symbols. Types read before
   * belong to the previous program and must not be mixed with the new ones.
   */
  addSourceFiles(paths: readonly string[]): void {
    const known = new Set<string>(this.#program.getRootFileNames());
    const added = paths.map(slashes).filter((path) => !known.has(path));
    if (added.length === 0) return;
    const files = [...known, ...added];
    this.#use(
      this.#hasContentMappedFiles()
        ? this.#openWithFiles(files)
        : this.#api.createProgram(files, this.#configured.getCompilerOptions()),
    );
  }

  #hasContentMappedFiles(): boolean {
    return this.#configured
      .getSourceFileNames()
      .some(
        (path) =>
          this.#configured.getSourceFile(path)?.contentMapper !== undefined,
      );
  }

  /**
   * `createProgram` knows no content mapper: only a tsconfig declares them. The
   * one written here lives next to the real one, for the time of the reading,
   * because mappers read their own options from the disk.
   */
  #openWithFiles(files: readonly string[]): Program {
    const temporary = join(
      dirname(this.#config),
      `tsconfig.craft-graph-${randomUUID()}.json`,
    );
    writeFileSync(
      temporary,
      JSON.stringify({
        extends: `./${basename(this.#config)}`,
        files,
        include: [],
      }),
    );
    try {
      const opened = this.#api
        .createSnapshot({ openProjects: [temporary] })
        .getProjects()
        .find((project) => project.configFileName === temporary);
      if (!opened) {
        throw new Error(`No TypeScript project at ${temporary}.`);
      }
      return opened.program;
    } finally {
      rmSync(temporary, { force: true });
    }
  }

  /** Back to the files of the tsconfig. */
  removeAddedSourceFiles(): void {
    if (this.#program === this.#configured) return;
    this.#use(this.#configured);
  }

  #use(program: Program): void {
    const previous = this.#program;
    this.#program = program;
    this.#checker = program.getProject().checker;
    this.#sourceFiles = undefined;
    this.#generation++;
    if (previous !== this.#configured) previous.dispose();
  }

  /** @internal */
  get api(): API {
    return this.#api;
  }

  /** @internal */
  get program(): Program {
    return this.#program;
  }

  /** @internal */
  get checker(): Checker {
    return this.#checker;
  }

  /** @internal Changes with the program, hence with the owner of the types. */
  get generation(): number {
    return this.#generation;
  }

  /** @internal The one wrapper of a compiler node: wrappers compare by `===`. */
  wrap<TNode extends ast.Node>(node: TNode): Wrapped<TNode>;
  wrap(node: ast.Node): Node {
    let wrapper = this.#nodes.get(node);
    if (!wrapper) {
      const NodeClass = WRAPPERS.get(node.kind);
      // The table pairs each kind with the class that reads it.
      wrapper = NodeClass
        ? new NodeClass(this, node as never)
        : new Node(this, node);
      this.#nodes.set(node, wrapper);
    }
    return wrapper;
  }

  /** @internal */
  wrapSymbol(symbol: NativeSymbol): Symbol {
    let wrapper = this.#symbols.get(symbol);
    if (!wrapper) {
      wrapper = new Symbol(this, symbol);
      this.#symbols.set(symbol, wrapper);
    }
    return wrapper;
  }

  /** @internal */
  wrapType(type: NativeType): Type {
    let wrapper = this.#types.get(type);
    if (!wrapper) {
      wrapper = new Type(this, type);
      this.#types.set(type, wrapper);
    }
    return wrapper;
  }
}

const slashes = (path: string): string => path.replaceAll('\\', '/');

const byName = (left: string, right: string): number =>
  left.localeCompare(right, 'en-us-u-kf-upper');

/**
 * Shallow directories first, siblings by name, files by name within each: node
 * ids and "first declaration wins" rules depend on a stable order.
 */
function inDirectoryOrder(
  paths: readonly string[],
  roots: readonly string[],
): string[] {
  const filesOf = new Map<string, string[]>();
  const included = new Set(paths);
  for (const path of new Set([
    ...roots.filter((root) => included.has(root)),
    ...paths,
  ])) {
    const directory = dirname(path);
    const files = filesOf.get(directory);
    if (files) files.push(path);
    else filesOf.set(directory, [path]);
  }

  // A directory without files still ranks its children when it sits between two
  // directories that have some.
  const directories = new Set(filesOf.keys());
  for (const directory of filesOf.keys()) {
    const between: string[] = [];
    for (let parent = dirname(directory); ; parent = dirname(parent)) {
      if (directories.has(parent)) {
        for (const path of between) directories.add(path);
        break;
      }
      if (parent === dirname(parent)) break;
      between.push(parent);
    }
  }

  const childrenOf = new Map<string, string[]>();
  const levels = new Map<number, string[]>();
  const depthOf = (path: string) => path.split('/').length;
  const enqueue = (directory: string): void => {
    const level = levels.get(depthOf(directory));
    if (level) level.push(directory);
    else levels.set(depthOf(directory), [directory]);
  };
  for (const directory of directories) {
    const parent = dirname(directory);
    if (parent === directory || !directories.has(parent)) {
      enqueue(directory);
      continue;
    }
    const siblings = childrenOf.get(parent);
    if (siblings) siblings.push(directory);
    else childrenOf.set(parent, [directory]);
  }

  const ordered: string[] = [];
  while (levels.size > 0) {
    const depth = Math.min(...levels.keys());
    // Children always land on a deeper level than the one being read.
    for (const directory of levels.get(depth) ?? []) {
      ordered.push(
        ...(filesOf.get(directory) ?? []).sort((left, right) =>
          byName(basename(left), basename(right)),
        ),
      );
      (childrenOf.get(directory) ?? [])
        .sort((left, right) => byName(left, right))
        .forEach(enqueue);
    }
    levels.delete(depth);
  }
  return ordered;
}

/* ------------------------------------------------------------------------ *
 * Symbols and types
 * ------------------------------------------------------------------------ */

export class Symbol {
  readonly #project: Project;
  /** @internal */
  readonly compilerSymbol: NativeSymbol;
  #declarations: readonly Node[] | undefined;
  #aliased: Symbol | null | undefined;

  constructor(project: Project, symbol: NativeSymbol) {
    this.#project = project;
    this.compilerSymbol = symbol;
  }

  getName(): string {
    return this.compilerSymbol.name;
  }

  hasFlags(flags: SymbolFlags): boolean {
    return (this.compilerSymbol.flags & flags) === flags;
  }

  getDeclarations(): Node[] {
    this.#declarations ??= this.compilerSymbol.declarations.flatMap(
      (handle) => {
        const node = handle.resolve();
        return node ? [this.#project.wrap<ast.Node>(node)] : [];
      },
    );
    return [...this.#declarations];
  }

  /** The symbol behind every alias, `undefined` when this is not an alias. */
  getAliasedSymbol(): Symbol | undefined {
    if (this.#aliased === undefined) {
      this.#aliased = this.hasFlags(SymbolFlags.Alias)
        ? this.#project.wrapSymbol(
            this.#project.checker.getAliasedSymbol(this.compilerSymbol),
          )
        : null;
    }
    return this.#aliased ?? undefined;
  }

  /** The next symbol only: one `export … from` at a time. */
  getImmediatelyAliasedSymbol(): Symbol | undefined {
    const next = this.#project.checker.getImmediateAliasedSymbol(
      this.compilerSymbol,
    );
    return next && this.#project.wrapSymbol(next);
  }

  getExports(): Symbol[] {
    return [...this.compilerSymbol.getExports().values()].map((symbol) =>
      this.#project.wrapSymbol(symbol),
    );
  }

  getTypeAtLocation(node: Node): Type {
    return this.#project.wrapType(
      this.#project.checker.getTypeOfSymbolAtLocation(
        this.compilerSymbol,
        node.compilerNode,
      ),
    );
  }

  getFullyQualifiedName(): string {
    return this.#project.checker.getFullyQualifiedName(this.compilerSymbol);
  }
}

export class Signature {
  readonly #project: Project;
  readonly #signature: NativeSignature;

  constructor(project: Project, signature: NativeSignature) {
    this.#project = project;
    this.#signature = signature;
  }

  getReturnType(): Type {
    return this.#project.wrapType(this.#signature.getReturnType());
  }
}

export class Type {
  readonly #project: Project;
  readonly #checker: Checker;
  /** @internal */
  readonly compilerType: NativeType;

  constructor(project: Project, type: NativeType) {
    this.#project = project;
    this.#checker = project.checker;
    this.compilerType = type;
  }

  #wrap(type: NativeType | undefined): Type | undefined {
    return type && this.#project.wrapType(type);
  }

  #wrapAll(types: readonly NativeType[]): Type[] {
    return types.map((type) => this.#project.wrapType(type));
  }

  #symbol(symbol: NativeSymbol | undefined): Symbol | undefined {
    return symbol && this.#project.wrapSymbol(symbol);
  }

  /** The type as written in an error message, never truncated. */
  getText(enclosing?: Node): string {
    return this.#checker.typeToString(
      this.compilerType,
      enclosing?.compilerNode,
      TypeFormatFlags.UseTypeOfFunction |
        TypeFormatFlags.NoTruncation |
        TypeFormatFlags.UseFullyQualifiedType |
        TypeFormatFlags.WriteTypeArgumentsOfSignature |
        (enclosing?.getKind() === K.TypeAliasDeclaration
          ? TypeFormatFlags.InTypeAlias
          : 0),
    );
  }

  getSymbol(): Symbol | undefined {
    return this.#symbol(this.compilerType.getSymbol());
  }

  getAliasSymbol(): Symbol | undefined {
    return this.#symbol(this.compilerType.getAliasSymbol());
  }

  getAliasTypeArguments(): Type[] {
    return this.#wrapAll(this.compilerType.getAliasTypeArguments());
  }

  getTypeArguments(): Type[] {
    return this.compilerType.isTypeReference()
      ? this.#wrapAll(this.#checker.getTypeArguments(this.compilerType))
      : [];
  }

  /** In alphabetical order: TypeScript 7 does not keep the declared one. */
  getProperties(): Symbol[] {
    return this.compilerType
      .getProperties()
      .map((symbol) => this.#project.wrapSymbol(symbol));
  }

  getProperty(name: string): Symbol | undefined {
    return this.#symbol(this.compilerType.getProperty(name));
  }

  getCallSignatures(): Signature[] {
    return this.compilerType
      .getCallSignatures()
      .map((signature) => new Signature(this.#project, signature));
  }

  getNonNullableType(): Type {
    return this.#project.wrapType(this.compilerType.getNonNullableType());
  }

  getNumberIndexType(): Type | undefined {
    return this.#wrap(this.compilerType.getNumberIndexType());
  }

  isUnion(): boolean {
    return this.compilerType.isUnionType();
  }

  getUnionTypes(): Type[] {
    return this.compilerType.isUnionType()
      ? this.#wrapAll(this.compilerType.getTypes())
      : [];
  }

  isIntersection(): boolean {
    return this.compilerType.isIntersectionType();
  }

  getIntersectionTypes(): Type[] {
    return this.compilerType.isIntersectionType()
      ? this.#wrapAll(this.compilerType.getTypes())
      : [];
  }

  isArray(): boolean {
    return this.getArrayElementType() !== undefined;
  }

  getArrayElementType(): Type | undefined {
    const name = this.compilerType.getSymbol()?.name;
    if (name !== 'Array' && name !== 'ReadonlyArray') return undefined;
    const [element, ...others] = this.getTypeArguments();
    return others.length === 0 ? element : undefined;
  }

  isStringLiteral(): boolean {
    return this.compilerType.isStringLiteralType();
  }

  isNumberLiteral(): boolean {
    return this.compilerType.isNumberLiteralType();
  }

  isBooleanLiteral(): boolean {
    return this.compilerType.isBooleanLiteralType();
  }

  /** The value of a string or number literal type. */
  getLiteralValue(): string | number | undefined {
    return this.compilerType.isStringLiteralType() ||
      this.compilerType.isNumberLiteralType()
      ? this.compilerType.value
      : undefined;
  }

  isUndefined(): boolean {
    return (this.compilerType.flags & TypeFlags.Undefined) !== 0;
  }

  isNull(): boolean {
    return (this.compilerType.flags & TypeFlags.Null) !== 0;
  }
}

/* ------------------------------------------------------------------------ *
 * Nodes
 * ------------------------------------------------------------------------ */

type AnyNode = Node | undefined;

const guard =
  <TNode extends Node>(...kinds: readonly SyntaxKind[]) =>
  (node: AnyNode): node is TNode =>
    node !== undefined && kinds.includes(node.getKind());

/** The kinds the binder gives a symbol of their own; the others only refer to one. */
const DECLARING_KINDS: ReadonlySet<SyntaxKind> = new Set([
  K.SourceFile,
  K.TypeParameter,
  K.Parameter,
  K.PropertySignature,
  K.PropertyDeclaration,
  K.MethodSignature,
  K.MethodDeclaration,
  K.Constructor,
  K.GetAccessor,
  K.SetAccessor,
  K.CallSignature,
  K.ConstructSignature,
  K.IndexSignature,
  K.FunctionType,
  K.ConstructorType,
  K.TypeLiteral,
  K.MappedType,
  K.BindingElement,
  K.ObjectLiteralExpression,
  K.FunctionExpression,
  K.ArrowFunction,
  K.ClassExpression,
  K.VariableDeclaration,
  K.FunctionDeclaration,
  K.ClassDeclaration,
  K.InterfaceDeclaration,
  K.TypeAliasDeclaration,
  K.EnumDeclaration,
  K.ModuleDeclaration,
  K.ImportEqualsDeclaration,
  K.ImportClause,
  K.NamespaceImport,
  K.ImportSpecifier,
  K.ExportAssignment,
  K.ExportDeclaration,
  K.NamespaceExport,
  K.ExportSpecifier,
  K.PropertyAssignment,
  K.ShorthandPropertyAssignment,
  K.SpreadAssignment,
  K.EnumMember,
]);

const JSDOCABLE_KINDS: ReadonlySet<SyntaxKind> = new Set([
  K.ArrowFunction,
  K.CallSignature,
  K.CaseClause,
  K.ClassDeclaration,
  K.ClassExpression,
  K.ClassStaticBlockDeclaration,
  K.Constructor,
  K.ConstructSignature,
  K.EnumDeclaration,
  K.EnumMember,
  K.ExportAssignment,
  K.ExpressionStatement,
  K.FunctionDeclaration,
  K.FunctionExpression,
  K.GetAccessor,
  K.ImportEqualsDeclaration,
  K.IndexSignature,
  K.InterfaceDeclaration,
  K.LabeledStatement,
  K.MethodDeclaration,
  K.MethodSignature,
  K.ModuleDeclaration,
  K.NamedTupleMember,
  K.PropertyDeclaration,
  K.PropertySignature,
  K.SetAccessor,
  K.TypeAliasDeclaration,
  K.VariableStatement,
]);

function childNodes(node: ast.Node): ast.Node[] {
  const children: ast.Node[] = [];
  node.forEachChild((child) => {
    children.push(child);
  });
  return children;
}

export class Node<TNode extends ast.Node = ast.Node> {
  readonly #project: Project;
  readonly compilerNode: TNode;
  #symbol: Symbol | null | undefined;
  #type: { readonly generation: number; readonly type: Type } | undefined;

  constructor(project: Project, compilerNode: TNode) {
    this.#project = project;
    this.compilerNode = compilerNode;
  }

  getProject(): Project {
    return this.#project;
  }

  protected wrap<TOther extends ast.Node>(node: TOther): Wrapped<TOther> {
    return this.#project.wrap(node);
  }

  protected wrapOptional<TOther extends ast.Node>(
    node: TOther | undefined,
  ): Wrapped<TOther> | undefined {
    return node && this.#project.wrap(node);
  }

  protected wrapAll<TOther extends ast.Node>(
    nodes: readonly TOther[] | undefined,
  ): Wrapped<TOther>[] {
    return (nodes ?? []).map((node) => this.#project.wrap(node));
  }

  /* Text and position */

  getKind(): SyntaxKind {
    return this.compilerNode.kind;
  }

  getKindName(): string {
    return K[this.compilerNode.kind];
  }

  getText(): string {
    return this.compilerNode.getText();
  }

  getStart(includeJsDocComments = false): number {
    return this.compilerNode.getStart(undefined, includeJsDocComments);
  }

  /** Where the node starts, the spaces and comments before it included. */
  getFullStart(): number {
    return this.compilerNode.pos;
  }

  getPos(): number {
    return this.compilerNode.pos;
  }

  getEnd(): number {
    return this.compilerNode.end;
  }

  containsRange(start: number, end: number): boolean {
    return this.getPos() <= start && end <= this.getEnd();
  }

  getWidth(): number {
    return this.compilerNode.end - this.getStart();
  }

  getStartLineNumber(): number {
    return this.getSourceFile().getLineAndColumnAtPos(this.getStart()).line;
  }

  getEndLineNumber(): number {
    return this.getSourceFile().getLineAndColumnAtPos(this.getEnd()).line;
  }

  /* Kinds */

  isKind<TKind extends SyntaxKind>(kind: TKind): this is KindToNode<TKind> {
    return this.getKind() === kind;
  }

  asKind<TKind extends SyntaxKind>(kind: TKind): KindToNode<TKind> | undefined {
    return this.isKind(kind) ? this : undefined;
  }

  asKindOrThrow<TKind extends SyntaxKind>(kind: TKind): KindToNode<TKind> {
    const node = this.asKind(kind);
    if (!node) {
      throw new Error(`Expected a ${K[kind]}, found a ${this.getKindName()}.`);
    }
    return node;
  }

  /* Ancestors */

  getSourceFile(): SourceFile {
    return this.wrap(this.compilerNode.getSourceFile());
  }

  getParent(): Node | undefined {
    // The root has no parent, whatever its type says.
    return this.getKind() === K.SourceFile
      ? undefined
      : this.wrapOptional<ast.Node>(this.compilerNode.parent);
  }

  getParentIfKind<TKind extends SyntaxKind>(
    kind: TKind,
  ): KindToNode<TKind> | undefined {
    return this.getParent()?.asKind(kind);
  }

  getAncestors(): Node[] {
    const ancestors: Node[] = [];
    for (let node = this.getParent(); node; node = node.getParent()) {
      ancestors.push(node);
    }
    return ancestors;
  }

  getFirstAncestor<TFound extends Node>(
    condition: (node: Node) => node is TFound,
  ): TFound | undefined;
  getFirstAncestor(condition?: (node: Node) => boolean): Node | undefined;
  getFirstAncestor(condition?: (node: Node) => boolean): Node | undefined {
    let node = this.getParent();
    while (node && condition && !condition(node)) node = node.getParent();
    return node;
  }

  getFirstAncestorByKind<TKind extends SyntaxKind>(
    kind: TKind,
  ): KindToNode<TKind> | undefined {
    return this.getFirstAncestor((node) => node.getKind() === kind)?.asKind(
      kind,
    );
  }

  getFirstAncestorByKindOrThrow<TKind extends SyntaxKind>(
    kind: TKind,
  ): KindToNode<TKind> {
    const ancestor = this.getFirstAncestorByKind(kind);
    if (!ancestor) throw new Error(`Expected an ancestor ${K[kind]}.`);
    return ancestor;
  }

  /* Descendants */

  /** Stops at the first child the callback returns something truthy for. */
  forEachChild<TResult>(
    visit: (child: Node) => TResult | undefined,
  ): TResult | undefined {
    for (const child of childNodes(this.compilerNode)) {
      const result = visit(this.wrap(child));
      if (result) return result;
    }
    return undefined;
  }

  forEachChildAsArray(): Node[] {
    return this.wrapAll(childNodes(this.compilerNode));
  }

  forEachDescendant<TResult>(
    visit: (node: Node, traversal: Traversal) => TResult | undefined,
  ): TResult | undefined {
    let stopped = false;
    const walk = (parent: ast.Node): TResult | undefined => {
      for (const child of childNodes(parent)) {
        let skipped = false;
        const result = visit(this.wrap(child), {
          skip: () => {
            skipped = true;
          },
          stop: () => {
            stopped = true;
          },
        });
        if (result || stopped) return result;
        if (skipped) continue;
        const nested = walk(child);
        if (nested || stopped) return nested;
      }
      return undefined;
    };
    return walk(this.compilerNode);
  }

  getDescendants(): Node[] {
    const found: Node[] = [];
    this.forEachDescendant((node) => {
      found.push(node);
    });
    return found;
  }

  getDescendantsOfKind<TKind extends SyntaxKind>(
    kind: TKind,
  ): KindToNode<TKind>[] {
    const found: KindToNode<TKind>[] = [];
    // Names and literals are also read in the JSDoc, which holds no other node
    // of the program.
    const withJsDoc = kind < K.FirstNode;
    const walk = (parent: ast.Node): void => {
      const visit = (child: ast.Node): void => {
        if (child.kind === kind) {
          const node = this.#project.wrap(child).asKind(kind);
          if (node) found.push(node);
        }
        walk(child);
      };
      if (withJsDoc) parent.jsDoc?.forEach(visit);
      childNodes(parent).forEach(visit);
    };
    walk(this.compilerNode);
    return found;
  }

  getFirstDescendantByKind<TKind extends SyntaxKind>(
    kind: TKind,
  ): KindToNode<TKind> | undefined {
    return this.forEachDescendant((node) => node.asKind(kind));
  }

  /* Symbols and types */

  /** The symbol the node declares, else the one it refers to. */
  getSymbol(): Symbol | undefined {
    if (this.#symbol === undefined) this.#symbol = this.#readSymbol() ?? null;
    return this.#symbol ?? undefined;
  }

  #readSymbol(): Symbol | undefined {
    // tsrs cannot look a declaration up in a content-mapped file ("source file
    // is not available"). The checker and the name below answer there.
    const symbol =
      (DECLARING_KINDS.has(this.getKind()) &&
      this.getSourceFile().compilerNode.contentMapper === undefined
        ? this.#project.api.getSymbol(this.compilerNode)
        : undefined) ??
      this.#project.checker.getSymbolAtLocation(this.compilerNode);
    if (symbol) return this.#project.wrapSymbol(symbol);
    const name = nameOf(this.compilerNode);
    return name && this.#project.wrap(name).getSymbol();
  }

  getType(): Type {
    const { generation, checker } = this.#project;
    if (this.#type?.generation !== generation) {
      this.#type = {
        generation,
        type: this.#project.wrapType(
          checker.getTypeAtLocation(this.compilerNode),
        ),
      };
    }
    return this.#type.type;
  }

  /* Documentation */

  getJsDocs(): JSDoc[] {
    return this.wrapAll(this.compilerNode.jsDoc);
  }

  protected hasModifier(kind: SyntaxKind): boolean {
    return (
      this.compilerNode
        .getModifiers()
        ?.some((modifier) => modifier.kind === kind) ?? false
    );
  }

  static readonly isArrayBindingPattern = guard<ArrayBindingPattern>(
    K.ArrayBindingPattern,
  );
  static readonly isArrayLiteralExpression = guard<ArrayLiteralExpression>(
    K.ArrayLiteralExpression,
  );
  static readonly isArrowFunction = guard<ArrowFunction>(K.ArrowFunction);
  static readonly isAsExpression = guard<AsExpression>(K.AsExpression);
  static readonly isAwaitExpression = guard<AwaitExpression>(K.AwaitExpression);
  static readonly isBinaryExpression = guard<BinaryExpression>(
    K.BinaryExpression,
  );
  /** The hole of `[, second]` is a binding element without a name: not one here. */
  static readonly isBindingElement = (node: AnyNode): node is BindingElement =>
    node?.compilerNode.kind === K.BindingElement &&
    nameOf(node.compilerNode) !== undefined;
  static readonly isBlock = guard<Block>(K.Block);
  static readonly isCallExpression = guard<CallExpression>(K.CallExpression);
  static readonly isClassDeclaration = guard<ClassDeclaration>(
    K.ClassDeclaration,
  );
  static readonly isComputedPropertyName = guard<ComputedPropertyName>(
    K.ComputedPropertyName,
  );
  static readonly isConditionalExpression = guard<ConditionalExpression>(
    K.ConditionalExpression,
  );
  static readonly isElementAccessExpression = guard<ElementAccessExpression>(
    K.ElementAccessExpression,
  );
  static readonly isExportAssignment = guard<ExportAssignment>(
    K.ExportAssignment,
  );
  static readonly isExportSpecifier = guard<ExportSpecifier>(K.ExportSpecifier);
  static readonly isExpressionStatement = guard<ExpressionStatement>(
    K.ExpressionStatement,
  );
  static readonly isFunctionDeclaration = guard<FunctionDeclaration>(
    K.FunctionDeclaration,
  );
  static readonly isFunctionExpression = guard<FunctionExpression>(
    K.FunctionExpression,
  );
  static readonly isIdentifier = guard<Identifier>(K.Identifier);
  static readonly isImportClause = guard<ImportClause>(K.ImportClause);
  static readonly isImportDeclaration = guard<ImportDeclaration>(
    K.ImportDeclaration,
  );
  static readonly isImportSpecifier = guard<ImportSpecifier>(K.ImportSpecifier);
  static readonly isMethodDeclaration = guard<MethodDeclaration>(
    K.MethodDeclaration,
  );
  static readonly isNamespaceExport = guard<NamespaceExport>(K.NamespaceExport);
  static readonly isNamespaceImport = guard<NamespaceImport>(K.NamespaceImport);
  static readonly isNonNullExpression = guard<NonNullExpression>(
    K.NonNullExpression,
  );
  static readonly isNoSubstitutionTemplateLiteral =
    guard<NoSubstitutionTemplateLiteral>(K.NoSubstitutionTemplateLiteral);
  static readonly isNumericLiteral = guard<NumericLiteral>(K.NumericLiteral);
  static readonly isObjectBindingPattern = guard<ObjectBindingPattern>(
    K.ObjectBindingPattern,
  );
  static readonly isObjectLiteralExpression = guard<ObjectLiteralExpression>(
    K.ObjectLiteralExpression,
  );
  static readonly isParameterDeclaration = guard<ParameterDeclaration>(
    K.Parameter,
  );
  static readonly isParenthesizedExpression = guard<ParenthesizedExpression>(
    K.ParenthesizedExpression,
  );
  static readonly isPrefixUnaryExpression = guard<PrefixUnaryExpression>(
    K.PrefixUnaryExpression,
  );
  static readonly isPropertyAccessExpression = guard<PropertyAccessExpression>(
    K.PropertyAccessExpression,
  );
  static readonly isPropertyAssignment = guard<PropertyAssignment>(
    K.PropertyAssignment,
  );
  static readonly isPropertyDeclaration = guard<PropertyDeclaration>(
    K.PropertyDeclaration,
  );
  static readonly isReturnStatement = guard<ReturnStatement>(K.ReturnStatement);
  static readonly isSatisfiesExpression = guard<SatisfiesExpression>(
    K.SatisfiesExpression,
  );
  static readonly isShorthandPropertyAssignment =
    guard<ShorthandPropertyAssignment>(K.ShorthandPropertyAssignment);
  static readonly isSourceFile = guard<SourceFile>(K.SourceFile);
  static readonly isSpreadElement = guard<SpreadElement>(K.SpreadElement);
  static readonly isStringLiteral = guard<StringLiteral>(K.StringLiteral);
  static readonly isTemplateExpression = guard<TemplateExpression>(
    K.TemplateExpression,
  );
  static readonly isTypeAliasDeclaration = guard<TypeAliasDeclaration>(
    K.TypeAliasDeclaration,
  );
  static readonly isTypeAssertion = guard<TypeAssertion>(
    K.TypeAssertionExpression,
  );
  static readonly isTypeReference = guard<TypeReferenceNode>(K.TypeReference);
  static readonly isVariableDeclaration = guard<VariableDeclaration>(
    K.VariableDeclaration,
  );
  static readonly isVariableStatement = guard<VariableStatement>(
    K.VariableStatement,
  );
  static readonly isYieldExpression = guard<YieldExpression>(K.YieldExpression);

  /** A declared function: function expressions are not in it. */
  static readonly isFunctionLikeDeclaration = (node: AnyNode): boolean =>
    node !== undefined &&
    [
      K.ArrowFunction,
      K.Constructor,
      K.FunctionDeclaration,
      K.GetAccessor,
      K.MethodDeclaration,
      K.SetAccessor,
    ].includes(node.getKind());

  static readonly isJSDocable = (node: AnyNode): boolean =>
    node !== undefined && JSDOCABLE_KINDS.has(node.getKind());

  static readonly isExpression = (node: AnyNode): boolean =>
    node !== undefined && ast.isExpression(node.compilerNode);
}

export interface Traversal {
  /** Do not visit the children of the current node. */
  skip(): void;
  /** Visit nothing more. */
  stop(): void;
}

function nameOf(node: ast.Node): ast.Node | undefined {
  if (!('name' in node)) return undefined;
  const { name } = node;
  return typeof name === 'object' && name !== null && 'kind' in name
    ? (name as ast.Node)
    : undefined;
}

/* Expressions */

/** A node that wraps one expression: `(a)`, `a!`, `await a`, `...a`. */
class ExpressionHolder<
  TNode extends ast.Node & { readonly expression: ast.Node },
> extends Node<TNode> {
  getExpression(): Node {
    return this.wrap<ast.Node>(this.compilerNode.expression);
  }
}

export class ParenthesizedExpression extends ExpressionHolder<ast.ParenthesizedExpression> {}
export class NonNullExpression extends ExpressionHolder<ast.NonNullExpression> {}
export class AsExpression extends ExpressionHolder<ast.AsExpression> {
  getTypeNode(): Node {
    return this.wrap<ast.Node>(this.compilerNode.type);
  }
}
export class SatisfiesExpression extends ExpressionHolder<ast.SatisfiesExpression> {}
export class TypeAssertion extends ExpressionHolder<ast.TypeAssertion> {}
export class AwaitExpression extends ExpressionHolder<ast.AwaitExpression> {}
export class SpreadElement extends ExpressionHolder<ast.SpreadElement> {}
export class SpreadAssignment extends ExpressionHolder<ast.SpreadAssignment> {}
export class ExpressionStatement extends ExpressionHolder<ast.ExpressionStatement> {}
export class ComputedPropertyName extends ExpressionHolder<ast.ComputedPropertyName> {}
export class ExportAssignment extends ExpressionHolder<ast.ExportAssignment> {}

export class YieldExpression extends Node<ast.YieldExpression> {
  getAsteriskToken(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.asteriskToken);
  }

  getExpression(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.expression);
  }
}

export class ReturnStatement extends Node<ast.ReturnStatement> {
  getExpression(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.expression);
  }
}

export class CallExpression extends ExpressionHolder<ast.CallExpression> {
  getArguments(): Node[] {
    return this.wrapAll<ast.Node>(this.compilerNode.arguments);
  }

  getTypeArguments(): Node[] {
    return this.wrapAll<ast.Node>(this.compilerNode.typeArguments);
  }

  getReturnType(): Type {
    return this.getType();
  }
}

export class PropertyAccessExpression extends ExpressionHolder<ast.PropertyAccessExpression> {
  getNameNode(): Node {
    return this.wrap<ast.Node>(this.compilerNode.name);
  }

  getName(): string {
    return this.getNameNode().getText();
  }
}

export class ElementAccessExpression extends ExpressionHolder<ast.ElementAccessExpression> {
  getArgumentExpression(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.argumentExpression);
  }
}

export class BinaryExpression extends Node<ast.BinaryExpression> {
  getLeft(): Node {
    return this.wrap<ast.Node>(this.compilerNode.left);
  }

  getRight(): Node {
    return this.wrap<ast.Node>(this.compilerNode.right);
  }

  getOperatorToken(): Node {
    return this.wrap<ast.Node>(this.compilerNode.operatorToken);
  }
}

export class PrefixUnaryExpression extends Node<ast.PrefixUnaryExpression> {
  getOperatorToken(): SyntaxKind {
    return this.compilerNode.operator;
  }

  getOperand(): Node {
    return this.wrap<ast.Node>(this.compilerNode.operand);
  }
}

export class ConditionalExpression extends Node<ast.ConditionalExpression> {
  getCondition(): Node {
    return this.wrap<ast.Node>(this.compilerNode.condition);
  }

  getWhenTrue(): Node {
    return this.wrap<ast.Node>(this.compilerNode.whenTrue);
  }

  getWhenFalse(): Node {
    return this.wrap<ast.Node>(this.compilerNode.whenFalse);
  }
}

export class IfStatement extends ExpressionHolder<ast.IfStatement> {
  getThenStatement(): Node {
    return this.wrap<ast.Node>(this.compilerNode.thenStatement);
  }

  getElseStatement(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.elseStatement);
  }
}

/* Names and literals */

export class Identifier extends Node<ast.Identifier> {}

/** The text of a literal once its quotes and escapes are read. */
class TextLiteral<
  TNode extends ast.Node & { readonly text: string },
> extends Node<TNode> {
  getLiteralText(): string {
    return this.compilerNode.text;
  }
}

export class StringLiteral extends TextLiteral<ast.StringLiteral> {
  getLiteralValue(): string {
    return this.compilerNode.text;
  }
}

export class NoSubstitutionTemplateLiteral extends TextLiteral<ast.NoSubstitutionTemplateLiteral> {
  getLiteralValue(): string {
    return this.compilerNode.text;
  }
}

export class NumericLiteral extends TextLiteral<ast.NumericLiteral> {
  getLiteralValue(): number {
    const { text } = this.compilerNode;
    return text.includes('.') ? parseFloat(text) : parseInt(text, 10);
  }
}

export class TemplateHead extends TextLiteral<ast.TemplateHead> {}
export class TemplateMiddle extends TextLiteral<ast.TemplateMiddle> {}
export class TemplateTail extends TextLiteral<ast.TemplateTail> {}

export class TemplateSpan extends ExpressionHolder<ast.TemplateSpan> {
  getLiteral(): TemplateMiddle | TemplateTail {
    return this.wrap(this.compilerNode.literal);
  }
}

export class TemplateExpression extends Node<ast.TemplateExpression> {
  getHead(): TemplateHead {
    return this.wrap(this.compilerNode.head);
  }

  getTemplateSpans(): TemplateSpan[] {
    return this.wrapAll(this.compilerNode.templateSpans);
  }
}

/* Objects, arrays and binding patterns */

export type ObjectLiteralElement =
  | PropertyAssignment
  | ShorthandPropertyAssignment
  | SpreadAssignment
  | MethodDeclaration
  | GetAccessorDeclaration
  | SetAccessorDeclaration;

export class ArrayLiteralExpression extends Node<ast.ArrayLiteralExpression> {
  getElements(): Node[] {
    return this.wrapAll<ast.Node>(this.compilerNode.elements);
  }
}

export class ObjectLiteralExpression extends Node<ast.ObjectLiteralExpression> {
  getProperties(): ObjectLiteralElement[] {
    return this.wrapAll<ast.Node>(
      this.compilerNode.properties,
    ) as ObjectLiteralElement[];
  }

  /** By the name as written: quotes and brackets are part of it. */
  getProperty(
    search: string | ((property: ObjectLiteralElement) => boolean),
  ): ObjectLiteralElement | undefined {
    return this.getProperties().find(
      typeof search === 'function'
        ? search
        : (property) =>
            !(property instanceof SpreadAssignment) &&
            property.getName() === search,
    );
  }
}

/** A node with a name that is always there. */
class Named<
  TNode extends ast.Node & { readonly name: ast.Node },
> extends Node<TNode> {
  getNameNode(): Wrapped<TNode['name']> {
    return this.wrap<TNode['name']>(this.compilerNode.name);
  }

  getName(): string {
    return this.compilerNode.name.getText();
  }
}

export class PropertyAssignment extends Named<ast.PropertyAssignment> {
  getInitializer(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.initializer);
  }

  getInitializerOrThrow(): Node {
    return this.wrap<ast.Node>(this.compilerNode.initializer);
  }
}

export class ShorthandPropertyAssignment extends Named<ast.ShorthandPropertyAssignment> {
  /** The variable read, where `getSymbol()` is the property written. */
  getValueSymbol(): Symbol | undefined {
    const project = this.getProject();
    const symbol = project.checker.getShorthandAssignmentValueSymbol(
      this.compilerNode,
    );
    return symbol && project.wrapSymbol(symbol);
  }
}

export class ObjectBindingPattern extends Node<ast.ObjectBindingPattern> {
  getElements(): BindingElement[] {
    return this.wrapAll<ast.Node>(this.compilerNode.elements).filter(
      Node.isBindingElement,
    );
  }
}

export class ArrayBindingPattern extends Node<ast.ArrayBindingPattern> {
  getElements(): Node[] {
    return this.wrapAll<ast.Node>(this.compilerNode.elements);
  }
}

/** What a variable, a parameter or a destructured element binds. */
export type BindingName =
  | Identifier
  | ObjectBindingPattern
  | ArrayBindingPattern;

export class BindingElement extends Node<ast.BindingElement> {
  getNameNode(): BindingName {
    const { name } = this.compilerNode;
    if (!name) throw new Error('This element of the pattern binds nothing.');
    return this.wrap<ast.Node>(name) as BindingName;
  }

  getName(): string {
    return this.getNameNode().getText();
  }

  /** `a` in `{ a: b }`; `undefined` in `{ b }`. */
  getPropertyNameNode(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.propertyName);
  }

  getInitializer(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.initializer);
  }
}

/* Declarations */

export class ParameterDeclaration extends Node<ast.ParameterDeclaration> {
  getNameNode(): BindingName {
    return this.wrap<ast.Node>(this.compilerNode.name) as BindingName;
  }

  getName(): string {
    return this.getNameNode().getText();
  }

  getTypeNode(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.type);
  }

  getInitializer(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.initializer);
  }

  isRestParameter(): boolean {
    return this.compilerNode.dotDotDotToken !== undefined;
  }
}

export class TypeParameterDeclaration extends Named<ast.TypeParameterDeclaration> {}

type FunctionNode = ast.Node & {
  readonly name?: ast.Node | undefined;
  readonly parameters: readonly ast.ParameterDeclaration[];
  readonly typeParameters?: readonly ast.TypeParameterDeclaration[] | undefined;
  readonly asteriskToken?: ast.Node | undefined;
  readonly type?: ast.Node | undefined;
  readonly body?: ast.Node | undefined;
};

class FunctionBase<TNode extends FunctionNode> extends Node<TNode> {
  getParameters(): ParameterDeclaration[] {
    return this.wrapAll<ast.ParameterDeclaration>(this.compilerNode.parameters);
  }

  getTypeParameters(): TypeParameterDeclaration[] {
    return this.wrapAll<ast.TypeParameterDeclaration>(
      this.compilerNode.typeParameters,
    );
  }

  getReturnTypeNode(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.type);
  }

  getAsteriskToken(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.asteriskToken);
  }

  isGenerator(): boolean {
    return this.compilerNode.asteriskToken !== undefined;
  }
}

/** A function with a body in every program that parses. */
class FunctionValue<
  TNode extends FunctionNode & { readonly body: ast.Node },
> extends FunctionBase<TNode> {
  getBody(): Node {
    return this.wrap<ast.Node>(this.compilerNode.body);
  }
}

export class ArrowFunction extends FunctionValue<ast.ArrowFunction> {}

export class FunctionExpression extends FunctionValue<ast.FunctionExpression> {
  getNameNode(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.name);
  }

  getName(): string | undefined {
    return this.getNameNode()?.getText();
  }
}

export class FunctionDeclaration extends FunctionBase<ast.FunctionDeclaration> {
  getNameNode(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.name);
  }

  getName(): string | undefined {
    return this.getNameNode()?.getText();
  }

  getBody(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.body);
  }

  hasDeclareKeyword(): boolean {
    return this.hasModifier(K.DeclareKeyword);
  }

  isExported(): boolean {
    return this.hasModifier(K.ExportKeyword) || exportedByName(this);
  }
}

class NamedFunction<
  TNode extends FunctionNode & { readonly name: ast.Node },
> extends FunctionBase<TNode> {
  getNameNode(): Node {
    return this.wrap<ast.Node>(this.compilerNode.name);
  }

  getName(): string {
    return this.compilerNode.name.getText();
  }

  getBody(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.body);
  }
}

export class MethodDeclaration extends NamedFunction<ast.MethodDeclaration> {}
export class GetAccessorDeclaration extends NamedFunction<ast.GetAccessorDeclaration> {}
export class SetAccessorDeclaration extends NamedFunction<ast.SetAccessorDeclaration> {}

export class PropertyDeclaration extends Named<ast.PropertyDeclaration> {
  getInitializer(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.initializer);
  }
}

export class ClassDeclaration extends Node<ast.ClassDeclaration> {
  getNameNode(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.name);
  }

  getName(): string | undefined {
    return this.getNameNode()?.getText();
  }
}

export class TypeAliasDeclaration extends Named<ast.TypeAliasDeclaration> {
  getTypeNode(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.type);
  }

  getTypeParameters(): TypeParameterDeclaration[] {
    return this.wrapAll(this.compilerNode.typeParameters);
  }
}

export class TypeReferenceNode extends Node<ast.TypeReferenceNode> {
  getTypeName(): Node {
    return this.wrap<ast.Node>(this.compilerNode.typeName);
  }

  getTypeArguments(): Node[] {
    return this.wrapAll<ast.Node>(this.compilerNode.typeArguments);
  }
}

export class VariableDeclaration extends Node<ast.VariableDeclaration> {
  getNameNode(): BindingName {
    return this.wrap<ast.Node>(this.compilerNode.name) as BindingName;
  }

  getName(): string {
    return this.getNameNode().getText();
  }

  getTypeNode(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.type);
  }

  getInitializer(): Node | undefined {
    return this.wrapOptional<ast.Node>(this.compilerNode.initializer);
  }

  getInitializerOrThrow(): Node {
    const initializer = this.getInitializer();
    if (!initializer) throw new Error(`${this.getText()} has no initializer.`);
    return initializer;
  }

  /** `undefined` for the variable of a `for` or a `catch`. */
  getVariableStatement(): VariableStatement | undefined {
    return this.getParent()?.getParentIfKind(K.VariableStatement);
  }

  isExported(): boolean {
    return (
      this.getVariableStatement()?.hasExportKeyword() || exportedByName(this)
    );
  }
}

export class VariableDeclarationList extends Node<ast.VariableDeclarationList> {
  getDeclarations(): VariableDeclaration[] {
    return this.wrapAll(this.compilerNode.declarations);
  }

  getDeclarationKind(): 'const' | 'let' | 'var' | 'using' | 'await using' {
    switch (this.compilerNode.flags & ast.NodeFlags.BlockScoped) {
      case ast.NodeFlags.Const:
        return 'const';
      case ast.NodeFlags.Let:
        return 'let';
      case ast.NodeFlags.Using:
        return 'using';
      case ast.NodeFlags.AwaitUsing:
        return 'await using';
      default:
        return 'var';
    }
  }
}

export class VariableStatement extends Node<ast.VariableStatement> {
  getDeclarationList(): VariableDeclarationList {
    return this.wrap(this.compilerNode.declarationList);
  }

  getDeclarations(): VariableDeclaration[] {
    return this.getDeclarationList().getDeclarations();
  }

  getDeclarationKind(): ReturnType<
    VariableDeclarationList['getDeclarationKind']
  > {
    return this.getDeclarationList().getDeclarationKind();
  }

  hasDeclareKeyword(): boolean {
    return this.hasModifier(K.DeclareKeyword);
  }

  hasExportKeyword(): boolean {
    return this.hasModifier(K.ExportKeyword);
  }
}

/** `const a = 1; export { a }`. */
function exportedByName(node: Node): boolean {
  const symbol = node.getSymbol();
  if (!symbol) return false;
  return (node.getSourceFile().getSymbol()?.getExports() ?? []).some(
    (exported) => exported === symbol || exported.getAliasedSymbol() === symbol,
  );
}

/* Statements */

export class Block extends Node<ast.Block> {
  getStatements(): Node[] {
    return this.wrapAll<ast.Node>(this.compilerNode.statements);
  }
}

/* Imports and exports */

const isTypeOnlyClause = (clause: ast.ImportClause | undefined): boolean =>
  clause?.phaseModifier === K.TypeKeyword;

const moduleText = (specifier: ast.Node): string =>
  ast.isStringLiteral(specifier) ? specifier.text : specifier.getText();

export class ImportDeclaration extends Node<ast.ImportDeclaration> {
  getModuleSpecifierValue(): string {
    return moduleText(this.compilerNode.moduleSpecifier);
  }

  getModuleSpecifierSourceFile(): SourceFile | undefined {
    return this.getSourceFile().resolveModule(
      this.compilerNode.moduleSpecifier,
    );
  }

  getImportClause(): ImportClause | undefined {
    return this.wrapOptional(this.compilerNode.importClause);
  }

  getDefaultImport(): Identifier | undefined {
    return this.getImportClause()?.getDefaultImport();
  }

  getNamespaceImport(): Node | undefined {
    const bindings = this.compilerNode.importClause?.namedBindings;
    return bindings && ast.isNamespaceImport(bindings)
      ? this.wrap<ast.Node>(bindings.name)
      : undefined;
  }

  getNamedImports(): ImportSpecifier[] {
    const bindings = this.compilerNode.importClause?.namedBindings;
    return bindings && ast.isNamedImports(bindings)
      ? this.wrapAll(bindings.elements)
      : [];
  }

  isTypeOnly(): boolean {
    return isTypeOnlyClause(this.compilerNode.importClause);
  }
}

export class ImportClause extends Node<ast.ImportClause> {
  getDefaultImport(): Identifier | undefined {
    return this.wrapOptional(this.compilerNode.name);
  }

  isTypeOnly(): boolean {
    return isTypeOnlyClause(this.compilerNode);
  }
}

export class NamespaceImport extends Named<ast.NamespaceImport> {}
export class NamespaceExport extends Named<ast.NamespaceExport> {}

/** `a as b`: the name is `a`, the alias is `b`. */
class Specifier<
  TNode extends ast.ImportSpecifier | ast.ExportSpecifier,
> extends Node<TNode> {
  getNameNode(): Node {
    return this.wrap<ast.Node>(
      this.compilerNode.propertyName ?? this.compilerNode.name,
    );
  }

  getName(): string {
    return moduleText(this.compilerNode.propertyName ?? this.compilerNode.name);
  }

  getAliasNode(): Node | undefined {
    return this.compilerNode.propertyName
      ? this.wrap<ast.Node>(this.compilerNode.name)
      : undefined;
  }

  /** `import { type a }`, whatever the declaration around it says. */
  isTypeOnly(): boolean {
    return this.compilerNode.isTypeOnly;
  }
}

export class ImportSpecifier extends Specifier<ast.ImportSpecifier> {
  getImportDeclaration(): ImportDeclaration {
    return this.getFirstAncestorByKindOrThrow(K.ImportDeclaration);
  }
}

export class ExportSpecifier extends Specifier<ast.ExportSpecifier> {
  getExportDeclaration(): ExportDeclaration {
    return this.getFirstAncestorByKindOrThrow(K.ExportDeclaration);
  }

  getLocalTargetDeclarations(): Node[] {
    const project = this.getProject();
    const target = project.checker.getExportSpecifierLocalTargetSymbol(
      this.compilerNode,
    );
    return target ? project.wrapSymbol(target).getDeclarations() : [];
  }
}

export class ExportDeclaration extends Node<ast.ExportDeclaration> {
  getModuleSpecifierValue(): string | undefined {
    const { moduleSpecifier } = this.compilerNode;
    return moduleSpecifier && moduleText(moduleSpecifier);
  }

  getModuleSpecifierSourceFile(): SourceFile | undefined {
    const { moduleSpecifier } = this.compilerNode;
    return (
      moduleSpecifier && this.getSourceFile().resolveModule(moduleSpecifier)
    );
  }

  isTypeOnly(): boolean {
    return this.compilerNode.isTypeOnly;
  }
}

/* JSDoc */

export class JSDoc extends Node<ast.JSDoc> {
  /** Without the ordinary comments above, which TypeScript 7 counts in. */
  override getStart(): number {
    const text = this.getSourceFile().getFullText();
    const own = getLeadingCommentRanges(text, this.getPos())?.find(
      (range) => range.end === this.getEnd(),
    );
    return own?.pos ?? super.getStart();
  }

  override getText(): string {
    return this.getSourceFile()
      .getFullText()
      .slice(this.getStart(), this.getEnd());
  }

  /** The text before the first tag, without the leading stars. */
  getDescription(): string {
    const text = this.getSourceFile().getFullText();
    const open = this.getStart() + 3;
    const start = text[open] === ' ' ? open + 1 : open;
    const limit = this.getTags()[0]?.getStart() ?? this.getEnd() - 2;
    const lines = text
      .slice(start, Math.max(start, limit))
      .replace(/[\s*]*$/, '')
      .split('\n');
    return lines.map((line) => line.replace(/^\s*\* ?/, '')).join('\n');
  }

  getTags(): JSDocTag[] {
    return (this.compilerNode.tags ?? []).map(
      (tag) => new JSDocTag(this.getProject(), tag),
    );
  }
}

export class JSDocTag extends Node<ast.JSDocTag> {
  getTagName(): string {
    return this.compilerNode.tagName.getText();
  }
}

/* Source files */

export class SourceFile extends Node<ast.SourceFile> {
  getFilePath(): string {
    return this.compilerNode.fileName;
  }

  getBaseName(): string {
    return basename(this.getFilePath());
  }

  getBaseNameWithoutExtension(): string {
    return basename(this.getFilePath(), extname(this.getFilePath()));
  }

  getDirectoryPath(): string {
    return dirname(this.getFilePath());
  }

  getFullText(): string {
    return this.compilerNode.text;
  }

  getScriptKind(): ast.ScriptKind {
    return this.compilerNode.scriptKind;
  }

  isDeclarationFile(): boolean {
    return this.compilerNode.isDeclarationFile;
  }

  isInNodeModules(): boolean {
    return this.getFilePath().includes('/node_modules/');
  }

  /**
   * Both counted from 1. For a content-mapped file, a position in the compiled
   * text is answered in the text that was written.
   */
  getLineAndColumnAtPos(position: number): { line: number; column: number } {
    const { spanMap, originalText } = this.compilerNode;
    if (!spanMap) {
      const { line, character } =
        this.compilerNode.getLineAndCharacterOfPosition(position);
      return { line: line + 1, column: character + 1 };
    }
    const before = originalText
      .slice(0, spanMap.virtualToOriginalPosition(position).position)
      .split('\n');
    return { line: before.length, column: (before.at(-1)?.length ?? 0) + 1 };
  }

  /** The innermost node with exactly this extent. */
  getDescendantAtStartWithWidth(
    start: number,
    width: number,
  ): Node | undefined {
    let found: ast.Node | undefined;
    let current: ast.Node | undefined = this.compilerNode;
    while (current) {
      current = childNodes(current).find(
        (child) => child.pos <= start && start < child.end,
      );
      if (!current) break;
      if (current.getStart() === start && current.end === start + width) {
        found = current;
      } else if (found) break;
    }
    return this.wrapOptional(found);
  }

  getStatements(): Node[] {
    return this.wrapAll<ast.Node>(this.compilerNode.statements);
  }

  getImportDeclarations(): ImportDeclaration[] {
    return this.getStatements().filter(Node.isImportDeclaration);
  }

  getTypeAliases(): TypeAliasDeclaration[] {
    return this.getStatements().filter(Node.isTypeAliasDeclaration);
  }

  /** Overload signatures are skipped, except where nothing has a body. */
  getFunction(name: string): FunctionDeclaration | undefined {
    return this.getStatements()
      .filter(Node.isFunctionDeclaration)
      .find(
        (declaration) =>
          declaration.getName() === name &&
          (this.isDeclarationFile() ||
            declaration.hasDeclareKeyword() ||
            declaration.getBody() !== undefined),
      );
  }

  /** Top-level variables only. */
  getVariableDeclarations(): VariableDeclaration[] {
    return this.getStatements()
      .filter(Node.isVariableStatement)
      .flatMap((statement) => statement.getDeclarations());
  }

  getVariableDeclaration(name: string): VariableDeclaration | undefined {
    return this.getVariableDeclarations().find((declaration) => {
      const binding = declaration.getNameNode();
      return Node.isIdentifier(binding)
        ? binding.getText() === name
        : binding
            .getElements()
            .some(
              (element) =>
                Node.isBindingElement(element) && element.getName() === name,
            );
    });
  }

  getExportSymbols(): Symbol[] {
    const symbol = this.getSymbol();
    if (!symbol) return [];
    const project = this.getProject();
    return project.checker
      .getExportsOfModule(symbol.compilerSymbol)
      .map((exported) => project.wrapSymbol(exported));
  }

  /** What each export finally names, through the files that re-export it. */
  getExportedDeclarations(): ReadonlyMap<string, Node[]> {
    const exported = new Map<string, Node[]>();
    for (const symbol of this.getExportSymbols()) {
      const declarations = symbol.getDeclarations().flatMap(finalDeclarations);
      const known = exported.get(symbol.getName());
      if (known) known.push(...declarations);
      else exported.set(symbol.getName(), declarations);
    }
    return exported;
  }

  /** @internal The file of the program an import specifier leads to. */
  resolveModule(specifier: ast.Node): SourceFile | undefined {
    if (
      !ast.isStringLiteral(specifier) &&
      !ast.isNoSubstitutionTemplateLiteral(specifier)
    ) {
      return undefined;
    }
    const project = this.getProject();
    const resolved =
      project.program.getResolvedModuleFromModuleSpecifier(specifier);
    return resolved && project.getSourceFile(resolved.resolvedFileName);
  }

  /** The `import`, `export … from` and `import()` that lead to no file. */
  getUnresolvedImports(): { specifier: string; line: number }[] {
    return this.compilerNode.imports.flatMap((specifier) =>
      specifier.pos < 0 ||
      !ast.isStringLiteral(specifier) ||
      this.resolveModule(specifier)
        ? []
        : {
            specifier: specifier.text,
            line: this.getLineAndColumnAtPos(specifier.getStart()).line,
          },
    );
  }

  /** Files reached by `import`, `export … from` and `import()`, once each. */
  getReferencedSourceFiles(): SourceFile[] {
    return [
      ...new Set(
        this.compilerNode.imports.flatMap((specifier) =>
          // The compiler adds imports of its own, with no place in the text.
          specifier.pos < 0 ? [] : (this.resolveModule(specifier) ?? []),
        ),
      ),
    ];
  }
}

function finalDeclarations(declaration: Node): Node[] {
  const follow = (symbol: Symbol | undefined): Node[] =>
    (symbol?.getAliasedSymbol() ?? symbol)
      ?.getDeclarations()
      .flatMap(finalDeclarations) ?? [];
  if (Node.isExportSpecifier(declaration)) {
    return declaration.getLocalTargetDeclarations().flatMap(finalDeclarations);
  }
  if (Node.isExportAssignment(declaration)) {
    const expression = declaration.getExpression();
    return Node.isIdentifier(expression)
      ? (expression.getSymbol()?.getDeclarations() ?? []).flatMap(
          finalDeclarations,
        )
      : [expression];
  }
  if (Node.isImportSpecifier(declaration)) {
    return follow(declaration.getNameNode().getSymbol());
  }
  if (Node.isImportClause(declaration)) {
    return follow(declaration.getDefaultImport()?.getSymbol());
  }
  if (
    Node.isNamespaceImport(declaration) ||
    Node.isNamespaceExport(declaration)
  ) {
    return follow(declaration.getNameNode().getSymbol());
  }
  return [declaration];
}

/* ------------------------------------------------------------------------ *
 * From a syntax kind to its class
 * ------------------------------------------------------------------------ */

export interface KindToNodeMap {
  [K.ArrayBindingPattern]: ArrayBindingPattern;
  [K.ArrayLiteralExpression]: ArrayLiteralExpression;
  [K.ArrowFunction]: ArrowFunction;
  [K.AsExpression]: AsExpression;
  [K.AwaitExpression]: AwaitExpression;
  [K.BinaryExpression]: BinaryExpression;
  [K.BindingElement]: BindingElement;
  [K.Block]: Block;
  [K.CallExpression]: CallExpression;
  [K.ClassDeclaration]: ClassDeclaration;
  [K.ComputedPropertyName]: ComputedPropertyName;
  [K.ConditionalExpression]: ConditionalExpression;
  [K.ElementAccessExpression]: ElementAccessExpression;
  [K.ExportAssignment]: ExportAssignment;
  [K.ExportDeclaration]: ExportDeclaration;
  [K.ExportSpecifier]: ExportSpecifier;
  [K.ExpressionStatement]: ExpressionStatement;
  [K.FunctionDeclaration]: FunctionDeclaration;
  [K.FunctionExpression]: FunctionExpression;
  [K.GetAccessor]: GetAccessorDeclaration;
  [K.Identifier]: Identifier;
  [K.IfStatement]: IfStatement;
  [K.ImportClause]: ImportClause;
  [K.ImportDeclaration]: ImportDeclaration;
  [K.ImportSpecifier]: ImportSpecifier;
  [K.JSDoc]: JSDoc;
  [K.MethodDeclaration]: MethodDeclaration;
  [K.NamespaceExport]: NamespaceExport;
  [K.NamespaceImport]: NamespaceImport;
  [K.NonNullExpression]: NonNullExpression;
  [K.NoSubstitutionTemplateLiteral]: NoSubstitutionTemplateLiteral;
  [K.NumericLiteral]: NumericLiteral;
  [K.ObjectBindingPattern]: ObjectBindingPattern;
  [K.ObjectLiteralExpression]: ObjectLiteralExpression;
  [K.Parameter]: ParameterDeclaration;
  [K.ParenthesizedExpression]: ParenthesizedExpression;
  [K.PrefixUnaryExpression]: PrefixUnaryExpression;
  [K.PropertyAccessExpression]: PropertyAccessExpression;
  [K.PropertyAssignment]: PropertyAssignment;
  [K.PropertyDeclaration]: PropertyDeclaration;
  [K.ReturnStatement]: ReturnStatement;
  [K.SatisfiesExpression]: SatisfiesExpression;
  [K.SetAccessor]: SetAccessorDeclaration;
  [K.ShorthandPropertyAssignment]: ShorthandPropertyAssignment;
  [K.SourceFile]: SourceFile;
  [K.SpreadAssignment]: SpreadAssignment;
  [K.SpreadElement]: SpreadElement;
  [K.StringLiteral]: StringLiteral;
  [K.TemplateExpression]: TemplateExpression;
  [K.TemplateHead]: TemplateHead;
  [K.TemplateMiddle]: TemplateMiddle;
  [K.TemplateSpan]: TemplateSpan;
  [K.TemplateTail]: TemplateTail;
  [K.TypeAliasDeclaration]: TypeAliasDeclaration;
  [K.TypeAssertionExpression]: TypeAssertion;
  [K.TypeParameter]: TypeParameterDeclaration;
  [K.TypeReference]: TypeReferenceNode;
  [K.VariableDeclaration]: VariableDeclaration;
  [K.VariableDeclarationList]: VariableDeclarationList;
  [K.VariableStatement]: VariableStatement;
  [K.YieldExpression]: YieldExpression;
}

/** Plain `Node` for the kinds without a class, and for an unknown kind. */
export type KindToNode<TKind extends SyntaxKind> = [TKind] extends [
  keyof KindToNodeMap,
]
  ? KindToNodeMap[TKind]
  : Node;

type Wrapped<TNode extends ast.Node> = KindToNode<TNode['kind']>;

type NodeClass = new (project: Project, node: never) => Node;

const CLASS_OF: {
  readonly [TKind in keyof KindToNodeMap]: new (
    project: Project,
    node: never,
  ) => KindToNodeMap[TKind];
} = {
  [K.ArrayBindingPattern]: ArrayBindingPattern,
  [K.ArrayLiteralExpression]: ArrayLiteralExpression,
  [K.ArrowFunction]: ArrowFunction,
  [K.AsExpression]: AsExpression,
  [K.AwaitExpression]: AwaitExpression,
  [K.BinaryExpression]: BinaryExpression,
  [K.BindingElement]: BindingElement,
  [K.Block]: Block,
  [K.CallExpression]: CallExpression,
  [K.ClassDeclaration]: ClassDeclaration,
  [K.ComputedPropertyName]: ComputedPropertyName,
  [K.ConditionalExpression]: ConditionalExpression,
  [K.ElementAccessExpression]: ElementAccessExpression,
  [K.ExportAssignment]: ExportAssignment,
  [K.ExportDeclaration]: ExportDeclaration,
  [K.ExportSpecifier]: ExportSpecifier,
  [K.ExpressionStatement]: ExpressionStatement,
  [K.FunctionDeclaration]: FunctionDeclaration,
  [K.FunctionExpression]: FunctionExpression,
  [K.GetAccessor]: GetAccessorDeclaration,
  [K.Identifier]: Identifier,
  [K.IfStatement]: IfStatement,
  [K.ImportClause]: ImportClause,
  [K.ImportDeclaration]: ImportDeclaration,
  [K.ImportSpecifier]: ImportSpecifier,
  [K.JSDoc]: JSDoc,
  [K.MethodDeclaration]: MethodDeclaration,
  [K.NamespaceExport]: NamespaceExport,
  [K.NamespaceImport]: NamespaceImport,
  [K.NonNullExpression]: NonNullExpression,
  [K.NoSubstitutionTemplateLiteral]: NoSubstitutionTemplateLiteral,
  [K.NumericLiteral]: NumericLiteral,
  [K.ObjectBindingPattern]: ObjectBindingPattern,
  [K.ObjectLiteralExpression]: ObjectLiteralExpression,
  [K.Parameter]: ParameterDeclaration,
  [K.ParenthesizedExpression]: ParenthesizedExpression,
  [K.PrefixUnaryExpression]: PrefixUnaryExpression,
  [K.PropertyAccessExpression]: PropertyAccessExpression,
  [K.PropertyAssignment]: PropertyAssignment,
  [K.PropertyDeclaration]: PropertyDeclaration,
  [K.ReturnStatement]: ReturnStatement,
  [K.SatisfiesExpression]: SatisfiesExpression,
  [K.SetAccessor]: SetAccessorDeclaration,
  [K.ShorthandPropertyAssignment]: ShorthandPropertyAssignment,
  [K.SourceFile]: SourceFile,
  [K.SpreadAssignment]: SpreadAssignment,
  [K.SpreadElement]: SpreadElement,
  [K.StringLiteral]: StringLiteral,
  [K.TemplateExpression]: TemplateExpression,
  [K.TemplateHead]: TemplateHead,
  [K.TemplateMiddle]: TemplateMiddle,
  [K.TemplateSpan]: TemplateSpan,
  [K.TemplateTail]: TemplateTail,
  [K.TypeAliasDeclaration]: TypeAliasDeclaration,
  [K.TypeAssertionExpression]: TypeAssertion,
  [K.TypeParameter]: TypeParameterDeclaration,
  [K.TypeReference]: TypeReferenceNode,
  [K.VariableDeclaration]: VariableDeclaration,
  [K.VariableDeclarationList]: VariableDeclarationList,
  [K.VariableStatement]: VariableStatement,
  [K.YieldExpression]: YieldExpression,
};

const WRAPPERS: ReadonlyMap<SyntaxKind, NodeClass> = new Map(
  Object.entries(CLASS_OF).map(([kind, type]) => [Number(kind), type]),
);
