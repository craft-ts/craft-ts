/**
 * May an evaluated style module be shipped to the browser as plain values?
 * The whole module or nothing, decided in three independent parts:
 *
 * 1. {@link prebuildValues} reads the exports — no disk, no Vite;
 * 2. {@link analyzeSheetSource} reads one syntax tree against a list of what is
 *    **allowed**: the value computed in Node must be the one the browser would
 *    have computed, so anything unknown is a refusal;
 * 3. {@link checkSheetSources} applies the second part to every module a sheet
 *    reaches.
 *
 * The source check guards against a sheet that depends on where it runs by
 * accident, not against one written to get past it.
 */

/** The exports of one evaluated style module. */
export interface SheetExports {
  readonly file: string;
  readonly exports: Readonly<Record<string, unknown>>;
}

export type ValueResult =
  | { readonly code: string }
  | { readonly refusals: readonly string[] };

export type PrebuildResult =
  | { readonly code: string }
  | {
      readonly refusals: readonly string[];
      /**
       * `values`: the source is safe, the module only has something JSON cannot
       * carry — it may be marked free of side effects. `source`: it keeps the
       * marking it had.
       */
      readonly cause: 'values' | 'source';
    };

// ─── Values ──────────────────────────────────────────────────────────────────

interface Reach {
  readonly file: string;
  readonly name: string;
}

/** A plain object or array, whichever realm built it. */
const hasPlainPrototype = (value: object): boolean => {
  const prototype: unknown = Object.getPrototypeOf(value);
  if (Array.isArray(value)) return Array.isArray(prototype);
  return (
    typeof prototype === 'object' &&
    prototype !== null &&
    Object.getPrototypeOf(prototype) === null &&
    Object.hasOwn(prototype, 'hasOwnProperty')
  );
};

const isArrayIndex = (key: string, length: number): boolean =>
  /^(?:0|[1-9]\d*)$/.test(key) && Number(key) < length;

/** Notes why `root` would not survive JSON, and every object it reaches. */
const inspectValue = (
  root: unknown,
  at: Reach,
  reached: Map<object, Reach[]>,
  refuse: (reason: string) => void,
): void => {
  const stack = new Set<object>();
  const visit = (value: unknown, path: string): void => {
    const where = path === '' ? '' : ` at ${path}`;
    const no = (what: string): void =>
      refuse(`export '${at.name}' holds ${what}${where}`);
    if (value === null) return;
    if (typeof value === 'string' || typeof value === 'boolean') return;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) no(`${value}`);
      else if (Object.is(value, -0)) no('-0');
      return;
    }
    if (value === undefined) return no('undefined');
    if (typeof value !== 'object') return no(`a ${typeof value}`);
    if (stack.has(value)) return no('a cycle');
    const reaches = reached.get(value);
    if (reaches) {
      reaches.push(at);
      return;
    }
    reached.set(value, [at]);
    if (!hasPlainPrototype(value)) no('an object with a special prototype');
    if (!Object.isExtensible(value)) no('a frozen or sealed object');
    if (Object.getOwnPropertySymbols(value).length > 0) no('a symbol key');
    stack.add(value);
    let indexes = 0;
    for (const key of Object.getOwnPropertyNames(value)) {
      if (Array.isArray(value)) {
        if (key === 'length') continue;
        if (isArrayIndex(key, value.length)) indexes += 1;
        else no(`an array with an extra property '${key}'`);
      }
      const property = Object.getOwnPropertyDescriptor(value, key);
      if (!property) continue;
      if (key === '__proto__') no(`a '__proto__' key`);
      if (property.get || property.set) {
        no(`an accessor '${key}'`);
        continue;
      }
      if (!property.enumerable) no(`a hidden property '${key}'`);
      if (!property.writable || !property.configurable) {
        no(`a read-only property '${key}'`);
      }
      visit(property.value, `${path}.${key}`);
    }
    if (Array.isArray(value) && indexes !== value.length) no('a sparse array');
    stack.delete(value);
  };
  visit(root, '');
};

const RESERVED = new Set(
  'arguments await break case catch class const continue debugger default delete do else enum eval export extends false finally for function if implements import in instanceof interface let new null package private protected public return static super switch this throw true try typeof var void while with yield'.split(
    ' ',
  ),
);

