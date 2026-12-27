const { isConstAssertion } = require('./const-assertion.cjs');

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow TypeScript type assertions in Craft code so values keep their inferred contracts.',
    },
    schema: [],
    messages: {
      forbidden:
        'Do not use a TypeScript type assertion here. Fix the value or API typing and let TypeScript infer the contract; use `satisfies` when you need to validate a shape without changing the value type. The only exceptions are `as const` and an empty initial value declared as `undefined as T | undefined` or `null as T | null`.',
    },
  },

  create(context) {
    return {
      TSAsExpression(node) {
        if (!isConstAssertion(node) && !isAllowedEmptySeedAssertion(node)) {
          context.report({ node, messageId: 'forbidden' });
        }
      },

      TSTypeAssertion(node) {
        if (!isConstAssertion(node) && !isAllowedEmptySeedAssertion(node)) {
          context.report({ node, messageId: 'forbidden' });
        }
      },
    };
  },
};

/**
 * The one tolerated assertion: an empty initial value (`undefined` or `null`)
 * declared as a union that still contains that same empty member, e.g.
 * `state('draft', null as Draft | null)`. TypeScript infers `null` from the
 * bare literal and cannot widen it, and the assertion adds no claim: the value
 * really is empty. It is only tolerated where an initial value is declared.
 */
function isAllowedEmptySeedAssertion(node) {
  const emptyKeyword = emptyKeywordOf(node.expression);
  return (
    emptyKeyword !== undefined &&
    node.typeAnnotation?.type === 'TSUnionType' &&
    node.typeAnnotation.types.some((type) => type.type === emptyKeyword) &&
    isInitialValuePosition(node)
  );
}

function emptyKeywordOf(expression) {
  if (expression?.type === 'Identifier' && expression.name === 'undefined') {
    return 'TSUndefinedKeyword';
  }
  if (expression?.type === 'Literal' && expression.raw === 'null') {
    return 'TSNullKeyword';
  }
  return undefined;
}

// Initial value position: a variable initializer, a class field value or a
// call argument (`state('x', <seed>)`), reached directly or as a member of an
// object/array literal seed (`{ lookup: <seed>, run: 0 }`). A return value, an
// assignment, an operand or a member access is not a declaration.
function isInitialValuePosition(node) {
  let child = node;
  let parent = node.parent;
  while (parent) {
    switch (parent.type) {
      case 'Property':
        if (
          parent.value !== child ||
          parent.parent?.type !== 'ObjectExpression'
        )
          return false;
        break;
      case 'ObjectExpression':
      case 'ArrayExpression':
        break;
      case 'VariableDeclarator':
        return parent.init === child;
      case 'PropertyDefinition':
        return parent.value === child;
      case 'CallExpression':
        return parent.arguments.includes(child);
      default:
        return false;
    }
    child = parent;
    parent = parent.parent;
  }
  return false;
}
