/**
 * Shared knowledge about where Craft insertions are written.
 *
 * An insertion is a generator function of a primitive's context. Its API is
 * what it yields, exactly like a `craftService` factory:
 *
 * ```ts
 * state('counter', 0, function* ({ update, set }) {
 *   yield* craftMethod('increment', () => update((count) => count + 1));
 *   yield* on$(reset$, () => set(0)); // a listener: never exposed
 * });
 * ```
 */

const {
  NAMED_PRIMITIVE_NAME_ARG,
  isStringLiteral,
  isTopLevelYieldExposure,
  stringValue,
  unwrap,
} = require('./craft-service-exposure-utils.cjs');

/** Primitives taking insertions after their name and config arguments. */
const PRIMITIVES_WITH_INSERTIONS_FROM_INDEX = {
  state: 2,
  query: 2,
  mutation: 2,
  asyncProcess: 2,
  queryParams: 2,
  pathParams: 2,
  // `@craft-ts/effect` adapters forward their insertions to the core primitive.
  queryEffect: 2,
  mutationEffect: 2,
  asyncProcessEffect: 2,
  insertSelect: 1,
  insertSelectResource: 1,
  // Aliases of `insertSelectResource` scoped to a resource kind.
  insertQuerySelect: 1,
  insertMutationSelect: 1,
  insertAsyncProcessSelect: 1,
  insertSelectFormTree: 1,
  // `makeFormTreeInsert(hostName, needShape, insertion)`.
  makeFormTreeInsert: 2,
  insertSubFormField: 2,
  insertByIdentifierQuery: 0,
  insertForm: 0,
};

/** Composers whose every argument is an insertion member. */
const INSERTION_PIPES = new Set([
  'insertAsyncProcessPipe',
  'insertMutationPipe',
  'insertQueryParamsPipe',
  'insertQueryPipe',
  'insertStateMachinePipe',
  'insertStatePipe',
]);

/** A module that provides craft-ts: `@craft-ts/*` or a relative module. */
function isCraftModule(source) {
  return (
    typeof source === 'string' &&
    (source.startsWith('@craft-ts/') || source.startsWith('.'))
  );
}

// --- bindings ----------------------------------------------------------------
//
// A name is recognised by the binding it refers to AT THE CALL SITE, not by
// its text: `makeState(...)` is craft-ts' `state` only where `makeState` is
// the import `import { state as makeState } from '@craft-ts/core'` — not
// inside a function whose parameter `makeState` shadows it. The rules sharing
// these helpers get no `sourceCode`, so the lexical scopes are walked here.

const FUNCTION_TYPES = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
  'FunctionDeclaration',
  'TSDeclareFunction',
  'TSEmptyBodyFunctionExpression',
]);

const declaredByScope = new WeakMap();

/** Every identifier a binding pattern declares. */
function patternNames(pattern, names) {
  if (!pattern) return names;
  switch (pattern.type) {
    case 'Identifier':
      names.set(pattern.name, { kind: 'local', node: pattern });
      break;
    case 'ObjectPattern':
      for (const property of pattern.properties) {
        patternNames(
          property.type === 'RestElement' ? property.argument : property.value,
          names,
        );
      }
      break;
    case 'ArrayPattern':
      for (const element of pattern.elements) patternNames(element, names);
      break;
    case 'AssignmentPattern':
      patternNames(pattern.left, names);
      break;
    case 'RestElement':
      patternNames(pattern.argument, names);
      break;
    case 'TSParameterProperty':
      patternNames(pattern.parameter, names);
      break;
  }
  return names;
}

