const {
  insertionArgumentsOf,
  isFunctionNode,
  resolveBinding,
} = require('./craft-insertion-utils.cjs');
const {
  createReturnRemovalFix,
  ownReturns,
} = require('./craft-yield-exposure-fix.cjs');

/**
 * An insertion exposes the named primitives it yields, exactly like a
 * `craftService` factory: it must be a generator function and never returns.
 * The one exception is an arrow whose whole body is a call to the `craftPipe`
 * of `@craft-ts/core`: it hands that generator to the primitive.
 *
 * Insertions are the insertion arguments of `state`, `query`, `mutation`,
 * `asyncProcess`, `queryParams`, `insertSelect`, `insertSelectResource` and its
 * `insertQuerySelect` / `insertMutationSelect` / `insertAsyncProcessSelect`
 * aliases, `insertByIdentifierQuery`, the form insertions
 * (`makeFormTreeInsert` included) and `craftStateMachine`, and the members of
 * `insertStatePipe`, `insertQueryPipe`, `insertQueryParamsPipe`,
 * `insertStateMachinePipe` and `craftPipe` — also when they are imported under
 * an alias or called through a namespace import. An insertion passed by name
 * is checked when it is declared in the same file.
 *
 * The autofix removes a final `return { x, y }` whose every property is a
 * shorthand of a top-level binding `const x = yield* <primitive named 'x'>`,
 * and wraps in `craftPrivate(...)` (under the file's own name for it) every
 * other delegation the body yields in any branch, loop or block: the other
 * named primitives, and any `yield*` that may yield an exposure request (a
 * helper, a service, a conditional, a variable) — with a return, none of them
 * was exposed. Only `on$(...)` and the readers of the insertion's own
 * parameters (`yield* state()`, `yield* insertions.reset()`) stay bare. Any other
 * return, and a non-generator insertion, is reported without a fix: the
 * `craft-migrate-insertions` codemod rewrites the former object syntax.
 */
module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require insertions to be generator functions that never return: an insertion exposes the named primitives it yields.',
    },
    fixable: 'code',
    schema: [],
    messages: {
      noReturn:
        "An insertion cannot return: its API is the named primitives it yields. Remove the return and yield what it exposes instead: yield* craftMethod('name', …), yield* craftComputed('name', …), yield* craftExpose('name', value); wrap what must stay internal in craftPrivate(...).",
      notGenerator:
        "An insertion must be a generator function (function* (context) { … }): its API is the named primitives it yields — yield* craftMethod('name', …), yield* craftComputed('name', …), yield* on$(source, callback) for a listener. The craft-migrate-insertions codemod converts an insertion returning an object.",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const checked = new Set();

    function check(fn) {
      if (checked.has(fn)) return;
      checked.add(fn);

      if (!fn.generator) {
        if (returnsCraftPipe(fn)) return;
        context.report({ node: fn, messageId: 'notGenerator' });
        return;
      }

      const returns = ownReturns(fn).filter((statement) => statement.argument);
      if (returns.length === 0) return;

      const fix =
        returns.length === 1
          ? createReturnRemovalFix(fn, returns[0], sourceCode)
          : undefined;
      for (const statement of returns) {
        context.report({
          node: statement,
          messageId: 'noReturn',
          fix: statement === returns[0] ? fix : undefined,
        });
      }
    }

    return {
      CallExpression(node) {
        for (const argument of insertionArgumentsOf(node)) {
          const fn = isFunctionNode(argument)
            ? argument
            : argument.type === 'Identifier'
              ? resolveLocalFunction(argument, sourceCode)
              : undefined;
          if (fn) check(fn);
        }
      },
    };
  },
};

/** `(context) => craftPipe(context, …)`: the arrow returns a generator. */
function returnsCraftPipe(fn) {
  if (fn.type !== 'ArrowFunctionExpression' || fn.async) return false;
  if (fn.body.type !== 'CallExpression') return false;
  const { callee } = fn.body;
  if (callee.type === 'Identifier') {
    const binding = resolveBinding(callee);
    return isCoreImport(binding) && binding.imported === 'craftPipe';
  }
  return (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.object.type === 'Identifier' &&
    callee.property.name === 'craftPipe' &&
    isCoreImport(resolveBinding(callee.object)) &&
    resolveBinding(callee.object).namespace
  );
}

function isCoreImport(binding) {
  return binding.kind === 'import' && binding.source === '@craft-ts/core';
}

/** The function a local `const name = function* …` / `function* name` binds. */
function resolveLocalFunction(identifier, sourceCode) {
  let scope = sourceCode.getScope ? sourceCode.getScope(identifier) : undefined;
  while (scope) {
    const variable = scope.set.get(identifier.name);
    if (variable) {
      if (variable.defs.length !== 1) return undefined;
      const definition = variable.defs[0];
      if (definition.type === 'FunctionName') return definition.node;
      if (
        definition.type === 'Variable' &&
        definition.parent?.kind === 'const' &&
        isFunctionNode(definition.node.init)
      ) {
        return definition.node.init;
      }
      return undefined;
    }
    scope = scope.upper;
  }
  return undefined;
}
