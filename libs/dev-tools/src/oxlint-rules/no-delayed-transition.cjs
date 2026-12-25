/**
 * A delay built from `delay`, `debounce`, `timer` or `interval` does not know
 * about the step that armed it: it keeps running after the machine has left,
 * and then moves the machine from wherever it is. `stepHeldFor` is cancelled
 * when the step is left.
 *
 * Syntax only: a delayed source built in the machine context or imported from
 * another file is not seen.
 */
const { findDelayedTransition } = require('./delayed-transition-utils.cjs');

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow a delayed stream that moves a craftStateMachine: use stepHeldFor, which is cancelled when the step is left.',
    },
    schema: [],
    messages: {
      // The step to name is the one being left, not the `transitionStep` this
      // code is in: that one is the step being entered.
      delayed:
        "'{{operator}}' keeps running after the machine has left the step that was waiting. Use stepHeldFor(step, ms) with the name of the step to leave, or justify disabling this rule if the delay does not depend on a step.",
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();

    return {
      CallExpression(node) {
        const delayed = findDelayedTransition(node, sourceCode);
        if (!delayed) return;
        context.report({
          node: delayed.node,
          messageId: 'delayed',
          data: { operator: delayed.name },
        });
      },
    };
  },
};
