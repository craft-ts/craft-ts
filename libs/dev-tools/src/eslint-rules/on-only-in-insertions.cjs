const CORE_PACKAGE = '@craft-ts/core';
const STREAM_PACKAGE = '@craft-ts/stream';

const PRIMITIVE_INSERTION_CALLS = new Set([
  'asyncProcess',
  'mutation',
  'query',
  'queryParams',
  'state',
]);

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Keep on$ reactions in primitive insertions and consume streams through streamSignal.',
    },
    schema: [],
    messages: {
      onOutsideInsertion:
        'Do not register on$ at the service level. Put the reaction in the owning primitive insertion so the source and state transition stay together.',
      subscribeInService:
        'Do not subscribe to a stream manually inside craftService. Expose it with streamSignal(...), emit semantic events from the stream pipeline to source$, and react with on$ inside the owning primitive insertion.',
    },
  },

  create(context) {
    const onNames = new Set();
    const subscribeNames = new Set();
    const primitiveInsertionNames = new Set();
    const craftServiceNames = new Set();
    const transitionStepNames = new Set();
    const coreNamespaceNames = new Set();
    const insertionPipeNames = new Set();

    return {
      ImportDeclaration(node) {
        for (const specifier of node.specifiers) {
          if (
            specifier.type === 'ImportSpecifier' &&
            node.source.value === CORE_PACKAGE
          ) {
            const imported = getName(specifier.imported);
            if (imported === 'on$') onNames.add(specifier.local.name);
            if (imported?.startsWith('insert')) {
              insertionPipeNames.add(specifier.local.name);
            }
            if (PRIMITIVE_INSERTION_CALLS.has(imported)) {
              primitiveInsertionNames.add(specifier.local.name);
            }
            if (imported === 'craftService') {
              craftServiceNames.add(specifier.local.name);
            }
            if (imported === 'transitionStep') {
              transitionStepNames.add(specifier.local.name);
            }
          }

          if (
            specifier.type === 'ImportSpecifier' &&
            node.source.value === STREAM_PACKAGE &&
            getName(specifier.imported) === 'subscribe'
          ) {
            subscribeNames.add(specifier.local.name);
          }

          if (
            specifier.type === 'ImportNamespaceSpecifier' &&
            node.source.value === CORE_PACKAGE
          ) {
            coreNamespaceNames.add(specifier.local.name);
          }
        }
      },

      CallExpression(node) {
        if (
          isOnCall(node, onNames, coreNamespaceNames) &&
          !isInsertionOn(
            node,
            insertionPipeNames,
            primitiveInsertionNames,
            transitionStepNames,
          )
        ) {
          context.report({ node, messageId: 'onOutsideInsertion' });
        }

        if (
          isManualSubscribeCall(node, subscribeNames) &&
          hasCraftServiceAncestor(node, craftServiceNames)
        ) {
          context.report({ node, messageId: 'subscribeInService' });
        }
      },
    };
  },
};

function getName(node) {
  return node?.type === 'Identifier' ? node.name : undefined;
}

function calleeName(node) {
  if (node.callee.type === 'Identifier') return node.callee.name;
  if (node.callee.type === 'MemberExpression' && !node.callee.computed) {
    return getName(node.callee.property);
  }
  return undefined;
}

function isOnCall(node, onNames, namespaceNames) {
  if (node.callee.type === 'Identifier') return onNames.has(node.callee.name);
  return (
    node.callee.type === 'MemberExpression' &&
    !node.callee.computed &&
    namespaceNames.has(getName(node.callee.object)) &&
    getName(node.callee.property) === 'on$'
  );
}

function isManualSubscribeCall(node, subscribeNames) {
  if (node.callee.type === 'Identifier') {
    return subscribeNames.has(node.callee.name);
  }
  return (
    node.callee.type === 'MemberExpression' &&
    !node.callee.computed &&
    getName(node.callee.property) === 'subscribe'
  );
}

function isInsertionOn(
  node,
  insertionPipeNames,
  primitiveInsertionNames,
  transitionStepNames,
) {
  for (let current = node.parent; current; current = current.parent) {
    if (current.type !== 'CallExpression') continue;
    const name = calleeName(current);

    // Machine transition steps declare their own source reactions and carry
    // the active step into each callback; they are not primitive insertions.
    if (name && transitionStepNames.has(name)) return true;

    if (
      (name && insertionPipeNames.has(name)) ||
      name?.startsWith('insert')
    ) {
      return current.arguments.some((argument) => contains(argument, node));
    }

    if (name && primitiveInsertionNames.has(name)) {
      return current.arguments
        .slice(2)
        .some((argument) => contains(argument, node));
    }
  }
  return false;
}

function hasCraftServiceAncestor(node, craftServiceNames) {
  for (let current = node.parent; current; current = current.parent) {
    if (
      current.type === 'CallExpression' &&
      craftServiceNames.has(calleeName(current))
    ) {
      return current.arguments
        .slice(1)
        .some((argument) => contains(argument, node));
    }
  }
  return false;
}

function contains(parent, target) {
  return (
    parent.range[0] <= target.range[0] && parent.range[1] >= target.range[1]
  );
}
