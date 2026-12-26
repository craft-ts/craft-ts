/**
 * A timer or interval started by an event cannot be started again: when the
 * application is rebuilt from its state (hot update, restored session), the
 * state comes back and the event does not. The stream has to start from the
 * state that says it is running.
 */
const {
  calleeName,
  createCoreImportTracker,
  unwrap,
  walk,
} = require('./declarative-pattern-utils.cjs');
const { findVariable } = require('./craft-handle-utils.cjs');
const { findDelayedTransition } = require('./delayed-transition-utils.cjs');

const TIMERS = new Set(['timer', 'interval']);

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow a timer or interval piped from a source$: derive it from the state that says it is running, with toStream(state).',
    },
    schema: [],
    messages: {
      eventStarted:
        "'{{timer}}' only starts when '{{source}}' emits: restoring state does not emit that event again. If the timer must resume, keep what is running in a state and start the timer from it, in the insertion that must react: on$(toStream(thatState).pipe(switchMap((running) => (running ? {{timer}}(...) : never()))), ...).",
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const core = createCoreImportTracker();

    const isEventSource = (identifier) => {
      const variable = findVariable(identifier, sourceCode);
      let init = variable?.defs[0]?.node?.init;
      if (!init) return false;
      init = unwrap(init);
      if (init.type === 'YieldExpression') init = unwrap(init.argument);
      return (
        init?.type === 'CallExpression' &&
        core.resolve(calleeName(init) ?? '') === 'source$'
      );
    };

    const started = [];
    /** Timers that move a machine: no-delayed-transition reports them. */
    const moving = new Set();

    return {
      ImportDeclaration: core.ImportDeclaration,

      CallExpression(node) {
        const delayed = findDelayedTransition(node, sourceCode);
        if (delayed) moving.add(delayed.node);
      },

      'CallExpression[callee.property.name="pipe"]'(node) {
        const source = node.callee.object;
        if (source.type !== 'Identifier' || !isEventSource(source)) return;
        for (const operator of node.arguments) {
          walk(operator, (child) => {
            if (child.type !== 'CallExpression') return;
            if (child.callee.type !== 'Identifier') return;
            const specifier = findVariable(child.callee, sourceCode)?.defs.find(
              ({ type, node, parent }) =>
                type === 'ImportBinding' &&
                node.type === 'ImportSpecifier' &&
                parent?.source.value === '@craft-ts/stream',
            )?.node;
            const timer = specifier?.imported.name;
            if (!TIMERS.has(timer)) return;
            started.push({ node: child, timer, source: source.name });
          });
        }
      },

      'Program:exit'() {
        for (const { node, timer, source } of started) {
          if (moving.has(node)) continue;
          context.report({
            node,
            messageId: 'eventStarted',
            data: { timer, source },
          });
        }
      },
    };
  },
};