/** The module served in place of a sheet: its exports, written out. */
const serialize = (exports: Readonly<Record<string, unknown>>): string => {
  const names = Object.keys(exports).sort();
  let helper = '__craft';
  while (names.some((name) => name.startsWith(helper))) helper += '_';
  const lines = names.map((name, index) => {
    const value = JSON.stringify(exports[name]);
    if (name === 'default') return `export default ${value};`;
    if (/^[A-Za-z_$][\w$]*$/.test(name) && !RESERVED.has(name)) {
      return `export const ${name} = ${value};`;
    }
    const local = `${helper}${index}`;
    return `const ${local} = ${value};\nexport { ${local} as ${JSON.stringify(name)} };`;
  });
  return `${lines.join('\n') || 'export {};'}\n`;
};

/**
 * One result per file. An object reached twice — by two exports, by two sheets,
 * or twice inside one export — refuses everyone who reaches it: JSON would make
 * two objects of it.
 */
export const prebuildValues = (
  sheets: readonly SheetExports[],
): ReadonlyMap<string, ValueResult> => {
  const reached = new Map<object, Reach[]>();
  const refusals = new Map<string, Set<string>>();
  const sorted = [...sheets].sort((a, b) => (a.file < b.file ? -1 : 1));
  for (const { file, exports } of sorted) {
    const found = new Set<string>();
    refusals.set(file, found);
    for (const name of Object.keys(exports).sort()) {
      inspectValue(exports[name], { file, name }, reached, (reason) =>
        found.add(reason),
      );
    }
  }
  for (const reaches of reached.values()) {
    if (reaches.length < 2) continue;
    reaches.forEach(({ file, name }, index) => {
      const other = reaches[index === 0 ? 1 : 0];
      if (!other) return;
      const same = other.file === file && other.name === name;
      const owner = other.file === file ? '' : ` of ${other.file}`;
      refusals
        .get(file)
        ?.add(
          same
            ? `export '${name}' reaches the same object twice`
            : `export '${name}' shares an object with export '${other.name}'${owner}`,
        );
    });
  }
  return new Map(
    sorted.map(({ file, exports }) => {
      const found = [...(refusals.get(file) ?? [])];
      return [
        file,
        found.length > 0 ? { refusals: found } : { code: serialize(exports) },
      ];
    }),
  );
};

// ─── Changes from outside ─────────────────────────────────────────────────────

type Content = readonly unknown[];

/**
 * What an object holds: its own properties, and the content of a Map or Set.
 * Undefined with an accessor: it is never called, so nothing is known of it.
 */
const contentOf = (value: object): Content | undefined => {
  const content: unknown[] = [];
  for (const key of Reflect.ownKeys(value)) {
    const property = Object.getOwnPropertyDescriptor(value, key);
    if (!property || !('value' in property)) return undefined;
    content.push(key, property.value);
  }
  if (value instanceof Map) for (const pair of value) content.push(...pair);
  if (value instanceof Set) content.push(...value);
  return content;
};

const sameContent = (before: Content, after: Content | undefined): boolean =>
  after?.length === before.length &&
  before.every((value, index) => Object.is(value, after[index]));

/**
 * Remembers everything the exports of a module reach, by identity, and tells
 * later why they cannot be trusted, if so. Nothing is frozen: a module that
 * changes another keeps working, and is only refused.
 */
export const watchExports = (
  exports: Readonly<Record<string, unknown>>,
): (() => string | undefined) => {
  const entries = (): Content =>
    Object.keys(exports).flatMap((name) => [name, exports[name]]);
  const first = entries();
  const before = new Map<object, Content>();
  const pending = [...first];
  while (pending.length > 0) {
    const value = pending.pop();
    if (typeof value !== 'object' && typeof value !== 'function') continue;
    if (value === null || before.has(value)) continue;
    const content = contentOf(value);
    if (!content) return () => 'hold an accessor, which is not compared';
    before.set(value, content);
    for (const inner of content) pending.push(inner);
  }
  return () =>
    sameContent(first, entries()) &&
    [...before].every(([value, content]) =>
      sameContent(content, contentOf(value)),
    )
      ? undefined
      : 'are changed by another module';
};

// ─── Source ──────────────────────────────────────────────────────────────────

export interface ModuleImport {
  readonly specifier: string;
  readonly line: number;
  /** What it takes from there, by its name there; `*` for all of it. */
  readonly names: readonly string[];
}

export interface SourceAnalysis {
  readonly refusals: readonly string[];
  /** The value imports and re-exports; type-only ones are left out. */
  readonly imports: readonly ModuleImport[];
}

