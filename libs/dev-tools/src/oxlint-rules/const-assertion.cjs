'use strict';

/**
 * `value as const` and `<const>value` narrow a literal to itself: they claim
 * nothing the compiler cannot check, so no assertion rule reports them.
 */
function isConstAssertion(node) {
  const annotation = node.typeAnnotation;
  return (
    annotation?.type === 'TSTypeReference' &&
    annotation.typeName?.type === 'Identifier' &&
    annotation.typeName.name === 'const'
  );
}

module.exports = { isConstAssertion };
