// A method that performs two actions in a row on primitives is orchestrating by
// hand what the primitives can declare. The rule follows how each receiver was
// obtained, never a method name: any `yield* handle.action()` counts.
const {
  BOUNDARY_SERVICES,
  declaratorOf,
  delegatedCall,
  findVariable,
  insideServiceFactory,
  isFunctionNode,
  isInsertionCallback,
  memberChain,
} = require('./craft-handle-utils.cjs');

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Flag a generator that performs several yielded actions on primitives or services in sequence: declare the later ones as reactions of the first.',
    },
    schema: [],
    messages: {
      sequence:
        "This method performs {{count}} actions in a row ({{actions}}). Declare the later ones as reactions of the first (afterRecomputation, on$, insertReactOnMutation, a derived value) so the sequence is not orchestrated by hand; if the first action's input is derivable, derive it instead of storing it.",
    },
  },
  create(context) {
    const code = context.sourceCode ?? context.getSourceCode();

    function isHandle(identifier) {
      const variable = findVariable(identifier, code);
      if (!variable) return /^[A-Z]/.test(identifier.name);
      const declarator = declaratorOf(variable);
      if (declarator) {
        const init = declarator.init;
        return Boolean(init && delegatedCall(init));
      }
      // A destructured parameter of an insertion callback: `({ set, update }) => …`.
      const definition = variable.defs[0];
      return definition?.type === 'Parameter' && isInsertionCallback(definition.node);
    }

    /** The label of the action a statement performs, or undefined. */
    function actionOf(statement) {
      const expression =
        statement.type === 'ExpressionStatement'
          ? statement.expression
          : statement.type === 'ReturnStatement'
            ? statement.argument
            : undefined;
      const call = expression ? delegatedCall(expression) : undefined;
      if (!call) return undefined;
      const callee = call.callee;
      if (callee.type === 'Identifier') {
        const variable = findVariable(callee, code);
        const definition = variable?.defs[0];
        return definition?.type === 'Parameter' &&
          isInsertionCallback(definition.node)
          ? callee.name
          : undefined;
      }
      const chain = memberChain(callee);
      if (!chain || chain.path.length === 0) return undefined;
      if (BOUNDARY_SERVICES.has(chain.root.name)) return undefined;
      if (/^[A-Z]/.test(chain.root.name) && chain.path.length < 2) return undefined;
      return isHandle(chain.root)
        ? `${chain.root.name}.${chain.path.join('.')}`
        : undefined;
    }

    function check(fn) {
      if (!fn.generator || !insideServiceFactory(fn)) return;
      const blocks = new Map();
      const visit = (node) => {
        if (!node || typeof node !== 'object') return;
        if (node !== fn && isFunctionNode(node)) return;
        if (node.type === 'BlockStatement') {
          const actions = node.body
            .map((statement) => ({ statement, action: actionOf(statement) }))
            .filter((entry) => entry.action);
          if (actions.length >= 2) blocks.set(node, actions);
        }
        for (const [key, value] of Object.entries(node)) {
          if (key === 'parent') continue;
          if (Array.isArray(value)) value.forEach(visit);
          else if (value && typeof value.type === 'string') visit(value);
        }
      };
      visit(fn.body);
      for (const actions of blocks.values()) {
        context.report({
          node: actions[1].statement,
          messageId: 'sequence',
          data: {
            count: String(actions.length),
            actions: actions.map((entry) => entry.action).join(', '),
          },
        });
      }
    }

    return {
      FunctionExpression: check,
      ArrowFunctionExpression: check,
    };
  },
};
