/**
 * Type information for the rules that need it, under Oxlint.
 *
 * Oxlint gives a JavaScript rule no `parserServices`. The rules that read types
 * use the few entries typescript-eslint puts there, so this module answers those
 * entries with `tsrs`, the compiler the rest of the workspace runs on: one
 * project per `tsconfig`, opened the first time a rule asks for it.
 */
const { existsSync, readdirSync } = require('node:fs');
const { dirname, join } = require('node:path');
const ast = require('tsrs/ast');
const { createFileSystemLayer } = require('tsrs/fs');
const { API } = require('tsrs/sync');

/** The configs to try first: the one that owns the sources, then the specs. */
const CONFIG_ORDER = [
  'tsconfig.app.json',
  'tsconfig.lib.json',
  'tsconfig.spec.json',
  'tsconfig.json',
];
const rank = (name) => {
  const index = CONFIG_ORDER.indexOf(name);
  return index === -1 ? CONFIG_ORDER.length : index;
};

/** directory -> the tsconfigs of its nearest ancestor that has any. */
const configsByDirectory = new Map();

function configsOf(directory) {
  const known = configsByDirectory.get(directory);
  if (known) return known;
  const own = existsSync(directory)
    ? readdirSync(directory)
        .filter((name) => /^tsconfig(\..+)?\.json$/.test(name))
        .sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1))
        .map((name) => join(directory, name))
    : [];
  const parent = dirname(directory);
  const configs =
    own.length > 0 || parent === directory ? own : configsOf(parent);
  configsByDirectory.set(directory, configs);
  return configs;
}

let api;
/** tsconfig path -> its latest snapshot and project. */
const opened = new Map();

function openProject(config) {
  let entry = opened.get(config);
  if (!entry) {
    api ??= new API({ cwd: dirname(config) });
    const snapshot = api.createSnapshot({ openProjects: [config] });
    entry = { snapshot, project: snapshot.getProjects()[0] };
    opened.set(config, entry);
  }
  return entry;
}

const withoutBom = (text) => text.replace(/^\uFEFF/, '');