/** The names a statement declares in the block holding it (`var` aside). */
function lexicalDeclarations(statement, names) {
  let node = statement;
  if (
    (node?.type === 'ExportNamedDeclaration' ||
      node?.type === 'ExportDefaultDeclaration') &&
    node.declaration
  ) {
    node = node.declaration;
  }
  if (!node) return;
  if (node.type === 'VariableDeclaration' && node.kind !== 'var') {
    for (const declarator of node.declarations) patternNames(declarator.id, names);
  } else if (
    (node.type === 'FunctionDeclaration' ||
      node.type === 'TSDeclareFunction' ||
      node.type === 'ClassDeclaration' ||
      node.type === 'TSEnumDeclaration' ||
      node.type === 'TSModuleDeclaration') &&
    node.id?.type === 'Identifier'
  ) {
    names.set(node.id.name, { kind: 'local', node });
  } else if (node.type === 'ImportDeclaration' && node.importKind !== 'type') {
    for (const specifier of node.specifiers) {
      if (specifier.importKind === 'type') continue;
      names.set(specifier.local.name, {
        kind: 'import',
        source: node.source.value,
        namespace: specifier.type === 'ImportNamespaceSpecifier',
        imported:
          specifier.type === 'ImportSpecifier'
            ? specifier.imported.type === 'Identifier'
              ? specifier.imported.name
              : specifier.imported.value
            : specifier.type === 'ImportDefaultSpecifier'
              ? 'default'
              : undefined,
      });
    }
  }
}

/** The `var` declarations of a function or program body (hoisted). */
function hoistedVars(root, names) {
  const visit = (node) => {
    if (!node || typeof node.type !== 'string') return;
    if (FUNCTION_TYPES.has(node.type)) return;
    if (node.type === 'VariableDeclaration' && node.kind === 'var') {
      for (const declarator of node.declarations) {
        patternNames(declarator.id, names);
      }
    }
    for (const key of Object.keys(node)) {
      if (key === 'parent') continue;
      const child = node[key];
      if (Array.isArray(child)) child.forEach(visit);
      else if (child && typeof child.type === 'string') visit(child);
    }
  };
  visit(root);
}

/**
 * The names `node` declares for the code it contains, when it opens a scope:
 * name -> `{ kind: 'local' }` or `{ kind: 'import', source, imported,
 * namespace }`.
 */
function scopeDeclarations(node) {
  const cached = declaredByScope.get(node);
  if (cached) return cached;
  const names = new Map();
  switch (node.type) {
    case 'Program':
      hoistedVars(node, names);
      node.body.forEach((statement) => lexicalDeclarations(statement, names));
      break;
    case 'BlockStatement':
    case 'StaticBlock':
    case 'TSModuleBlock':
      node.body.forEach((statement) => lexicalDeclarations(statement, names));
      break;
    case 'SwitchStatement':
      for (const switchCase of node.cases) {
        switchCase.consequent.forEach((statement) =>
          lexicalDeclarations(statement, names),
        );
      }
      break;
    case 'ForStatement':
      lexicalDeclarations(node.init, names);
      break;
    case 'ForInStatement':
    case 'ForOfStatement':
      lexicalDeclarations(node.left, names);
      break;
    case 'CatchClause':
      patternNames(node.param, names);
      break;
    case 'ClassExpression':
      if (node.id) names.set(node.id.name, { kind: 'local', node });
      break;
    default:
      if (FUNCTION_TYPES.has(node.type)) {
        if (node.body) hoistedVars(node.body, names);
        for (const parameter of node.params ?? []) {
          for (const [name] of patternNames(parameter, new Map())) {
            names.set(name, { kind: 'parameter', node: parameter, fn: node });
          }
        }
        if (node.type === 'FunctionExpression' && node.id) {
          if (!names.has(node.id.name)) {
            names.set(node.id.name, { kind: 'local', node });
          }
        }
        if (node.type !== 'ArrowFunctionExpression' && !names.has('arguments')) {
          names.set('arguments', { kind: 'local', node });
        }
      }
  }
  declaredByScope.set(node, names);
  return names;
}

/**
 * What the identifier `identifier` refers to where it is written:
 * `{ kind: 'import', source, imported, namespace }` for an import,
 * `{ kind: 'parameter', fn }` for a parameter of the function `fn`,
 * `{ kind: 'local' }` for any other local declaration, and
 * `{ kind: 'unbound' }` when nothing in the file declares it (a global, or a
 * documentation snippet without imports).
 */
function resolveBinding(identifier) {
  const name = identifier.name;
  let child = identifier;
  let node = identifier.parent;
  while (node) {
    // A function's own scope covers its parameters and body, not its name
    // as seen from outside (a declaration binds it in the parent block).
    const declared = scopeDeclarations(node).get(name);
    if (declared && !(declared.node === node && child === node.id)) {
      return declared;
    }
    child = node;
    node = node.parent;
  }
  return { kind: 'unbound' };
}

