const { isComponentFactory } = require('./component-factory-utils.cjs');
const { isHttpClientRequest } = require('./craft-http-client-utils.cjs');
const { boundaryShortcuts } = require('./prefer-boundary-shortcut.cjs');

// The shortcuts `prefer-boundary-shortcut` asks for, by boundary.
const BOUNDARY_METHODS = new Map(
  [...boundaryShortcuts.values()].map(({ boundary, methods }) => [
    boundary,
    methods,
  ]),
);

const ACTION_METHODS = new Set([
  'set',
  'update',
  'call',
  'mutate',
  'method',
  'emit',
  'next',
  'dispatch',
  'send',
  'watch',
  'stop',
  'start',
  'clear',
  'delete',
  'add',
]);

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require mutable Craft actions to be resolved through dependency injection or passed as explicit inputs.',
      url: 'https://craft-ts.github.io/craft/guide/routing/oxlint-rules',
    },
    schema: [],
    messages: {
      action:
        'Do not {{method}} imported `{{name}}`; resolve its owner through `yield*` in a craftService or pass the required capability as an explicit function input.',
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();

    return {
      CallExpression(node) {
        const callee = unwrap(node.callee);
        if (callee?.type !== 'MemberExpression') return;
        const method = propertyName(callee.property);
        if (!method || !ACTION_METHODS.has(method)) return;
        const object = rootIdentifier(callee.object);
        if (!object) return;
        if (!isImportedBinding(object, sourceCode)) return;
        if (isDelegatedTemplateAction(node, sourceCode)) return;
        if (isBoundaryShortcut(node, callee, method, sourceCode)) return;
        if (isHttpClientRequest({ ...node, callee })) return;

        context.report({
          node: callee,
          messageId: 'action',
          data: {
            method,
            name: object.name,
          },
        });
      },
    };
  },
};

/**
 * `*click() { yield* CartView.items.add(name); }` in a craftComponent template:
 * delegating with `yield*` resolves the service handle through the component's
 * injector at the point of use, which is the owner resolution this rule asks
 * for. A plain call (`CartView.items.add(name)`) is still reported.
 */
function isDelegatedTemplateAction(call, sourceCode) {
  const parent = call.parent;
  if (parent?.type !== 'YieldExpression' || !parent.delegate) return false;
  return sourceCode
    .getAncestors(call)
    .some(
      (ancestor) =>
        ancestor.type === 'CallExpression' &&
        ancestor.callee.type === 'Identifier' &&
        isComponentFactory(ancestor.callee.name),
    );
}

/** `yield* CraftRandomRuntime.next()`, the boundary imported from the core. */
function isBoundaryShortcut(call, callee, method, sourceCode) {
  const parent = call.parent;
  if (parent?.type !== 'YieldExpression' || !parent.delegate) return false;
  if (callee.object.type !== 'Identifier') return false;
  const definition = findImportedDefinition(callee.object, sourceCode);
  return (
    definition?.parent.source.value === '@craft-ts/core' &&
    Boolean(
      BOUNDARY_METHODS.get(definition.node.imported?.name)?.includes(method),
    )
  );
}

function isImportedBinding(identifier, sourceCode) {
  return findImportedDefinition(identifier, sourceCode) !== undefined;
}

function findImportedDefinition(identifier, sourceCode) {
  let scope = sourceCode.getScope(identifier);
  while (scope) {
    const variable = scope.set?.get(identifier.name);
    if (variable) {
      return variable.defs.find(
        (definition) => definition.type === 'ImportBinding',
      );
    }
    scope = scope.upper;
  }
  return undefined;
}

function propertyName(node) {
  if (!node) return undefined;
  if (!node.computed && node.type === 'Identifier') return node.name;
  if (node.type === 'Literal' && typeof node.value === 'string') {
    return node.value;
  }
  return undefined;
}

function rootIdentifier(node) {
  let current = unwrap(node);
  while (current?.type === 'MemberExpression') {
    current = unwrap(current.object);
  }
  return current?.type === 'Identifier' ? current : undefined;
}

function unwrap(node) {
  let current = node;
  while (
    current &&
    [
      'TSAsExpression',
      'TSTypeAssertion',
      'TSNonNullExpression',
      'TSSatisfiesExpression',
      'ParenthesizedExpression',
      'ChainExpression',
    ].includes(current.type)
  ) {
    current = current.expression;
  }
  return current;
}
