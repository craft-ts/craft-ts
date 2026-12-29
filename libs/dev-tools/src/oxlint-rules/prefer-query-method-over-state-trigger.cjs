const { createStateOnlyParams } = require('./state-only-params.cjs');
const { savesToStorage } = require('./resource-loader-utils.cjs');

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        "Disallow a state() primitive whose only purpose is to feed params into a query/mutation/asyncProcess trigger; use queryParams() or the primitive's own `method` option instead.",
    },
    schema: [],
    messages: {
      preferMethod:
        "'{{name}}' is only used to feed 'params' into {{primitive}}(...); it is never read for anything else. {{advice}}",
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const stateOnlyParams = createStateOnlyParams(sourceCode);
    const declarators = [];

    // Only a value that is read can be worth keeping in the URL: a mutation or
    // a saving asyncProcess has nothing to put there.
    const adviceFor = ({ primitive, reportNode }) => {
      const method = `drop the state() and trigger ${primitive} directly with its own \`method\` option`;
      const call = reportNode.parent.parent;
      if (
        primitive === 'mutation' ||
        (primitive === 'asyncProcess' && savesToStorage(sourceCode, call))
      ) {
        return `${method[0].toUpperCase()}${method.slice(1)} instead.`;
      }
      return `Use queryParams(...) if the value must survive a reload or be shared by URL; otherwise ${method}.`;
    };

    return {
      ImportDeclaration: stateOnlyParams.trackImport,
      MemberExpression: stateOnlyParams.trackMemberExpression,

      VariableDeclarator(node) {
        if (stateOnlyParams.isStateDeclarator(node)) declarators.push(node);
      },

      'Program:exit'() {
        for (const declarator of declarators) {
          const usage = stateOnlyParams.onlyParamsUsage(declarator);
          if (!usage) continue;

          context.report({
            node: usage.reportNode,
            messageId: 'preferMethod',
            data: {
              name: declarator.id.name,
              primitive: usage.primitive,
              advice: adviceFor(usage),
            },
          });
        }
      },
    };
  },
};
