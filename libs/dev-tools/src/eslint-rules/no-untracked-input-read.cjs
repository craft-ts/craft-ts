// A factory runs once. Reading a reactive service input there with `yield*`
// freezes its value: later changes of the input never reach what was captured.
const {
  delegatedCall,
  isInputRead,
} = require('./craft-handle-utils.cjs');
const {
  enclosingFunction,
  isServiceFactory,
} = require('./craft-service-exposure-utils.cjs');

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Do not read a reactive service input once in the factory body; pass the reader or read it inside the tracked function that uses it.',
    },
    schema: [],
    messages: {
      snapshot:
        'This reads a service input once, when the factory runs, so the value is frozen for the life of the service. Pass the reader itself (`params: input`), or read it with `yield*` inside the computed, method or loader that uses it.',
    },
  },
  create(context) {
    const code = context.sourceCode ?? context.getSourceCode();
    return {
      VariableDeclarator(node) {
        const call = node.init ? delegatedCall(node.init) : undefined;
        if (!call || !isInputRead(call, code)) return;
        const factory = enclosingFunction(node);
        if (!factory || !isServiceFactory(factory)) return;
        context.report({ node, messageId: 'snapshot' });
      },
    };
  },
};
