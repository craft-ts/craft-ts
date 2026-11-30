/**
 * A number that is only ever incremented and read by a resource's `params`
 * is a "run it again" button with extra steps: a refresh key, an attempt
 * counter, a nonce. The resource already knows how to run again: its
 * insertion receives `reload()`. Publishing that removes a state, its method
 * and the params plumbing, and the resource's status tells the truth about
 * why it loads.
 */
const {
  calleeName,
  createCoreImportTracker,
  findProperty,
  isFunction,
  propertyName,
  returnedExpression,
  unwrap,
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
    const code = context.sourceCode ?? context.getSourceCode();
    const counters = new Map();
    const paramsReads = [];

    return {
      ImportDeclaration: imports.ImportDeclaration,

      VariableDeclarator(node) {
        if (node.id.type !== 'Identifier') return;
        const call = yieldedCall(node.init);
        if (!call || imports.resolve(calleeName(call) ?? '') !== 'state')
          return;
        const initial = unwrap(call.arguments[1]);
        if (initial?.type !== 'Literal' || typeof initial.value !== 'number') {
          return;
        }
        if (!onlyIncrements(call.arguments[2])) return;
        const [variable] = code.getDeclaredVariables(node);
        if (variable) counters.set(variable, call);
      },

      CallExpression(node) {
        const name = calleeName(node);
        const primitive = imports.resolve(name ?? '');
        if (primitive !== 'query' && primitive !== 'asyncProcess') return;
        const config = unwrap(node.arguments[1]);
        const params = findProperty(config, 'params');
        const loader = findProperty(config, 'loader');
        if (!params || !isFunction(loader?.value) || loader.value.params.length)
          return;
        if (findProperty(config, 'identifier')) return;
        paramsReads.push({ node, params: params.value, primitive });
      },

      'Program:exit'() {
        for (const [variable, counter] of counters) {
          const reads = variable.references.filter((reference) => {
            const { identifier } = reference;
            return (
              reference.isRead() && !isIncrementAction(identifier, counter)
            );
          });
          if (reads.length === 0) continue;
          const consumer = paramsReads.find(({ params }) =>
            reads.every(({ identifier }) => isWithin(identifier, params)),
          );
          if (!consumer) continue;
          const name = consumer.node.arguments[0];
          context.report({
            node: counter,
            messageId: 'counter',
            data: {
              state: variable.name,
              resource:
                name?.type === 'Literal'
                  ? String(name.value)
                  : consumer.primitive,
            },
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
  if (
    node?.type !== 'CallExpression' ||
    propertyName(node.callee) !== 'update'
  ) {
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

function isWithin(node, ancestor) {
  for (let current = node; current; current = current.parent) {
    if (current === ancestor) return true;
  }
  return false;
}

function isIncrementAction(identifier, counter) {
  const member = identifier.parent;
  if (
    member?.type !== 'MemberExpression' ||
    member.object !== identifier ||
    member.computed
  ) {
    return false;
  }
  if (
    member.parent?.type !== 'CallExpression' ||
    member.parent.callee !== member
  ) {
    return false;
  }
  const methods = returnedExpression(counter.arguments[2]).properties;
  return methods.some(
    (method) => propertyName(method.key) === propertyName(member.property),
  );
}
