/**
 * A delay built from `delay`, `debounce`, `timer` or `interval` does not know
 * about the step that armed it: it keeps running after the machine has left,
 * and then moves the machine from wherever it is. `stepHeldFor` is cancelled
 * when the step is left.
 *
 * Syntax only: a delayed source built in the machine context or imported from
 * another file is not seen.
 */
const {
  isFunction,
  propertyName,
  unwrap,
  walk,
} = require('./declarative-pattern-utils.cjs');
const { findVariable } = require('./craft-handle-utils.cjs');
const {
  isImportedCallee,
  isInTransitionStep,
} = require('./transition-step-utils.cjs');

const CORE_PACKAGE = '@craft-ts/core';
const STREAM_PACKAGE = '@craft-ts/stream';
const DELAYS = ['delay', 'debounce', 'timer', 'interval'];

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow a delayed stream that moves a craftStateMachine: use stepHeldFor, which is cancelled when the step is left.',
    },
    schema: [],
    messages: {
      delayed:
        "'{{operator}}' keeps running after the machine has left the step. Use stepHeldFor('{{step}}', ms), or justify disabling this rule if the delay does not depend on the step.",
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();

    return {
      CallExpression(node) {
        if (
          !isImportedCallee(node.callee, 'on$', CORE_PACKAGE, sourceCode) ||
          !isInTransitionStep(node, sourceCode)
        ) {
          return;
        }
        const [source, reaction] = node.arguments;
        if (!source || !isFunction(unwrap(reaction))) return;

        const step = enclosingStep(node);
        if (!step?.transit || !calls(unwrap(reaction), step.transit)) return;

        const delayed = findDelay(followConst(unwrap(source)));
        if (!delayed) return;

        context.report({
          node: delayed.node,
          messageId: 'delayed',
          data: { operator: delayed.name, step: step.name },
        });
      },
    };

    /** The step `node` belongs to, and the variable its machine moves with. */
    function enclosingStep(node) {
      let current = node.parent;
      while (
        current &&
        !(
          current.type === 'CallExpression' &&
          isImportedCallee(
            current.callee,
            'transitionStep',
            CORE_PACKAGE,
            sourceCode,
          )
        )
      ) {
        current = current.parent;
      }
      if (!current) return undefined;

      const name =
        current.parent?.type === 'Property'
          ? (propertyName(current.parent.key) ?? '<step>')
          : '<step>';
      let owner = current.parent;
      while (owner && !isFunction(owner)) owner = owner.parent;
      const parameter = owner?.params[1];
      return {
        name,
        transit:
          parameter?.type === 'Identifier'
            ? findVariable(parameter, sourceCode)
            : undefined,
      };
    }

    function calls(root, variable) {
      let found = false;
      walk(root, (child) => {
        if (
          child.type === 'CallExpression' &&
          child.callee.type === 'Identifier' &&
          findVariable(child.callee, sourceCode) === variable
        ) {
          found = true;
        }
      });
      return found;
    }

    /** `const x = <source>; on$(x, ...)` → `<source>`, one level. */
    function followConst(expression) {
      if (expression?.type !== 'Identifier') return expression;
      const definition = findVariable(expression, sourceCode)?.defs[0];
      if (definition?.type !== 'Variable') return expression;
      return unwrap(definition.node.init) ?? expression;
    }

    /** The first delaying operator of a source that goes through `.pipe(...)`. */
    function findDelay(source) {
      let piped = false;
      let delayed;
      walk(source, (child) => {
        if (child.type !== 'CallExpression') return;
        if (
          child.callee.type === 'MemberExpression' &&
          propertyName(child.callee.property) === 'pipe'
        ) {
          piped = true;
        }
        const name = DELAYS.find((each) =>
          isImportedCallee(child.callee, each, STREAM_PACKAGE, sourceCode),
        );
        if (name) delayed ??= { name, node: child };
      });
      return piped ? delayed : undefined;
    }
  },
};
