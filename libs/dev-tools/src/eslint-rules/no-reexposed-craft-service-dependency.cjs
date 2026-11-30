// `craftExpose(key, dependency)` republishes something the consumer can already
// reach: a service it can yield, or an input it can read where it renders.
const {
  declaratorOf,
  delegatedCall,
  findVariable,
  isInputRead,
  isOwnPrimitiveCreation,
  memberChain,
} = require('./craft-handle-utils.cjs');
const {
  enclosingFunction,
  isServiceFactory,
  unwrap,
} = require('./craft-service-exposure-utils.cjs');

function isCraftExpose(node) {
  return (
    node.type === 'CallExpression' &&
    node.callee.type === 'Identifier' &&
    node.callee.name === 'craftExpose'
  );
}

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Do not republish a dependency or a service input with craftExpose; consumers should yield the dependency or read the input where they use it.',
    },
    schema: [],
    messages: {
      dependency:
        "craftExpose('{{key}}', {{value}}) republishes a service dependency. Consumers can yield that service themselves; remove the exposure.",
      input:
        "craftExpose('{{key}}', {{value}}) republishes a service input. Read the component input where it is rendered, or yield the input where the value is needed, instead of copying it into the service API.",
    },
  },
  create(context) {
    const code = context.sourceCode ?? context.getSourceCode();
    return {
      CallExpression(node) {
        if (!isCraftExpose(node) || node.arguments.length < 2) return;
        const factory = enclosingFunction(node);
        if (!factory || !isServiceFactory(factory)) return;
        const key = node.arguments[0];
        const value = unwrap(node.arguments[1]);
        if (value?.type !== 'Identifier') return;

        const declarator = declaratorOf(findVariable(value, code));
        const call = declarator?.init ? delegatedCall(declarator.init) : undefined;
        if (!call || isOwnPrimitiveCreation(call)) return;

        const keyName =
          key.type === 'Literal' ? String(key.value) : code.getText(key);
        if (isInputRead(call, code)) {
          context.report({
            node,
            messageId: 'input',
            data: { key: keyName, value: value.name },
          });
          return;
        }
        const chain = memberChain(call.callee);
        const root = chain ? chain.root.name : undefined;
        if (root && /^[A-Z]/.test(root)) {
          context.report({
            node,
            messageId: 'dependency',
            data: { key: keyName, value: value.name },
          });
        }
      },
    };
  },
};