/** The only names a sheet may read without declaring or importing them. */
const ALLOWED_GLOBALS = new Set([
  'undefined',
  'NaN',
  'Infinity',
  'Object',
  'Array',
  'String',
  'Number',
  'Boolean',
  'JSON',
  'Math',
  'Set',
  'Map',
  'parseInt',
  'parseFloat',
  'isNaN',
  'isFinite',
  'encodeURIComponent',
]);

const OBJECT_MUTATORS = new Set([
  'assign',
  'defineProperty',
  'defineProperties',
  'setPrototypeOf',
  'freeze',
  'seal',
  'preventExtensions',
]);

const isLocaleName = (name: string): boolean =>
  name.startsWith('toLocale') ||
  name === 'localeCompare' ||
  name === 'constructor';

interface Node {
  readonly type: string;
  readonly [key: string]: unknown;
}

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' &&
  value !== null &&
  'type' in value &&
  typeof value.type === 'string';

const childOf = (node: Node, key: string): Node | undefined => {
  const value = node[key];
  return isNode(value) ? value : undefined;
};

const childrenOf = (node: Node, key: string): readonly Node[] => {
  const value = node[key];
  return Array.isArray(value) ? value.filter(isNode) : [];
};

const textOf = (node: Node | undefined): string | undefined => {
  const text = node?.['name'] ?? node?.['value'];
  return typeof text === 'string' ? text : undefined;
};

/** Parentheses, type assertions and `?.` change nothing to what is reached. */
const WRAPPERS = new Set([
  'ParenthesizedExpression',
  'ChainExpression',
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSTypeAssertion',
  'TSInstantiationExpression',
]);

const unwrap = (node: Node): Node => {
  const inner = WRAPPERS.has(node.type)
    ? childOf(node, 'expression')
    : undefined;
  return inner ? unwrap(inner) : node;
};

interface Scope {
  readonly names: Map<string, 'local' | 'import'>;
  readonly parent?: Scope;
}

const scopeIn = (parent?: Scope): Scope => ({ names: new Map(), parent });

const bindingOf = (
  scope: Scope,
  name: string,
): 'local' | 'import' | undefined =>
  scope.names.get(name) ??
  (scope.parent ? bindingOf(scope.parent, name) : undefined);

const patternNames = (pattern: Node | undefined): readonly string[] => {
  if (!pattern) return [];
  switch (pattern.type) {
    case 'Identifier':
      return [textOf(pattern) ?? ''];
    case 'ObjectPattern':
      return childrenOf(pattern, 'properties').flatMap((property) =>
        patternNames(
          childOf(
            property,
            property.type === 'RestElement' ? 'argument' : 'value',
          ),
        ),
      );
    case 'ArrayPattern':
      return childrenOf(pattern, 'elements').flatMap(patternNames);
    case 'AssignmentPattern':
      return patternNames(childOf(pattern, 'left'));
    case 'RestElement':
      return patternNames(childOf(pattern, 'argument'));
    default:
      return [];
  }
};

const declare = (scope: Scope, names: readonly string[]): void => {
  for (const name of names) scope.names.set(name, 'local');
};

/** An import or re-export that leaves nothing behind once types are erased. */
const isTypeOnly = (node: Node, kind: 'importKind' | 'exportKind'): boolean => {
  if (node[kind] === 'type') return true;
  const specifiers = childrenOf(node, 'specifiers');
  return (
    specifiers.length > 0 &&
    specifiers.every((specifier) => specifier[kind] === 'type')
  );
};

const namesTaken = (
  node: Node,
  kind: 'importKind' | 'exportKind',
): readonly string[] =>
  childrenOf(node, 'specifiers')
    .filter((specifier) => specifier[kind] !== 'type')
    .map((specifier) => {
      if (specifier.type === 'ImportNamespaceSpecifier') return '*';
      if (specifier.type === 'ImportDefaultSpecifier') return 'default';
      const name = kind === 'importKind' ? 'imported' : 'local';
      return textOf(childOf(specifier, name)) ?? '*';
    });

