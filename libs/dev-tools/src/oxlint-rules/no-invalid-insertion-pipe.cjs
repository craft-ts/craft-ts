const CORE_PACKAGE = '@craft-ts/core';

const INSERTION_PIPES = new Set([
  'insertAsyncProcessPipe',
  'insertMutationPipe',
  'insertQueryParamsPipe',
  'insertQueryPipe',
  'insertStateMachinePipe',
  'insertStatePipe',
]);

/** The primitives called `(name, config, insertion)`, and what composes several. */
const PIPE_OF = new Map([
  ['asyncProcess', 'insertAsyncProcessPipe'],
  ['mutation', 'insertMutationPipe'],
  ['query', 'insertQueryPipe'],
]);
const INSERTION_INDEX = 2;

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require typed insertion pipes to compose multiple meaningful insertions.',
    },
    fixable: 'code',
    schema: [],
    messages: {
      multipleInsertions:
        "'{{name}}' requires at least two insertions. Remove the pipe wrapper when there is only one insertion.",
      noEmptyInsertion:
        "'{{name}}' cannot contain an empty insertion: remove the member whose generator body yields nothing.",
      separateInsertions:
        "'{{name}}' takes one insertion. Compose them with '{{pipe}}': {{name}}(name, config, {{pipe}}(first, second)).",
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const bindings = new Map();
    const namespaceBindings = new Set();

    return {
      ImportDeclaration(node) {
        if (node.source.value !== CORE_PACKAGE || node.importKind === 'type') {
          return;
        }

        for (const specifier of node.specifiers) {
          if (specifier.importKind === 'type') continue;

          if (specifier.type === 'ImportSpecifier') {
            const importedName = getIdentifierName(specifier.imported);
            if (
              INSERTION_PIPES.has(importedName) ||
              PIPE_OF.has(importedName)
            ) {
              bindings.set(specifier.local.name, importedName);
            }
            continue;
          }

          if (specifier.type === 'ImportNamespaceSpecifier') {
            namespaceBindings.add(specifier.local.name);
          }
        }
      },

      CallExpression(node) {
        const pipeName = getImportedName(
          node.callee,
          bindings,
          namespaceBindings,
        );
        if (PIPE_OF.has(pipeName)) {
          const extra = node.arguments[INSERTION_INDEX + 1];
          if (extra) {
            context.report({
              node: extra,
              messageId: 'separateInsertions',
              data: { name: pipeName, pipe: PIPE_OF.get(pipeName) },
            });
          }
          return;
        }
        if (!INSERTION_PIPES.has(pipeName)) return;

        if (node.arguments.length < 2) {
          context.report({
            node,
            messageId: 'multipleInsertions',
            data: { name: pipeName },
            ...(canUnwrap(node)
              ? {
                  fix(fixer) {
                    return fixer.replaceText(
                      node,
                      sourceCode.getText(node.arguments[0]),
                    );
                  },
                }
              : {}),
          });
        }

        for (const argument of node.arguments) {
          if (!isEmptyInsertionCallback(argument)) continue;

          context.report({
            node: argument,
            messageId: 'noEmptyInsertion',
            data: { name: pipeName },
          });
        }
      },
    };
  },
};

/**
 * Whether the pipe can be replaced by its only argument. A spread only parses
 * inside a call, and `function* () {}` does not parse at the start of a
 * statement.
 */
function canUnwrap(call) {
  if (call.arguments.length !== 1) return false;
  if (call.arguments[0].type === 'SpreadElement') return false;
  let current = call.parent;
  while (current && current.range[0] === call.range[0]) {
    if (current.type === 'ExpressionStatement') return false;
    current = current.parent;
  }
  return true;
}

/** The name `@craft-ts/core` exports the callee under. */
function getImportedName(callee, bindings, namespaceBindings) {
  if (callee.type === 'Identifier') {
    return bindings.get(callee.name);
  }

  if (
    callee.type !== 'MemberExpression' ||
    callee.computed ||
    callee.object.type !== 'Identifier' ||
    callee.property.type !== 'Identifier' ||
    !namespaceBindings.has(callee.object.name)
  ) {
    return undefined;
  }

  return callee.property.name;
}

/**
 * `function* () {}`: an insertion that neither yields nor does anything. (A
 * non-generator member is reported by `no-insertion-return`.)
 */
function isEmptyInsertionCallback(node) {
  const callback = unwrap(node);
  return (
    callback.type === 'FunctionExpression' &&
    callback.generator &&
    callback.body.body.length === 0
  );
}

function unwrap(node) {
  let current = node;
  while (
    current &&
    [
      'ChainExpression',
      'TSAsExpression',
      'TSNonNullExpression',
      'TSSatisfiesExpression',
      'TSTypeAssertion',
    ].includes(current.type)
  ) {
    current = current.expression;
  }
  return current;
}

function getIdentifierName(node) {
  return node.type === 'Identifier' ? node.name : undefined;
}
