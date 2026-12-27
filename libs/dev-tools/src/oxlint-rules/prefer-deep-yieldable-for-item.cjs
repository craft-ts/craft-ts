const { isComponentFactory } = require('./component-factory-utils.cjs');
const FOR_NODE = 'forNode';

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Prefer deep-yieldable forNode items when a template reads several item properties.',
    },
    schema: [],
    messages: {
      preferDeep:
        'The `{{item}}` item is read repeatedly with `yield*` to access properties. Prefer exposing {{source}} as a deep-yieldable collection from its computed/model, then bind `{{item}}.property` directly. For a derived reader, adapt the computed once with `deepYieldable(computed)` and pass the exposed reader directly to `forNode`.',
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();

    return {
      CallExpression(node) {
        if (!isComponentCall(node) || node.arguments.length < 2) {
          return;
        }

        inspectTemplate(node.arguments[1]);
      },
    };

    function inspectTemplate(template) {
      walk(template, (node) => {
        if (node !== template && isComponentCall(node)) {
          return 'skip';
        }

        if (!isNamedCall(node, FOR_NODE)) return;

        inspectForNode(node);
        return 'skip';
      });
    }

    function inspectForNode(node) {
      const source = node.arguments[0];
      const itemTemplate = unwrap(node.arguments[2]);
      if (!source || !isFunctionNode(itemTemplate)) return;

      const itemParameter = itemTemplate.params[0];
      if (!itemParameter || itemParameter.type !== 'Identifier') return;
      const itemVariable = findVariable(itemParameter);

      const reads = new Map();
      walk(itemTemplate.body, (candidate) => {
        if (isComponentCall(candidate)) return 'skip';
        if (isNamedCall(candidate, FOR_NODE)) {
          inspectForNode(candidate);
          return 'skip';
        }
        const read = getRepeatedPropertyRead(
          candidate,
          itemParameter.name,
          itemVariable,
        );
        if (!read) return;

        const current = reads.get(itemParameter.name) ?? [];
        current.push(read);
        reads.set(itemParameter.name, current);
      });

      const repeatedRead = reads.get(itemParameter.name);
      if (!repeatedRead || repeatedRead.length < 2) return;

      context.report({
        node: repeatedRead[1],
        messageId: 'preferDeep',
        data: {
          item: itemParameter.name,
          source: ['ArrowFunctionExpression', 'FunctionExpression'].includes(
            unwrap(source).type,
          )
            ? 'the reader passed to forNode'
            : `\`${sourceCode.getText(source)}\``,
        },
      });
    }

    function getRepeatedPropertyRead(node, itemName, itemVariable) {
      if (node.type !== 'MemberExpression' || node.computed || !node.object) {
        return undefined;
      }

      const delegated = unwrap(node.object);
      if (
        delegated.type !== 'YieldExpression' ||
        !delegated.delegate ||
        delegated.argument.type !== 'CallExpression'
      ) {
        return undefined;
      }

      const call = delegated.argument;
      return call.callee.type === 'Identifier' &&
        call.callee.name === itemName &&
        call.arguments.length === 0 &&
        (!itemVariable || findVariable(call.callee) === itemVariable)
        ? node
        : undefined;
    }

    function findVariable(identifier) {
      let scope = sourceCode.getScope(identifier);
      while (scope) {
        const variable = scope.set.get(identifier.name);
        if (variable) return variable;
        scope = scope.upper;
      }
      return undefined;
    }

    function isNamedCall(node, name) {
      return (
        node?.type === 'CallExpression' &&
        node.callee.type === 'Identifier' &&
        node.callee.name === name
      );
    }

    function isComponentCall(node) {
      return (
        node?.type === 'CallExpression' &&
        node.callee.type === 'Identifier' &&
        isComponentFactory(node.callee.name)
      );
    }

    function isFunctionNode(node) {
      return (
        node?.type === 'ArrowFunctionExpression' ||
        node?.type === 'FunctionExpression' ||
        node?.type === 'FunctionDeclaration'
      );
    }

    function unwrap(node) {
      let current = node;
      while (
        current &&
        [
          'ChainExpression',
          'TSAsExpression',
          'TSTypeAssertion',
          'TSNonNullExpression',
        ].includes(current.type)
      ) {
        current = current.expression;
      }
      return current;
    }

    function walk(node, visit) {
      if (!node || typeof node.type !== 'string') return;
      if (visit(node) === 'skip') return;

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