/** `let`, `const`, classes, functions, enums and imports of a statement list. */
const declareLexical = (scope: Scope, statements: readonly Node[]): void => {
  for (const statement of statements) {
    const node = statement.type.startsWith('Export')
      ? childOf(statement, 'declaration')
      : statement;
    // `declare const x` creates no binding: `x` stays whatever the host has.
    if (!node || node['declare'] === true) continue;
    switch (node.type) {
      case 'VariableDeclaration':
        if (node['kind'] === 'var') break;
        for (const declarator of childrenOf(node, 'declarations')) {
          declare(scope, patternNames(childOf(declarator, 'id')));
        }
        break;
      case 'FunctionDeclaration':
      case 'ClassDeclaration':
      case 'TSEnumDeclaration':
        declare(scope, patternNames(childOf(node, 'id')));
        break;
      case 'ImportDeclaration':
        if (node['importKind'] === 'type') break;
        for (const specifier of childrenOf(node, 'specifiers')) {
          if (specifier['importKind'] === 'type') continue;
          const name = textOf(childOf(specifier, 'local'));
          if (name) scope.names.set(name, 'import');
        }
        break;
    }
  }
};

/** `var` climbs through every block up to its function. */
const declareVars = (scope: Scope, node: Node): void => {
  if (/Function|Class|StaticBlock/.test(node.type)) return;
  if (node.type === 'VariableDeclaration' && node['declare'] !== true) {
    if (node['kind'] === 'var') {
      for (const declarator of childrenOf(node, 'declarations')) {
        declare(scope, patternNames(childOf(declarator, 'id')));
      }
    }
  }
  for (const value of Object.values(node)) {
    for (const child of Array.isArray(value) ? value : [value]) {
      if (isNode(child)) declareVars(scope, child);
    }
  }
};

/**
 * What one module reads and imports. `program` is the tree `parseSync` of Vite
 * gives for `code`; a node type this walk does not name is refused.
 */
