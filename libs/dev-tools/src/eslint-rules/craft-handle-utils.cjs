/**
 * Shared, name-independent knowledge for the "declarative" rules: what counts
 * as a handle on a Craft primitive or service, and where a value was read from.
 * Nothing here knows a particular service or method name; it follows how a
 * binding was obtained (`yield*`, an insertion parameter, a `$provided` input).
 */
const {
  NAMED_PRIMITIVE_NAME_ARG,
  calleeName,
  enclosingFunction,
  isServiceFactory,
  unwrap,
} = require('./craft-service-exposure-utils.cjs');

/** Framework creators whose `yield*` result is a primitive this factory owns. */
const OWN_PRIMITIVE_CREATORS = new Set([
  ...Object.keys(NAMED_PRIMITIVE_NAME_ARG),
  'craftPrivate',
  'craftUse',
  'streamSignal',
  'pathParams',
  'signalSource',
  'craftAwait',
  'onAppStart',
  'craftSleep',
]);

/** Services that wrap the platform: sequencing them is not orchestration of state. */
const BOUNDARY_SERVICES = new Set([
  'Console',
  'BrowserWindow',
  'BrowserDocument',
  'BrowserLocation',
  'BrowserHistory',
  'BrowserNavigator',
  'BrowserPerformance',
  'BrowserCrypto',
  'LocalStorage',
  'SessionStorage',
  'Cookies',
  'CraftHttpClient',
  'CraftBinaryHttpClient',
]);

function isFunctionNode(node) {
  return (
    node?.type === 'FunctionExpression' ||
    node?.type === 'FunctionDeclaration' ||
    node?.type === 'ArrowFunctionExpression'
  );
}

function findVariable(identifier, sourceCode) {
  let scope = sourceCode.getScope(identifier);
  while (scope) {
    const variable = scope.set.get(identifier.name);
    if (variable) return variable;
    scope = scope.upper;
  }
  return undefined;
}

/** `a.b.c` → { root: Identifier a, path: ['b', 'c'] } ; undefined for other shapes. */
function memberChain(expression) {
  let current = unwrap(expression);
  const path = [];
  while (current?.type === 'MemberExpression') {
    if (current.computed) {
      if (current.property.type !== 'Literal') return undefined;
      path.unshift(String(current.property.value));
    } else if (current.property.type === 'Identifier') {
      path.unshift(current.property.name);
    } else {
      return undefined;
    }
    current = unwrap(current.object);
  }
  return current?.type === 'Identifier' ? { root: current, path } : undefined;
}

/** `yield* <call>` → that call, otherwise undefined. */
function delegatedCall(node) {
  const expression = unwrap(node);
  if (expression?.type !== 'YieldExpression' || !expression.delegate) {
    return undefined;
  }
  const call = unwrap(expression.argument);
  return call?.type === 'CallExpression' ? call : undefined;
}

function declaratorOf(variable) {
  const definition = variable?.defs.find(
    (candidate) => candidate.type === 'Variable',
  );
  return definition?.node?.type === 'VariableDeclarator'
    ? definition.node
    : undefined;
}

/** `true` when `identifier` is read, somewhere up, from a `$provided` service input. */
function isInputBinding(identifier, sourceCode, depth = 0) {
  if (depth > 3) return false;
  const declarator = declaratorOf(findVariable(identifier, sourceCode));
  const init = declarator?.init ? unwrap(declarator.init) : undefined;
  if (!init) return false;
  const chain = memberChain(init);
  if (chain) {
    return (
      chain.path.includes('$provided') ||
      isInputBinding(chain.root, sourceCode, depth + 1)
    );
  }
  return false;
}

/** `true` when a call reads a reactive service input: `inputs.$provided.x()` or `x()` of `{ x } = inputs.$provided`. */
function isInputRead(call, sourceCode) {
  const callee = unwrap(call.callee);
  const chain = memberChain(callee);
  if (!chain) return false;
  return (
    chain.path.includes('$provided') ||
    (chain.path.length === 0 && isInputBinding(chain.root, sourceCode))
  );
}

/** `true` when the call creates a primitive owned by the surrounding factory. */
function isOwnPrimitiveCreation(call) {
  const name = calleeName(call);
  return (
    name !== undefined &&
    (OWN_PRIMITIVE_CREATORS.has(name) || name.startsWith('insert'))
  );
}

/** A function handed to a primitive creator or to an `insert…` helper: an insertion. */
function isInsertionCallback(fn) {
  const call = fn?.parent;
  if (call?.type !== 'CallExpression') return false;
  const name = calleeName(call);
  return (
    name !== undefined &&
    (OWN_PRIMITIVE_CREATORS.has(name) || name.startsWith('insert')) &&
    call.arguments.includes(fn)
  );
}

function insideServiceFactory(node) {
  for (let fn = enclosingFunction(node); fn; fn = enclosingFunction(fn)) {
    if (isServiceFactory(fn)) return true;
  }
  return false;
}

module.exports = {
  BOUNDARY_SERVICES,
  declaratorOf,
  delegatedCall,
  findVariable,
  insideServiceFactory,
  isFunctionNode,
  isInputRead,
  isInsertionCallback,
  isOwnPrimitiveCreation,
  memberChain,
};
