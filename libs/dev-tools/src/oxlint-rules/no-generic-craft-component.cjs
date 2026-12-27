/**
 * `craftComponent` reads the contract of its template once, so the type
 * parameters of a generic template are erased to `unknown` at every call.
 * `craftGenericComponent` infers them again at each call.
 */
const { isImportedCallee } = require('./imported-callee-utils.cjs');
const { findVariable, isFunctionNode } = require('./craft-handle-utils.cjs');

const SOURCE = '@craft-ts/component';
const ADDED = ['craftGenericComponent', 'callProps'];

/** The function a template argument designates, when this file declares it. */
function templateFunction(argument, sourceCode) {
  if (isFunctionNode(argument)) return argument;
  if (argument?.type !== 'Identifier') return undefined;
  const definition = findVariable(argument, sourceCode)?.defs[0];
  if (definition?.type === 'FunctionName') return definition.node;
  const init =
    definition?.type === 'Variable' && definition.parent.kind === 'const'
      ? definition.node.init
      : undefined;
  return isFunctionNode(init) ? init : undefined;
}

/** A local component that this file only calls: nothing reads its contract. */
function isOnlyCalled(call, sourceCode) {
  const declarator = call.parent;
  if (
    declarator.type !== 'VariableDeclarator' ||
    declarator.id.type !== 'Identifier' ||
    declarator.parent.parent.type === 'ExportNamedDeclaration'
  ) {
    return false;
  }
  return findVariable(declarator.id, sourceCode).references.every(
    ({ identifier, init }) =>
      init ||
      (identifier.parent.type === 'CallExpression' &&
        identifier.parent.callee === identifier),
  );
}

function variableNamed(name, node, sourceCode) {
  for (let scope = sourceCode.getScope(node); scope; scope = scope.upper) {
    const variable = scope.set.get(name);
    if (variable) return variable;
  }
  return undefined;
}

/**
 * The import changes the rewritten call needs, or `undefined` when one of the
 * names it writes already means something else here.
 */
function importFix(call, sourceCode) {
  const binding = findVariable(call.callee, sourceCode);
  const specifier = binding.defs[0].node;
  const missing = [];
  for (const name of ADDED) {
    const variable = variableNamed(name, call, sourceCode);
    if (!variable) {
      missing.push(name);
    } else if (
      !isImportedCallee(variable.identifiers[0], name, SOURCE, sourceCode)
    ) {
      return undefined;
    }
  }
  // An import left unused would fail a build with `noUnusedLocals`.
  const lastUse = binding.references.length === 1;
  return (fixer) => {
    if (missing.length > 0) {
      return lastUse
        ? [fixer.replaceText(specifier, missing.join(', '))]
        : [fixer.insertTextAfter(specifier, `, ${missing.join(', ')}`)];
    }
    if (!lastUse) return [];
    // Up to the next specifier, so that no hole is left where this one was.
    const comma = sourceCode.getTokenAfter(specifier);
    const end =
      comma?.value === ','
        ? sourceCode.getTokenAfter(comma).range[0]
        : specifier.range[1];
    return [fixer.removeRange([specifier.range[0], end])];
  };
}

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Declare a component whose template has type parameters with craftGenericComponent.',
    },
    fixable: 'code',
    schema: [],
    messages: {
      generic:
        "craftComponent erases the type parameters of its template: `{{parameters}}` becomes `unknown` at each call. Declare it with craftGenericComponent('{{name}}', template, callProps).",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    return {
      CallExpression(node) {
        if (
          !isImportedCallee(node.callee, 'craftComponent', SOURCE, sourceCode)
        ) {
          return;
        }
        const template = node.arguments[1];
        const declared = templateFunction(template, sourceCode);
        const parameters = declared?.typeParameters?.params;
        if (!parameters?.length) return;

        const [name] = node.arguments;
        // Only a rewrite that changes no other line: a named import, a local
        // component that is only called, nothing piped or sealed onto it.
        const imports =
          node.callee.type === 'Identifier' &&
          node.arguments.length === 2 &&
          !node.typeArguments &&
          isOnlyCalled(node, sourceCode)
            ? importFix(node, sourceCode)
            : undefined;

        context.report({
          node: template,
          messageId: 'generic',
          data: {
            name: typeof name.value === 'string' ? name.value : 'Name',
            parameters: parameters
              .map((parameter) => sourceCode.getText(parameter.name))
              .join(', '),
          },
          fix: imports
            ? (fixer) => [
                ...imports(fixer),
                fixer.replaceText(node.callee, 'craftGenericComponent'),
                fixer.insertTextAfter(template, ', callProps'),
              ]
            : null,
        });
      },
    };
  },
};