/**
 * The craft-ts function `call` invokes, resolved through the binding of its
 * callee at the call site: the imported name of an import from `@craft-ts/*`
 * or a relative module (`makeState(...)` after `import { state as makeState }`
 * is `state`), the member of such a namespace import (`craft.state(...)`), or
 * the identifier itself when nothing declares it (a documentation snippet).
 * `undefined` for a local function, a parameter, or an import from another
 * library.
 */
function craftCalleeName(call) {
  if (call?.type !== 'CallExpression') return undefined;
  const callee = call.callee;
  if (callee.type === 'Identifier') {
    const binding = resolveBinding(callee);
    if (binding.kind === 'unbound') return callee.name;
    if (
      binding.kind === 'import' &&
      !binding.namespace &&
      isCraftModule(binding.source)
    ) {
      return binding.imported;
    }
    return undefined;
  }
  if (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.object.type === 'Identifier' &&
    callee.property.type === 'Identifier'
  ) {
    const binding = resolveBinding(callee.object);
    return binding.kind === 'import' &&
      binding.namespace &&
      isCraftModule(binding.source)
      ? callee.property.name
      : undefined;
  }
  return undefined;
}

/** `true` when `node` is a `craftPrivate(...)` call, under any import name. */
function isCraftPrivate(node) {
  return craftCalleeName(unwrap(node)) === 'craftPrivate';
}

/** The craft-ts named primitive `node` creates (`craftMethod`, `state`…). */
function namedPrimitiveOf(node) {
  const name = craftCalleeName(unwrap(node));
  return name !== undefined && Object.hasOwn(NAMED_PRIMITIVE_NAME_ARG, name)
    ? name
    : undefined;
}

/** The literal name a craft-ts named-primitive call declares, if any. */
function craftPrimitiveName(node) {
  const call = unwrap(node);
  const primitive = namedPrimitiveOf(call);
  if (primitive === undefined) return undefined;
  const argument = call.arguments[NAMED_PRIMITIVE_NAME_ARG[primitive]];
  if (isStringLiteral(argument)) return stringValue(argument);
  // `craftMethod({ name: 'x', providers })`
  if (argument?.type === 'ObjectExpression') {
    const property = argument.properties.find(
      (candidate) =>
        candidate.type === 'Property' &&
        !candidate.computed &&
        candidate.key.type === 'Identifier' &&
        candidate.key.name === 'name',
    );
    if (property && isStringLiteral(property.value)) {
      return stringValue(property.value);
    }
  }
  return undefined;
}

function isFunctionNode(node) {
  return (
    node?.type === 'ArrowFunctionExpression' ||
    node?.type === 'FunctionExpression' ||
    node?.type === 'FunctionDeclaration'
  );
}

/**
 * The index from which the arguments of `call` are insertions, or `undefined`
 * when `call` takes no insertion.
 */
function insertionArgumentStart(call) {
  const name = craftCalleeName(call);
  if (name === undefined) return undefined;
  if (name === 'craftPipe') return 1;
  if (INSERTION_PIPES.has(name)) return 0;
  if (name === 'craftStateMachine') {
    const first = call.arguments[0];
    const named = first?.type === 'Literal' && typeof first.value === 'string';
    return named ? 4 : 3;
  }
  if (name === 'state') {
    const first = call.arguments[0];
    const named =
      (first?.type === 'Literal' && typeof first.value === 'string') ||
      first?.type === 'TemplateLiteral';
    return named ? 2 : undefined;
  }
  return PRIMITIVES_WITH_INSERTIONS_FROM_INDEX[name];
}

/** The insertion arguments of `call` (possibly identifiers), if any. */
function insertionArgumentsOf(call) {
  const start = insertionArgumentStart(call);
  if (start === undefined) return [];
  return call.arguments.slice(start).filter((argument) => {
    if (argument.type === 'SpreadElement') return false;
    // `insertForm({ parallel… }, insertion)` and other config objects.
    if (argument.type === 'ObjectExpression') return false;
    return true;
  });
}

/**
 * `true` when `fn` is written inline as an insertion: an argument of a
 * primitive taking insertions, or a member of an insertion pipe.
 */