export const analyzeSheetSource = (
  code: string,
  program: unknown,
): SourceAnalysis => {
  const refusals = new Set<string>();
  const imports: ModuleImport[] = [];
  const typeNames = new Set<string>();
  const moduleScope = scopeIn();

  const lineOf = (node: Node): number => {
    const start = node['start'];
    return code.slice(0, typeof start === 'number' ? start : 0).split('\n')
      .length;
  };
  const refuse = (node: Node, what: string): void => {
    refusals.add(`${what} (line ${lineOf(node)})`);
  };

  const checkName = (node: Node, name: string | undefined): void => {
    if (name !== undefined && isLocaleName(name)) {
      refuse(node, `uses '${name}'`);
    }
  };

  const reference = (node: Node, scope: Scope): void => {
    const name = textOf(node) ?? '';
    if (bindingOf(scope, name)) return;
    if (!ALLOWED_GLOBALS.has(name)) {
      refuse(node, `uses '${name}', which is not allowed at build time`);
    } else if (name === 'Math') {
      refuse(node, `uses 'Math' other than as 'Math.name'`);
    }
  };

  /** Writing outside the module is an effect the served values would lose. */
  const write = (target: Node, scope: Scope): void => {
    let root = unwrap(target);
    while (root.type === 'MemberExpression') {
      const object = childOf(root, 'object');
      if (!object) break;
      root = unwrap(object);
    }
    if (root.type !== 'Identifier') {
      refuse(target, 'writes to a value it cannot trace');
    } else if (bindingOf(scope, textOf(root) ?? '') !== 'local') {
      refuse(target, `writes to '${textOf(root)}', which it did not declare`);
    }
  };

  const all = (nodes: readonly Node[], scope: Scope, inner: boolean): void => {
    for (const node of nodes) visit(node, scope, inner);
  };
  const some = (
    node: Node,
    keys: readonly string[],
    scope: Scope,
    inner: boolean,
  ): void => {
    for (const key of keys) {
      all(childrenOf(node, key), scope, inner);
      const child = childOf(node, key);
      if (child) visit(child, scope, inner);
    }
  };
  const block = (
    statements: readonly Node[],
    parent: Scope,
    inner: boolean,
  ): void => {
    const scope = scopeIn(parent);
    declareLexical(scope, statements);
    all(statements, scope, inner);
  };

  const pattern = (
    node: Node,
    scope: Scope,
    inner: boolean,
    assigns: boolean,
  ): void => {
    const next = (key: string): void => {
      const child = childOf(node, key);
      if (child) pattern(child, scope, inner, assigns);
    };
    switch (node.type) {
      case 'Identifier':
        if (assigns) {
          reference(node, scope);
          write(node, scope);
        }
        return;
      case 'ObjectPattern':
        for (const property of childrenOf(node, 'properties')) {
          if (property.type === 'RestElement') {
            pattern(property, scope, inner, assigns);
            continue;
          }
          const key = childOf(property, 'key');
          if (key && property['computed']) visit(key, scope, inner);
          else checkName(property, textOf(key));
          const value = childOf(property, 'value');
          if (value) pattern(value, scope, inner, assigns);
        }
        return;
      case 'ArrayPattern':
        for (const element of childrenOf(node, 'elements')) {
          pattern(element, scope, inner, assigns);
        }
        return;
      case 'AssignmentPattern':
        some(node, ['right'], scope, inner);
        return next('left');
      case 'RestElement':
        return next('argument');
      case 'MemberExpression':
        write(node, scope);
        return visit(node, scope, inner);
      default:
        if (assigns && WRAPPERS.has(node.type)) return next('expression');
        refuse(node, `uses syntax this check does not know (${node.type})`);
    }
  };

  const func = (node: Node, parent: Scope): void => {
    const outer = scopeIn(parent);
    if (node.type === 'FunctionExpression') {
      declare(outer, patternNames(childOf(node, 'id')));
    }
    // A default value of a parameter cannot see what the body declares.
    const params = childrenOf(node, 'params').filter(
      (param) => textOf(param) !== 'this',
    );
    declare(outer, params.flatMap(patternNames));
    for (const param of params) pattern(param, outer, true, false);
    const body = childOf(node, 'body');
    if (!body) return;
    if (body.type !== 'BlockStatement') return visit(body, outer, true);
    const scope = scopeIn(outer);
    declareVars(scope, body);
    const statements = childrenOf(body, 'body');
    declareLexical(scope, statements);
    all(statements, scope, true);
  };

  const classLike = (node: Node, parent: Scope, inner: boolean): void => {
    const scope = scopeIn(parent);
    declare(scope, patternNames(childOf(node, 'id')));
    if (childrenOf(node, 'decorators').length > 0) {
      refuse(node, 'uses a decorator');
    }
    some(node, ['superClass'], scope, inner);
    const body = childOf(node, 'body');
    for (const member of body ? childrenOf(body, 'body') : []) {
      if (member.type === 'StaticBlock') {
        const block = scopeIn(scope);
        declareVars(block, { ...member, type: 'BlockStatement' });
        declareLexical(block, childrenOf(member, 'body'));
        all(childrenOf(member, 'body'), block, inner);
        continue;
      }
      if (
        member.type !== 'MethodDefinition' &&
        member.type !== 'PropertyDefinition'
      ) {
        refuse(member, `uses syntax this check does not know (${member.type})`);
        continue;
      }
      if (member['declare'] === true) continue;
      if (childrenOf(member, 'decorators').length > 0) {
        refuse(member, 'uses a decorator');
      }
      const key = childOf(member, 'key');
      if (key && member['computed']) visit(key, scope, inner);
      else if (member['kind'] !== 'constructor') checkName(member, textOf(key));
      some(member, ['value'], scope, true);
    }
  };

  const member = (node: Node, scope: Scope, inner: boolean): void => {
    const object = childOf(node, 'object');
    const property = childOf(node, 'property');
    if (!object || !property) return;
    const computed = node['computed'] === true;
    const name =
      !computed || property.type === 'Literal' ? textOf(property) : undefined;
    checkName(node, name);
    if (name === 'prototype' || name === '__proto__') {
      refuse(node, `uses '${name}'`);
    }
    if (computed) visit(property, scope, inner);
    if (
      !computed &&
      object.type === 'Identifier' &&
      textOf(object) === 'Math' &&
      !bindingOf(scope, 'Math')
    ) {
      if (name === 'random') refuse(node, `uses 'Math.random'`);
      return;
    }
    visit(object, scope, inner);
  };

  const call = (node: Node, scope: Scope, inner: boolean): void => {
    some(node, ['callee', 'arguments'], scope, inner);
    const callee = childOf(node, 'callee');
    if (!callee) return;
    const target = unwrap(callee);
    if (target.type !== 'MemberExpression') return;
    const object = childOf(target, 'object');
    const method = textOf(childOf(target, 'property'));
    const [first] = childrenOf(node, 'arguments');
    if (
      !first ||
      !object ||
      textOf(object) !== 'Object' ||
      bindingOf(scope, 'Object') ||
      !OBJECT_MUTATORS.has(method ?? '')
    ) {
      return;
    }
    const value = unwrap(first);
    if (value.type !== 'ObjectExpression' && value.type !== 'ArrayExpression') {
      write(value, scope);
    }
  };

  const reexport = (node: Node): boolean => {
    const source = childOf(node, 'source');
    if (!source) return false;
    if (!isTypeOnly(node, 'exportKind')) {
      imports.push({
        specifier: textOf(source) ?? '',
        line: lineOf(node),
        names:
          node.type === 'ExportAllDeclaration'
            ? ['*']
            : namesTaken(node, 'exportKind'),
      });
    }
    return true;
  };

  function visit(node: Node, scope: Scope, inner: boolean): void {
    const next = (...keys: string[]): void => some(node, keys, scope, inner);
    switch (node.type) {
      case 'Identifier':
        return reference(node, scope);
      case 'Literal': {
        const value = node['value'];
        if (typeof value === 'string') checkName(node, value);
        return;
      }
      case 'TemplateElement': {
        const value = node['value'];
        if (typeof value === 'object' && value && 'cooked' in value) {
          if (typeof value.cooked === 'string') checkName(node, value.cooked);
        }
        return;
      }
      case 'EmptyStatement':
      case 'BreakStatement':
      case 'ContinueStatement':
      case 'PrivateIdentifier':
      case 'TSDeclareFunction':
        return;
      case 'TSInterfaceDeclaration':
      case 'TSTypeAliasDeclaration':
        return;
      case 'ImportDeclaration': {
        if (isTypeOnly(node, 'importKind')) return;
        if (node['phase']) refuse(node, 'uses a phased import');
        const specifier = textOf(childOf(node, 'source')) ?? '';
        const names = namesTaken(node, 'importKind');
        imports.push({ specifier, line: lineOf(node), names });
        return;
      }
      case 'ExportAllDeclaration':
        reexport(node);
        return;
      case 'ExportNamedDeclaration': {
        if (reexport(node)) return;
        if (node['exportKind'] !== 'type') {
          for (const specifier of childrenOf(node, 'specifiers')) {
            const local = childOf(specifier, 'local');
            if (!local || specifier['exportKind'] === 'type') continue;
            if (!typeNames.has(textOf(local) ?? '')) reference(local, scope);
          }
        }
        return next('declaration');
      }
      case 'ExportDefaultDeclaration':
        return next('declaration');
      case 'VariableDeclaration': {
        if (node['declare'] === true) return;
        const kind = node['kind'];
        if (kind !== 'const' && kind !== 'let' && kind !== 'var') {
          refuse(node, `uses '${String(kind)}'`);
        }
        for (const declarator of childrenOf(node, 'declarations')) {
          const id = childOf(declarator, 'id');
          if (id) pattern(id, scope, inner, false);
          some(declarator, ['init'], scope, inner);
        }
        return;
      }
      case 'FunctionDeclaration':
        if (node['declare'] !== true) func(node, scope);
        return;
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        return func(node, scope);
      case 'ClassDeclaration':
      case 'ClassExpression':
        if (node['declare'] !== true) classLike(node, scope, inner);
        return;
      case 'TSEnumDeclaration': {
        if (node['declare'] === true) return;
        const body = childOf(node, 'body');
        const members = body ? childrenOf(body, 'members') : [];
        const own = scopeIn(scope);
        declare(
          own,
          members.map((entry) => textOf(childOf(entry, 'id')) ?? ''),
        );
        for (const entry of members) {
          checkName(entry, textOf(childOf(entry, 'id')));
          some(entry, ['initializer'], own, inner);
        }
        return;
      }
      case 'BlockStatement':
        return block(childrenOf(node, 'body'), scope, inner);
      case 'ForStatement':
      case 'ForInStatement':
      case 'ForOfStatement': {
        if (node['await'] && !inner) refuse(node, 'uses a top-level await');
        const loop = scopeIn(scope);
        const head = childOf(node, 'init') ?? childOf(node, 'left');
        if (head) declareLexical(loop, [head]);
        const left = childOf(node, 'left');
        if (left) {
          if (left.type === 'VariableDeclaration') visit(left, loop, inner);
          else pattern(left, loop, inner, true);
        }
        return some(
          node,
          ['init', 'test', 'update', 'right', 'body'],
          loop,
          inner,
        );
      }
      case 'SwitchStatement': {
        next('discriminant');
        const cases = childrenOf(node, 'cases');
        const own = scopeIn(scope);
        declareLexical(
          own,
          cases.flatMap((entry) => childrenOf(entry, 'consequent')),
        );
        for (const entry of cases) {
          some(entry, ['test', 'consequent'], own, inner);
        }
        return;
      }
      case 'TryStatement': {
        next('block', 'finalizer');
        const handler = childOf(node, 'handler');
        if (!handler) return;
        const own = scopeIn(scope);
        const param = childOf(handler, 'param');
        declare(own, patternNames(param));
        if (param) pattern(param, own, inner, false);
        return some(handler, ['body'], own, inner);
      }
      case 'ExpressionStatement':
        return next('expression');
      case 'ReturnStatement':
      case 'ThrowStatement':
      case 'SpreadElement':
      case 'YieldExpression':
        return next('argument');
      case 'IfStatement':
      case 'ConditionalExpression':
        return next('test', 'consequent', 'alternate');
      case 'WhileStatement':
      case 'DoWhileStatement':
        return next('test', 'body');
      case 'LabeledStatement':
        return next('body');
      case 'TemplateLiteral':
        return next('quasis', 'expressions');
      case 'TaggedTemplateExpression':
        return next('tag', 'quasi');
      case 'ArrayExpression':
        return next('elements');
      case 'ObjectExpression':
        return next('properties');
      case 'Property': {
        const key = childOf(node, 'key');
        if (key && node['computed']) visit(key, scope, inner);
        else checkName(node, textOf(key));
        return next('value');
      }
      case 'UnaryExpression': {
        const argument = childOf(node, 'argument');
        if (argument && node['operator'] === 'delete') write(argument, scope);
        return next('argument');
      }
      case 'UpdateExpression': {
        const argument = childOf(node, 'argument');
        if (argument) write(argument, scope);
        return next('argument');
      }
      case 'BinaryExpression':
      case 'LogicalExpression':
        return next('left', 'right');
      case 'AssignmentExpression': {
        const left = childOf(node, 'left');
        if (left) pattern(left, scope, inner, true);
        return next('right');
      }
      case 'CallExpression':
      case 'NewExpression':
        return call(node, scope, inner);
      case 'SequenceExpression':
        return next('expressions');
      case 'MemberExpression':
        return member(node, scope, inner);
      case 'AwaitExpression':
        if (!inner) refuse(node, 'uses a top-level await');
        return next('argument');
      case 'ImportExpression':
        return refuse(node, `uses 'import()'`);
      case 'MetaProperty':
        return refuse(
          node,
          `uses '${textOf(childOf(node, 'meta'))}.${textOf(childOf(node, 'property'))}'`,
        );
      case 'ThisExpression':
        return refuse(node, `uses 'this'`);
      default:
        if (WRAPPERS.has(node.type)) return next('expression');
        refuse(node, `uses syntax this check does not know (${node.type})`);
    }
  }

  if (!isNode(program) || program.type !== 'Program') {
    return { refusals: ['has no syntax tree'], imports };
  }
  const statements = childrenOf(program, 'body');
  for (const statement of statements) {
    const node = childOf(statement, 'declaration') ?? statement;
    if (/^TS(?:Interface|TypeAlias)Declaration$/.test(node.type)) {
      typeNames.add(textOf(childOf(node, 'id')) ?? '');
    }
    if (node.type === 'ImportDeclaration') {
      const whole = node['importKind'] === 'type';
      for (const specifier of childrenOf(node, 'specifiers')) {
        if (whole || specifier['importKind'] === 'type') {
          typeNames.add(textOf(childOf(specifier, 'local')) ?? '');
        }
      }
    }
  }
  declareVars(moduleScope, program);
  declareLexical(moduleScope, statements);
  all(statements, moduleScope, false);
  return { refusals: [...refusals], imports };
};

