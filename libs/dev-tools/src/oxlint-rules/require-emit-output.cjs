const { withTypes } = require('./rule-types.cjs');
const { findVariable } = require('./craft-handle-utils.cjs');
const { propertyName } = require('./declarative-pattern-utils.cjs');

/** The brand `Output<Handler>` puts on a component output, read from types. */
const OUTPUT_BRAND = 'OUTPUT_BRAND';
const HELPER = 'emitOutput';
const HELPER_MODULE = '@craft-ts/core';

module.exports = withTypes({
  meta: {
    type: 'problem',
    fixable: 'code',
    docs: {
      description:
        'Require component outputs to be called with yield* emitOutput(...), so a generator handler runs.',
      url: 'https://craft-ts.github.io/craft/guide/components/#outputs',
    },
    schema: [],
    messages: {
      direct:
        'Calling the output {{output}} drops a generator handler without running it. Write `yield* emitOutput({{output}}, …)`.',
      outsideGenerator:
        'Calling the output {{output}} drops a generator handler without running it. Make the enclosing function a generator (`function*`) and write `yield* emitOutput({{output}}, …)`. A listener or subscriber that cannot be one runs `craftUse(emitOutput({{output}}, …))`.',
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const found = [];
    let services;

    function isOutput(callee) {
      services ??= sourceCode.parserServices ?? {};
      const checker = services.program?.getTypeChecker?.();
      const tsNode = services.esTreeNodeToTSNodeMap?.get(callee);
      if (!checker || !tsNode) return false;
      return checker
        .getTypeAtLocation(tsNode)
        .getNonNullableType()
        .getProperties()
        .some((property) => property.getName().includes(OUTPUT_BRAND));
    }

    return {
      CallExpression(node) {
        const { callee } = node;
        // An output is an input of the component: a member or a binding.
        if (
          !isDelegated(node) &&
          comesFromParameter(callee, sourceCode) &&
          isOutput(callee)
        ) {
          found.push(node);
        }
      },

      'Program:exit'(program) {
        const fixable = found.filter(canRewrite);
        const plan = planFix(sourceCode, program, fixable);
        let first = true;
        for (const node of found) {
          context.report({
            node,
            messageId: isInGenerator(node) ? 'direct' : 'outsideGenerator',
            data: { output: sourceCode.getText(node.callee) },
            fix:
              plan && fixable.includes(node)
                ? (fixer) => {
                    // One fix carries every call of the file and the import, so
                    // a single pass leaves code that compiles.
                    if (!first) return null;
                    first = false;
                    return plan(fixer);
                  }
                : null,
          });
        }
      },
    };
  },
});

/**
 * Whether the callee is a parameter, a member of one, or destructured from one.
 * Only those can be an output, and reading a type is the costly step.
 */
function comesFromParameter(expression, sourceCode, seen = new Set()) {
  let current = expression;
  while (
    current?.type === 'MemberExpression' ||
    current?.type === 'ChainExpression' ||
    current?.type === 'TSNonNullExpression'
  ) {
    current = current.object ?? current.expression;
  }
  if (current?.type !== 'Identifier') return false;
  const variable = findVariable(current, sourceCode);
  if (!variable || seen.has(variable)) return false;
  seen.add(variable);
  return variable.defs.some(
    (definition) =>
      definition.type === 'Parameter' ||
      (definition.type === 'Variable' &&
        comesFromParameter(definition.node.init, sourceCode, seen)),
  );
}

/** `yield* output(...)` already runs what the handler returns. */
function isDelegated(node) {
  const parent =
    node.parent.type === 'ChainExpression' ? node.parent.parent : node.parent;
  return parent.type === 'YieldExpression' && parent.delegate;
}

/**
 * `yield*` is only valid in a generator, and `emitOutput` answers nothing: the
 * call is rewritten where its value is dropped.
 */
function canRewrite(node) {
  const parent =
    node.parent.type === 'ChainExpression' ? node.parent.parent : node.parent;
  if (parent.type !== 'ExpressionStatement' || !isInGenerator(node)) {
    return false;
  }
  // `output?.(next())` skips its arguments when there is no output; a helper
  // call would not.
  return !(node.optional && node.arguments.some(hasEffect));
}

function hasEffect(node) {
  return !['Identifier', 'Literal'].includes(node.type);
}

function isInGenerator(node) {
  for (let current = node.parent; current; current = current.parent) {
    if (
      current.type === 'FunctionDeclaration' ||
      current.type === 'FunctionExpression' ||
      current.type === 'ArrowFunctionExpression'
    ) {
      return current.generator === true;
    }
  }
  return false;
}

function planFix(sourceCode, program, fixable) {
  if (fixable.length === 0) return null;
  const imports = program.body.filter(
    (statement) =>
      statement.type === 'ImportDeclaration' && statement.importKind !== 'type',
  );
  const existing = imports
    .filter((declaration) => declaration.source.value === HELPER_MODULE)
    .flatMap((declaration) => declaration.specifiers)
    .find(
      (specifier) =>
        specifier.type === 'ImportSpecifier' &&
        specifier.importKind !== 'type' &&
        propertyName(specifier.imported) === HELPER,
    );
  // `emitOutput` is something else in this file: leave the calls to the author.
  if (!existing && sourceCode.getScope(program).set.has(HELPER)) return null;
  const helper = existing?.local.name ?? HELPER;
  const target = imports.find(
    (declaration) =>
      declaration.source.value === HELPER_MODULE &&
      declaration.specifiers.at(-1)?.type === 'ImportSpecifier',
  );

  return (fixer) => {
    const fixes = fixable.map((node) => {
      const operands = [node.callee, ...node.arguments]
        .map((operand) => sourceCode.getText(operand))
        .join(', ');
      const call = node.parent.type === 'ChainExpression' ? node.parent : node;
      return fixer.replaceText(call, `yield* ${helper}(${operands})`);
    });
    if (existing) return fixes;
    const statement = `import { ${HELPER} } from '${HELPER_MODULE}';`;
    if (target) {
      fixes.push(
        fixer.insertTextAfter(target.specifiers.at(-1), `, ${HELPER}`),
      );
    } else if (imports.length) {
      fixes.push(fixer.insertTextAfter(imports.at(-1), `\n${statement}`));
    } else {
      fixes.push(fixer.insertTextBefore(program.body[0], `${statement}\n`));
    }
    return fixes;
  };
}
