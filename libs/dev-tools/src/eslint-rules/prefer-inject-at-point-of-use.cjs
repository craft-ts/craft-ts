// A dependency yielded at the top of a service factory but only used inside
// nested functions is resolved too early: the nested function should yield it
// where it uses it, so the dependency graph records what it actually needs.
const {
  delegatedCall,
  isOwnPrimitiveCreation,
} = require('./craft-handle-utils.cjs');
const {
  enclosingFunction,
  isServiceFactory,
} = require('./craft-service-exposure-utils.cjs');

function isComputedCallback(fn) {
  const call = fn.parent;
  return (
    call?.type === 'CallExpression' &&
    call.callee.type === 'Identifier' &&
    call.callee.name === 'craftComputed' &&
    call.arguments.includes(fn)
  );
}

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Yield a dependency where it is used instead of hoisting it in the factory when only nested functions use it.',
    },
    schema: [],
    messages: {
      hoisted:
        "'{{name}}' is resolved at the top of the factory but only used inside nested generator functions. Yield it where it is used (`yield* Service.member()` or `yield* Service()` inside that function) so the graph records the real need and the value is read at the right time.",
    },
  },
  create(context) {
    const code = context.sourceCode ?? context.getSourceCode();
    return {
      VariableDeclarator(node) {
        const call = node.init ? delegatedCall(node.init) : undefined;
        if (!call || isOwnPrimitiveCreation(call)) return;
        const factory = enclosingFunction(node);
        if (!factory || !isServiceFactory(factory)) return;

        let used = 0;
        let usedDirectly = 0;
        let usedInClosure = 0;
        const names = [];
        for (const variable of code.getDeclaredVariables(node)) {
          names.push(variable.name);
          for (const reference of variable.references) {
            if (reference.init) continue;
            used += 1;
            const user = enclosingFunction(reference.identifier);
            if (user === factory) usedDirectly += 1;
            // A plain callback cannot `yield*`: nothing to move there. A
            // computed must not resolve a service itself
            // (`no-craft-computed-side-effects`): hoisting is required.
            else if (!user?.generator || isComputedCallback(user)) {
              usedInClosure += 1;
            }
          }
        }
        if (used === 0 || usedDirectly > 0 || usedInClosure > 0) return;
        context.report({
          node: node.id,
          messageId: 'hoisted',
          data: { name: names.join(', ') },
        });
      },
    };
  },
};