/** The project that holds `file`, reading `text` as its content. */
function locate(file, text) {
  for (const config of configsOf(dirname(file))) {
    const entry = openProject(config);
    let sourceFile = entry.project?.program.getSourceFile(file);
    if (!sourceFile) continue;
    if (withoutBom(sourceFile.text) !== withoutBom(text)) {
      // An editor lints what is typed, not what is saved.
      const previous = entry.snapshot;
      entry.snapshot = previous.update({
        fileSystem: createFileSystemLayer([[file, text]]),
        fileNotifications: { changed: [file] },
        ensurePrograms: true,
      });
      entry.project = entry.snapshot.getProjects()[0];
      previous.dispose();
      sourceFile = entry.project.program.getSourceFile(file);
    }
    return { project: entry.project, sourceFile };
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// The types, symbols and signatures of `tsrs`, spelled as TypeScript does.
// ---------------------------------------------------------------------------

const RAW = Symbol('tsrs object');
const facades = new WeakMap();

const isObject = (value) => typeof value === 'object' && value !== null;
const isType = (value) => typeof value.isUnionType === 'function';
const isSymbol = (value) => 'escapedName' in value && 'checkFlags' in value;
const isSignature = (value) => typeof value.getReturnType === 'function';
const raw = (value) => (isObject(value) && value[RAW]) || value;

const TYPE_MEMBERS = {
  isUnion: (type) => () => type.isUnionType(),
  isIntersection: (type) => () => type.isIntersectionType(),
  isStringLiteral: (type) => () => type.isStringLiteralType(),
  types: (type) =>
    type.isUnionType() || type.isIntersectionType()
      ? type.getTypes()
      : undefined,
  symbol: (type) => type.getSymbol(),
  aliasSymbol: (type) => type.getAliasSymbol(),
  aliasTypeArguments: (type) => type.getAliasTypeArguments(),
  typeArguments: (type, project) =>
    type.isTypeReference() ? project.checker.getTypeArguments(type) : undefined,
};

const declarationsOf = (symbol, project) =>
  symbol.declarations.map((handle) => handle.resolve(project)).filter(Boolean);

const SYMBOL_MEMBERS = {
  getName: (symbol) => () => symbol.name,
  declarations: declarationsOf,
  getDeclarations: (symbol, project) => () => declarationsOf(symbol, project),
  valueDeclaration: (symbol, project) =>
    symbol.valueDeclaration?.resolve(project),
};

const CHECKER_MEMBERS = {
  // `tsrs` only accepts a type reference here; TypeScript answers no argument.
  getTypeArguments: (checker) => (type) =>
    type.isTypeReference() ? checker.getTypeArguments(type) : [],
  getStringIndexType: () => (type) => type.getStringIndexType(),
};

/** `target` seen through `members` first, its results wrapped in turn. */
function facade(target, members, project) {
  return new Proxy(
    {},
    {
      get(_, key) {
        if (key === RAW) return target;
        const value = Object.hasOwn(members, key)
          ? members[key](target, project)
          : target[key];
        return typeof value === 'function'
          ? (...args) => wrap(value.apply(target, args.map(raw)), project)
          : wrap(value, project);
      },
      has: (_, key) => Object.hasOwn(members, key) || key in target,
    },
  );
}

function wrap(value, project) {
  if (Array.isArray(value)) return value.map((item) => wrap(item, project));
  if (!isObject(value)) return value;
  const members = isType(value)
    ? TYPE_MEMBERS
    : isSymbol(value)
      ? SYMBOL_MEMBERS
      : isSignature(value)
        ? {}
        : undefined;
  if (!members) return value;
  // One facade per object: the rules compare symbols by identity.
  let known = facades.get(value);
  if (!known) {
    known = facade(value, members, project);
    facades.set(value, known);
  }
  return known;
}

// ---------------------------------------------------------------------------
// The services themselves.
// ---------------------------------------------------------------------------

/** The outermost compiler node that covers exactly the range of `node`. */
function toCompilerNode(sourceFile, node) {
  // `{ load() {} }`: TypeScript has one node for the method, key included,
  // where the lint tree has a function inside a property.
  const isMethodBody =
    node.type === 'FunctionExpression' &&
    node.parent?.value === node &&
    (node.parent.type === 'MethodDefinition' ||
      (node.parent.type === 'Property' &&
        (node.parent.method || node.parent.kind !== 'init')));
  const located = isMethodBody ? node.parent : node;
  const [start, end] = located.range ?? [located.start, located.end];
  let candidate = ast.getTokenAtPosition(sourceFile, start);
  let found;
  while (
    candidate &&
    candidate.end <= end &&
    candidate.getStart(sourceFile) >= start
  ) {
    if (candidate.end === end) found = candidate;
    candidate = candidate.parent;
  }
  return found;
}

/**
 * What typescript-eslint exposes as `parserServices`, reduced to what the rules
 * read. Empty when no tsconfig holds the file: a rule then says it lacks types.
 */
function typeServices(file, text) {
  const located = locate(file, text);
  if (!located) return {};
  const { project, sourceFile } = located;
  const checker = facade(project.checker, CHECKER_MEMBERS, project);
  const get = (node) => node && toCompilerNode(sourceFile, node);
  return {
    program: { getTypeChecker: () => checker },
    esTreeNodeToTSNodeMap: { get, has: (node) => Boolean(get(node)) },
  };
}

/** `target` with some of its properties replaced; it may be frozen. */
function override(target, properties) {
  return new Proxy(
    {},
    {
      get(_, key) {
        if (Object.hasOwn(properties, key)) return properties[key];
        const value = target[key];
        return typeof value === 'function' ? value.bind(target) : value;
      },
      has: (_, key) => Object.hasOwn(properties, key) || key in target,
    },
  );
}

/** The same rule, whose context answers `sourceCode.parserServices`. */
function withTypes(rule) {
  return {
    ...rule,
    create(context) {
      let services;
      const sourceCode = override(context.sourceCode, {
        get parserServices() {
          return (services ??= typeServices(
            context.filename,
            context.sourceCode.text,
          ));
        },
      });
      return rule.create(override(context, { sourceCode }));
    },
  };
}

module.exports = { typeServices, withTypes };
