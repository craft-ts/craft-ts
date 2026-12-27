/**
 * A listener added by a service, a component or an effect has to be removable.
 * When the owner is created again (route left and reopened, dependency of an
 * effect changed, application rebuilt) a listener that stays is added a second
 * time, and the first one keeps its whole owner alive.
 */
const { COMPONENT_FACTORIES } = require('./component-factory-utils.cjs');
const {
  calleeName,
  createCoreImportTracker,
  findProperty,
  propertyName,
  unwrap,
  walk,
} = require('./declarative-pattern-utils.cjs');

const OWNERS = new Set([
  'craftService',
  ...COMPONENT_FACTORIES,
  'craftDirective',
  'craftEffect',
]);

const memberName = (call) =>
  call.callee.type === 'MemberExpression' && !call.callee.computed
    ? propertyName(call.callee.property)
    : undefined;

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require a listener added in a Craft service, component or effect to be removable.',
    },
    schema: [],
    messages: {
      notRemoved:
        'No cleanup was found for this listener. If its target outlives the owner, recreating the owner can register it again. Add it in a craftEffect and call removeEventListener with the same event and handler in onCleanup, pass { signal } of an AbortController aborted in onCleanup, or use fromEvent(target, type) from @craft-ts/stream.',
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const core = createCoreImportTracker();
    const textOf = (node) => (node ? sourceCode.getText(node) : '');

    /** Use the nearest owner: another effect may clean up at a different time. */
    const ownerOf = (node) => {
      for (let current = node.parent; current; current = current.parent) {
        if (
          current.type === 'CallExpression' &&
          current.callee.type === 'Identifier' &&
          OWNERS.has(core.resolve(calleeName(current) ?? ''))
        )
          return current;
      }
      return undefined;
    };

    const removedBySignal = (options) => {
      if (!options) return false;
      const value = unwrap(options);
      if (value.type !== 'ObjectExpression') return false;
      const signal = unwrap(findProperty(value, 'signal')?.value);
      const once = unwrap(findProperty(value, 'once')?.value);
      return Boolean(
        (signal &&
          !(signal.type === 'Literal' && signal.value == null) &&
          !(signal.type === 'Identifier' && signal.name === 'undefined')) ||
          (once?.type === 'Literal' && once.value === true),
      );
    };

    return {
      ImportDeclaration: core.ImportDeclaration,

      CallExpression(node) {
        if (memberName(node) !== 'addEventListener') return;
        const owner = ownerOf(node);
        if (!owner) return;
        const [type, handler, options] = node.arguments;
        if (removedBySignal(options)) return;
        // Only a handler that has a name can be handed to removeEventListener.
        let removed = false;
        if (
          handler?.type === 'Identifier' ||
          handler?.type === 'MemberExpression'
        ) {
          walk(owner, (child) => {
            if (
              child.type === 'CallExpression' &&
              child !== owner &&
              OWNERS.has(core.resolve(calleeName(child) ?? ''))
            )
              return false;
            if (
              child.type === 'CallExpression' &&
              memberName(child) === 'removeEventListener' &&
              textOf(child.callee.object) === textOf(node.callee.object) &&
              textOf(child.arguments[0]) === textOf(type) &&
              textOf(child.arguments[1]) === textOf(handler)
            )
              removed = true;
          });
        }
        if (!removed) context.report({ node, messageId: 'notRemoved' });
      },
    };
  },
};
