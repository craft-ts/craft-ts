const {
  declaratorOf,
  delegatedCall,
  findVariable,
  memberChain,
} = require('./craft-handle-utils.cjs');
const {
  findProperty,
  propertyName,
  unwrap,
} = require('./declarative-pattern-utils.cjs');

const CORE = '@craft-ts/core';
const EFFECT = '@craft-ts/effect';
const RESOURCES = new Map([
  [CORE, new Set(['query', 'mutation', 'asyncProcess'])],
  [EFFECT, new Set(['queryEffect', 'mutationEffect', 'asyncProcessEffect'])],
]);

function importedCall(call, sourceCode) {
  if (call?.type !== 'CallExpression' || call.optional) return undefined;
  const callee = unwrap(call.callee);
  const chain = memberChain(callee);
  if (!chain || chain.path.length > 1 || callee.optional) return undefined;
  const definition = findVariable(chain.root, sourceCode)?.defs.find(
    (def) => def.type === 'ImportBinding',
  );
  if (!definition) return undefined;
  const pkg = definition.parent?.source.value;
  if (definition.node.type === 'ImportSpecifier' && !chain.path.length) {
    return { pkg, name: propertyName(definition.node.imported) };
  }
  if (
    definition.node.type === 'ImportNamespaceSpecifier' &&
    chain.path.length === 1
  ) {
    return { pkg, name: chain.path[0] };
  }
  return undefined;
}

function isResourceCreator(call, sourceCode) {
  const binding = importedCall(call, sourceCode);
  return RESOURCES.get(binding?.pkg)?.has(binding.name) ?? false;
}

/** A local primitive value or an insertion's resource, not a similarly named API. */
function isCraftValueRead(call, sourceCode, { resourcesOnly = false } = {}) {
  if (call?.type !== 'CallExpression' || call.optional || call.arguments.length)
    return false;
  const callee = unwrap(call.callee);
  if (callee.optional) return false;
  const chain = memberChain(callee);
  if (!chain) return false;
  const binding = findVariable(chain.root, sourceCode);
  const declaration = declaratorOf(binding);
  if (
    declaration?.parent.kind === 'const' &&
    declaration.id === binding.identifiers[0]
  ) {
    const creator = delegatedCall(declaration.init);
    if (chain.path.join('.') === 'value')
      return isResourceCreator(creator, sourceCode);
    const imported = importedCall(creator, sourceCode);
    return (
      !resourcesOnly &&
      chain.path.length === 0 &&
      imported?.pkg === CORE &&
      imported.name === 'state'
    );
  }
  if (chain.path.at(-1) !== 'value') return false;
  const definition = binding?.defs.find(({ type }) => type === 'Parameter');
  const fn = definition?.node;
  const parent = fn?.parent;
  if (
    !definition ||
    !isResourceCreator(parent, sourceCode) ||
    parent.arguments.indexOf(fn) < 2 ||
    findProperty(parent.arguments[1], 'identifier')
  )
    return false;
  const parameter = fn.params[0];
  if (parameter?.type === 'Identifier')
    return (
      parameter === definition.name && chain.path.join('.') === 'resource.value'
    );
  return (
    chain.path.join('.') === 'value' &&
    parameter?.type === 'ObjectPattern' &&
    parameter.properties.some(
      (entry) =>
        entry.type === 'Property' &&
        !entry.computed &&
        propertyName(entry.key) === 'resource' &&
        entry.value === definition.name,
    )
  );
}

module.exports = { CORE, importedCall, isCraftValueRead, isResourceCreator };
