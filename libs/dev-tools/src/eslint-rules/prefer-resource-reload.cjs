/**
 * A number that is only ever incremented and read by a resource's `params`
 * is a "run it again" button with extra steps: a refresh key, an attempt
 * counter, a nonce. The resource already knows how to run again: its
 * insertion receives `reload()`. Publishing that removes a state, its method
 * and the params plumbing, and the resource's status tells the truth about
 * why it loads.
 */
const {
  RESOURCE_PRIMITIVES,
  calleeName,
  createCoreImportTracker,
  findProperty,
  isFunction,
  propertyName,
  returnedExpression,
  unwrap,
  walk,
} = require('./declarative-pattern-utils.cjs');

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Disallow a counter state that only re-triggers a resource; publish the resource reload() instead.',
    },
    schema: [],
    messages: {
      counter:
        "'{{state}}' is only incremented, and '{{resource}}' reads it in its params to run again. Drop the counter and publish the resource's reload() from its insertion (it also restarts a load that was cancelled).",
    },
  },

  create(context) {
    const imports = createCoreImportTracker();
    const counters = new Map();
    const paramsReads = [];

    return {
      ImportDeclaration: imports.ImportDeclaration,

      VariableDeclarator(node) {
        if (node.id.type !== 'Identifier') return;
        const call = yieldedCall(node.init);
        if (!call || imports.resolve(calleeName(call) ?? '') !== 'state') return;
        const initial = unwrap(call.arguments[1]);
        if (initial?.type !== 'Literal' || typeof initial.value !== 'number') {
          return;
        }
        if (!onlyIncrements(call.arguments[2])) return;
        counters.set(node.id.name, { node: call, name: node.id.name });
      },

      CallExpression(node) {
        const name = calleeName(node);
        if (!name || !RESOURCE_PRIMITIVES.has(imports.resolve(name))) return;
        const params = findProperty(node.arguments[1], 'params');
        if (!params) return;
        const resource =
          node.arguments[0]?.type === 'Literal'
            ? String(node.arguments[0].value)
            : imports.resolve(name);
        walk(params.value, (child) => {
          if (child.type === 'Identifier') {
            paramsReads.push({ name: child.name, resource });
          }
        });
      },

      'Program:exit'() {
        const reported = new Set();
        for (const read of paramsReads) {
          const counter = counters.get(read.name);
          if (!counter || reported.has(counter.node)) continue;
          reported.add(counter.node);
          context.report({
            node: counter.node,
            messageId: 'counter',
            data: { state: counter.name, resource: read.resource },
          });
        }
      },
    };
  },
};

function yieldedCall(init) {
  const node = unwrap(init);
  const call =
    node?.type === 'YieldExpression' && node.delegate
      ? unwrap(node.argument)
      : node;
  return call?.type === 'CallExpression' ? call : undefined;
}

/** `({ update }) => ({ again: () => update((n) => n + 1) })` */
function onlyIncrements(insertion) {
  const members = returnedExpression(insertion);
  if (members?.type !== 'ObjectExpression') return false;
  const methods = members.properties.filter(
    (property) => property.type === 'Property',
  );
  return (
    methods.length > 0 &&
    methods.length === members.properties.length &&
    methods.every((property) => isIncrement(returnedExpression(property.value)))
  );
}

function isIncrement(node) {
  if (node?.type === 'YieldExpression' && node.delegate) {
    return isIncrement(unwrap(node.argument));
  }
  if (node?.type !== 'CallExpression' || propertyName(node.callee) !== 'update') {
    return false;
  }
  const updater = node.arguments[0];
  if (!isFunction(updater) || updater.params[0]?.type !== 'Identifier') {
    return false;
  }
  const parameter = updater.params[0].name;
  const body = returnedExpression(updater);
  return (
    body?.type === 'BinaryExpression' &&
    body.operator === '+' &&
    [body.left, body.right].some(
      (side) => side.type === 'Identifier' && side.name === parameter,
    ) &&
    [body.left, body.right].some(
      (side) => side.type === 'Literal' && side.value === 1,
    )
  );
}