function isInlineInsertion(fn) {
  if (!isFunctionNode(fn)) return false;
  const call = fn.parent;
  if (call?.type !== 'CallExpression') return false;
  return insertionArgumentsOf(call).includes(fn);
}

/** The closest function enclosing `node` (itself excluded). */
function enclosingFunction(node) {
  let current = node.parent;
  while (current) {
    if (isFunctionNode(current)) return current;
    current = current.parent;
  }
  return undefined;
}

/**
 * The insertion whose body directly contains `node` (not inside a nested
 * function), if any.
 */
function enclosingInsertion(node) {
  const fn = enclosingFunction(node);
  return fn && isInlineInsertion(fn) ? fn : undefined;
}

/**
 * The `yield*` statements written at the top level of an insertion body:
 * `yield* <call>` and `const binding = yield* <call>`. Each entry tells
 * whether the yielded call is wrapped in `craftPrivate(...)`, the call itself
 * (unwrapped from `craftPrivate`), and the name it exposes when it is a named
 * primitive (`craftMethod('name', …)`, `craftComputed('name', …)`,
 * `craftExpose('name', …)`, `source$('name')`, `state('name', …)`, …).
 */
function insertionYields(fn) {
  if (fn?.body?.type !== 'BlockStatement') return [];
  const result = [];
  for (const statement of fn.body.body) {
    const candidates =
      statement.type === 'VariableDeclaration'
        ? statement.declarations.map((declarator) => ({
            expression: declarator.init,
            binding: declarator.id,
          }))
        : statement.type === 'ExpressionStatement'
          ? [{ expression: statement.expression, binding: undefined }]
          : [];
    for (const { expression, binding } of candidates) {
      const yielded = unwrap(expression);
      if (yielded?.type !== 'YieldExpression' || !yielded.delegate) continue;
      const isPrivate = isCraftPrivate(yielded.argument);
      const call = unwrap(
        isPrivate ? unwrap(yielded.argument).arguments[0] : yielded.argument,
      );
      if (call?.type !== 'CallExpression') continue;
      result.push({
        statement,
        yieldExpression: yielded,
        binding,
        call,
        callee: craftCalleeName(call),
        isPrivate,
        name: craftPrimitiveName(call),
      });
    }
  }
  return result;
}

/**
 * The calls an insertion body makes as statements: `yield* <call>`,
 * `const x = yield* <call>`, and a bare `<call>;` (a listener created without
 * `yield*` still subscribes). `craftPrivate(<call>)` is looked through.
 */
function insertionStatementCalls(fn) {
  if (fn?.body?.type !== 'BlockStatement') return [];
  const calls = [];
  for (const statement of fn.body.body) {
    const expressions =
      statement.type === 'VariableDeclaration'
        ? statement.declarations.map((declarator) => declarator.init)
        : statement.type === 'ExpressionStatement'
          ? [statement.expression]
          : [];
    for (const expression of expressions) {
      let current = unwrap(expression);
      if (current?.type === 'YieldExpression' && current.delegate) {
        current = unwrap(current.argument);
      }
      if (isCraftPrivate(current)) current = unwrap(current.arguments[0]);
      if (current?.type === 'CallExpression') calls.push(current);
    }
  }
  return calls;
}

/** The named primitives an insertion exposes: its non-private named yields. */
function insertionExposures(fn) {
  return insertionYields(fn).filter(
    (entry) => !entry.isPrivate && entry.name !== undefined,
  );
}

/**
 * `true` when `call` is a named primitive an inline insertion exposes: yielded
 * at the top level of the insertion body, and not wrapped in
 * `craftPrivate(...)`. Renaming it renames the primitive's public member.
 */
function isInsertionExposure(call) {
  return isTopLevelYieldExposure(call, isInlineInsertion);
}

module.exports = {
  INSERTION_PIPES,
  PRIMITIVES_WITH_INSERTIONS_FROM_INDEX,
  craftCalleeName,
  craftPrimitiveName,
  enclosingFunction,
  enclosingInsertion,
  insertionArgumentStart,
  insertionArgumentsOf,
  insertionExposures,
  insertionStatementCalls,
  insertionYields,
  isFunctionNode,
  isInlineInsertion,
  isCraftModule,
  isCraftPrivate,
  isInsertionExposure,
  namedPrimitiveOf,
  resolveBinding,
};
