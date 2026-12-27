const { isComponentFactory } = require('./component-factory-utils.cjs');
const { NAMED_HTML_HELPER_SET: HTML_HELPERS } = require('./html-helpers.cjs');
const { componentExport } = require('./hyperscript-binding.cjs');

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require unique literal tag/local-name pairs in each Craft component template.',
    },
    schema: [],
    messages: {
      duplicate:
        'The template element name "{{key}}" is declared more than once in this component.',
      literal:
        'Craft template element names must be string literals that can be resolved statically.',
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();

    return {
      CallExpression(node) {
        if (
          node.callee.type !== 'Identifier' ||
          !isComponentFactory(node.callee.name) ||
          node.arguments.length < 2
        ) {
          return;
        }

        const template = node.arguments[1];
        const seen = new Map();

        walk(template, (candidate) => {
          if (
            candidate !== template &&
            candidate.type === 'CallExpression' &&
            candidate.callee.type === 'Identifier' &&
            isComponentFactory(candidate.callee.name)
          ) {
            return 'skip';
          }

          if (
            candidate.type !== 'CallExpression' ||
            candidate.arguments.length < 2
          ) {
            return;
          }
          const tag = componentExport(candidate.callee, context);
          if (!HTML_HELPERS.has(tag)) return;

          const name = candidate.arguments[0];
          const props = candidate.arguments[1];
          if (
            name.type === 'ObjectExpression' ||
            name.type === 'ArrayExpression' ||
            isNullLiteral(name)
          ) {
            return;
          }

          if (!isStringLiteral(name)) {
            context.report({ node: name, messageId: 'literal' });
            return;
          }

          // A second argument is the props position in the named helper form.
          // Keep the check deliberately structural so branches and each bodies
          // are inspected without evaluating user code.
          if (props.type === 'ObjectExpression' || isNullLiteral(props)) {
            const key = `${tag}:${stringLiteralValue(name)}`;
            if (seen.has(key)) {
              context.report({
                node: name,
                messageId: 'duplicate',
                data: { key },
              });
            } else {
              seen.set(key, name);
            }
          }
        });
      },
    };

    function walk(node, visit) {
      if (!node || typeof node.type !== 'string') return;
      const result = visit(node);
      if (result === 'skip') return;

      const keys = sourceCode.visitorKeys[node.type] ?? [];
      for (const key of keys) {
        const child = node[key];
        if (Array.isArray(child)) {
          child.forEach((item) => walk(item, visit));
        } else {
          walk(child, visit);
        }
      }
    }
  },
};

function isStringLiteral(node) {
  return (
    (node.type === 'Literal' && typeof node.value === 'string') ||
    (node.type === 'TemplateLiteral' &&
      node.expressions.length === 0 &&
      node.quasis.length === 1)
  );
}

function isNullLiteral(node) {
  return (
    node.type === 'NullLiteral' ||
    (node.type === 'Literal' && node.value === null)
  );
}

function stringLiteralValue(node) {
  return node.type === 'Literal' ? node.value : node.quasis[0].value.cooked;
}