// ─── Imports ─────────────────────────────────────────────────────────────────

/** How modules are found and read — the plugin's resolver, or a test's map. */
export interface SheetModuleHost {
  resolve(specifier: string, importer: string): Promise<string | undefined>;
  read(id: string): Promise<string>;
}

export interface SheetSourceOptions {
  /** File suffixes of a style module. */
  readonly suffixes?: readonly string[];
  /** Why the exports of a module cannot be trusted, see `watchExports`. */
  readonly unstable?: ReadonlyMap<string, string>;
}

/** The engine itself: its registration is the one effect a sheet may have. */
const STYLE_PACKAGE = '@craft-ts/style';

/**
 * What reads or empties the engine's registry: its answer depends on which
 * sheets were evaluated before, and the build evaluates all of them. `*` would
 * hand these out unseen.
 */
const REGISTRY_ACCESS = /^(?:\*|classKeyOf|ɵ.*|(?:registered|reset)[A-Z].*)$/;

interface CheckedModule {
  readonly refusals: readonly string[];
  readonly dependencies: readonly string[];
}

/**
 * The reasons each sheet is refused for its source, its own and those of every
 * module it reaches, directly or not. An accepted sheet gets an empty list.
 */
export const checkSheetSources = async (
  files: readonly string[],
  host: SheetModuleHost,
  {
    suffixes = ['.style.ts', '.style.js'],
    unstable = new Map<string, string>(),
  }: SheetSourceOptions = {},
): Promise<ReadonlyMap<string, readonly string[]>> => {
  const { parseSync } = await import('vite');
  const checked = new Map<string, CheckedModule>();

  const analyze = async (id: string): Promise<CheckedModule> => {
    let code: string;
    try {
      code = await host.read(id);
    } catch {
      return { refusals: ['cannot be read'], dependencies: [] };
    }
    const parsed = parseSync(id, code, { sourceType: 'module' });
    if (parsed.errors.length > 0) {
      return { refusals: ['cannot be parsed'], dependencies: [] };
    }
    const { refusals, imports } = analyzeSheetSource(code, parsed.program);
    const found = [...refusals];
    const dependencies: string[] = [];
    for (const { specifier, line, names } of imports) {
      if (specifier === STYLE_PACKAGE) {
        for (const name of names) {
          if (!REGISTRY_ACCESS.test(name)) continue;
          found.push(
            `takes '${name}' from '${specifier}', which gives access to the style registry (line ${line})`,
          );
        }
        continue;
      }
      const target = await host.resolve(specifier, id);
      if (target === undefined) {
        found.push(`cannot resolve '${specifier}' (line ${line})`);
      } else if (
        !/\.[cm]?[jt]s$/.test(target) ||
        !(
          specifier.endsWith('/style') ||
          suffixes.some((suffix) => target.endsWith(suffix))
        )
      ) {
        found.push(
          `imports '${specifier}', which is neither a style module nor a '*/style' entry (line ${line})`,
        );
      } else {
        dependencies.push(target);
      }
    }
    return { refusals: found, dependencies };
  };

  const result = new Map<string, readonly string[]>();
  for (const file of files) {
    const refusals: string[] = [];
    // A `Set` visits what is added while it is walked, once: cycles end.
    const reached = new Set([file]);
    for (const id of reached) {
      let module = checked.get(id);
      if (!module) {
        module = await analyze(id);
        checked.set(id, module);
      }
      // Whoever reaches it may be the one that changed it: none can be served
      // as values, or the change would be lost, or made twice.
      const doubt = unstable.get(id);
      if (doubt) {
        refusals.push(
          `${id === file ? 'its exports' : `imports ${id}, whose exports`} ${doubt}`,
        );
      }
      for (const reason of module.refusals) {
        refusals.push(
          id === file ? reason : `imports refused module ${id}: ${reason}`,
        );
      }
      for (const dependency of module.dependencies) reached.add(dependency);
    }
    result.set(file, refusals);
  }
  // Only the engine is left: every sheet reaches it.
  const engine = [...unstable].filter(([id]) => !checked.has(id));
  if (engine.length === 0) return result;
  const reason = `the engine is not as it was: ${engine
    .map(([id, doubt]) => `the exports of ${id} ${doubt}`)
    .join('; ')}`;
  return new Map([...result].map(([file, all]) => [file, [...all, reason]]));
};

/** The three parts together: what to serve for each sheet, or why not. */
export const prebuildSheets = async (
  sheets: readonly SheetExports[],
  host: SheetModuleHost,
  options?: SheetSourceOptions,
): Promise<ReadonlyMap<string, PrebuildResult>> => {
  const values = prebuildValues(sheets);
  const sources = await checkSheetSources(
    sheets.map(({ file }) => file),
    host,
    options,
  );
  const results = new Map<string, PrebuildResult>();
  for (const [file, value] of values) {
    const source = sources.get(file) ?? ['was not checked'];
    const refused = 'refusals' in value ? value.refusals : [];
    if (source.length > 0) {
      results.set(file, {
        refusals: [...source, ...refused],
        cause: 'source',
      });
    } else if ('refusals' in value) {
      results.set(file, { refusals: value.refusals, cause: 'values' });
    } else {
      results.set(file, value);
    }
  }
  return results;
};
