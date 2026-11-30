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
const { insertionYields } = require('./craft-insertion-utils.cjs');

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

/**
 * `function* ({ update }) { yield* craftMethod('again', () => update((n) => n + 1)); }`:
 * every statement of the insertion yields a method that only increments.
 */
function onlyIncrements(insertion) {
  const methods = insertionMethods(insertion);
  return (
    methods !== undefined &&
    methods.length > 0 &&
    methods.every((method) => isIncrement(methodExpression(method.callback)))
  );
}

/**
 * The methods an insertion yields, when its body only yields methods:
 * `[{ name, callback }]`, else `undefined`.
 */
function insertionMethods(insertion) {
  if (!isFunction(insertion) || insertion.body.type !== 'BlockStatement') {
    return undefined;
  }
  const yields = insertionYields(insertion);
  if (yields.length !== insertion.body.body.length) return undefined;
  const methods = [];
  for (const entry of yields) {
    if (entry.callee !== 'craftMethod' || entry.name === undefined) {
      return undefined;
    }
    methods.push({
      name: entry.name,
      callback: entry.call.arguments[entry.call.arguments.length - 1],
    });
  }
  return methods;
}

/** `() => x`, `{ return x; }` or `{ x; }` (a generator delegating its write). */
function methodExpression(fn) {
  const returned = returnedExpression(fn);
  if (returned) return returned;
  if (!isFunction(fn) || fn.body.type !== 'BlockStatement') return undefined;
  const statements = fn.body.body;
  return statements.length === 1 && statements[0].type === 'ExpressionStatement'
    ? unwrap(statements[0].expression)
    : undefined;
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
  const methods = insertionMethods(counter.arguments[2]) ?? [];
  return methods.some(
    (method) => method.name === propertyName(member.property),
  );
}
