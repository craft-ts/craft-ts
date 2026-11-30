/**
 * A primitive whose loader only waits and hands its params back is a delay
 * line: it exists so that another primitive sees the value later (a debounce).
 * The consumer can wait itself. A query drops its running load when its
 * params change, so a loader that starts with the wait is already debounced:
 * one primitive instead of two, and its `isLoading` covers the wait and the
 * fetch together.
 */
const {
  RESOURCE_PRIMITIVES,
  calleeName,
  createCoreImportTracker,
  findProperty,
  isFunction,
  propertyName,
  unwrap,
  walk,
} = require('./declarative-pattern-utils.cjs');

const SLEEPS = new Set(['craftSleep']);

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Disallow a primitive whose loader only waits and returns its params; move the wait to the start of the consumer loader.',
    },
    schema: [],
    messages: {
      relay:
        "'{{name}}' only waits and returns its params: it is a delay line in front of another primitive. Read the source value directly where '{{name}}' is consumed, and start that query's loader with the wait: a query drops its running load when its params change, so the wait debounces it.",
    },
  },

  create(context) {
    const imports = createCoreImportTracker();
    /** Delay lines by binding name, reported once another primitive reads them. */
    const relays = new Map();
    const paramsReads = new Set();

    return {
      ImportDeclaration: imports.ImportDeclaration,

      CallExpression(node) {
        const primitive = calleeName(node);
        if (!primitive || !RESOURCE_PRIMITIVES.has(imports.resolve(primitive))) {
          return;
        }
        const params = findProperty(node.arguments[1], 'params');
        if (params) {
          walk(params.value, (child) => {
            if (child.type === 'Identifier') paramsReads.add(child.name);
          });
        }
        const binding = bindingOf(node);
        if (!binding) return;
        const loader = findProperty(node.arguments[1], 'loader');
        const fn = loader && unwrap(loader.value);
        if (!isFunction(fn) || fn.body.type !== 'BlockStatement') return;
        const paramsName = paramsBinding(fn.params[0]);
        if (!paramsName) return;

        const statements = fn.body.body;
        const last = statements.at(-1);
        const waits = statements.slice(0, -1);
        if (waits.length === 0 || !waits.every(isSleep)) return;
        if (last?.type !== 'ReturnStatement') return;
        if (!onlyParams(unwrap(last.argument), paramsName)) return;

        relays.set(binding, node);
      },

      'Program:exit'() {
        // Only a delay line that feeds another primitive's params: a loader
        // that stands in for slow work (a fake upload) is not one.
        for (const [binding, node] of relays) {
          if (!paramsReads.has(binding)) continue;
          context.report({
            node,
            messageId: 'relay',
            data: {
              name:
                node.arguments[0]?.type === 'Literal'
                  ? String(node.arguments[0].value)
                  : binding,
            },
          });
        }
      },
    };

    function isSleep(statement) {
      if (statement.type !== 'ExpressionStatement') return false;
      const expression = unwrap(statement.expression);
      const call =
        expression?.type === 'YieldExpression'
          ? unwrap(expression.argument)
          : expression;
      if (call?.type !== 'CallExpression') return false;
      const name = calleeName(call);
      return Boolean(name && SLEEPS.has(imports.resolve(name)));
    }
  },
};

/** `const debounced = yield* asyncProcess(...)` → `debounced`. */
function bindingOf(call) {
  let node = call.parent;
  while (
    node &&
    (node.type === 'YieldExpression' || node.type === 'TSAsExpression')
  ) {
    node = node.parent;
  }
  return node?.type === 'VariableDeclarator' && node.id.type === 'Identifier'
    ? node.id.name
    : undefined;
}

/** `({ params })` → `params`, `({ params: term })` → `term`. */
function paramsBinding(parameter) {
  if (parameter?.type !== 'ObjectPattern') return undefined;
  const property = parameter.properties.find(
    (entry) => entry.type === 'Property' && propertyName(entry.key) === 'params',
  );
  return property?.value.type === 'Identifier' ? property.value.name : undefined;
}

/** `params`, `params.term`, `{ term: params }`, `{ term: params.term }`. */
function onlyParams(node, paramsName) {
  if (!node) return false;
  if (node.type === 'Identifier') return node.name === paramsName;
  if (node.type === 'MemberExpression') {
    return onlyParams(unwrap(node.object), paramsName);
  }
  if (node.type === 'ObjectExpression') {
    return (
      node.properties.length > 0 &&
      node.properties.every(
        (property) =>
          property.type === 'Property' &&
          onlyParams(unwrap(property.value), paramsName),
      )
    );
  }
  return false;
}
