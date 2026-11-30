/**
 * Navigation is an answer to a user gesture, or a route invariant. When code
 * navigates because a value changed (a session appeared, an entity vanished,
 * a wizard finished), the condition belongs to the route: a `canActivate`
 * guard that reads the value stays live while the page is shown, and its
 * `handleExceptions` redirects. The page then never navigates by hand, the
 * rule holds for every way of reaching the page (link, back button, reload),
 * and the redirect is typed.
 */
const {
  RESOURCE_PRIMITIVES,
  calleeName,
  createCoreImportTracker,
  findProperty,
  isFunction,
  unwrap,
} = require('./declarative-pattern-utils.cjs');

const NAVIGATION_METHODS = new Set(['navigate', 'navigateByUrl']);
/** Callbacks that run because a reactive value changed. */
const REACTION_CALLS = new Set([
  'afterRecomputation',
  'on$',
  'craftEffect',
  'craftWatch',
]);
/** Config keys that make a loader run again when a value changes. */
const REACTIVE_TRIGGERS = new Set(['params', 'method']);

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Disallow navigating from a reaction to state; express the condition as a live route guard.',
    },
    schema: [],
    messages: {
      reaction:
        'This navigation runs because {{trigger}} changed. A page that must be left when a value changes states a route invariant: read the value in a canActivate guard (guards stay live while the page is shown) and redirect from the route\'s handleExceptions, instead of navigating from {{where}}.',
    },
  },

  create(context) {
    const imports = createCoreImportTracker();
    const sourceCode = context.sourceCode ?? context.getSourceCode();

    return {
      ImportDeclaration: imports.ImportDeclaration,

      CallExpression(node) {
        if (!isNavigation(node)) return;
        const reaction = findReaction(sourceCode.getAncestors(node), node);
        if (!reaction) return;
        context.report({ node, messageId: 'reaction', data: reaction });
      },
    };

    function isNavigation(call) {
      const callee = unwrap(call.callee);
      if (callee?.type === 'Identifier') return callee.name === 'navigate';
      return NAVIGATION_METHODS.has(calleeName(call));
    }

    function findReaction(ancestors, start) {
      let child = start;
      for (let index = ancestors.length - 1; index >= 0; index -= 1) {
        const ancestor = ancestors[index];
        if (isFunction(child)) {
          const found =
            reactionCallback(ancestor, child) ?? reactiveLoader(ancestors, index, child);
          if (found) return found;
        }
        child = ancestor;
      }
      return undefined;
    }

    // `afterRecomputation(session, () => navigate(...))`
    function reactionCallback(parent, fn) {
      if (parent.type !== 'CallExpression') return undefined;
      const name = calleeName(parent);
      if (!name || !REACTION_CALLS.has(imports.resolve(name))) return undefined;
      const resolved = imports.resolve(name);
      const watchesItsReads =
        resolved === 'craftEffect' || resolved === 'craftWatch';
      if (
        !watchesItsReads &&
        parent.arguments[0] === fn &&
        parent.arguments.length > 1
      ) {
        return undefined;
      }
      return {
        trigger: watchesItsReads
          ? 'a value it reads'
          : describe(parent.arguments[0], 'its source'),
        where: resolved,
      };
    }

    // `asyncProcess('leave', { method: afterRecomputation(...), loader() { navigate } })`
    function reactiveLoader(ancestors, index, fn) {
      const property = ancestors[index];
      if (
        property.type !== 'Property' ||
        property.value !== fn ||
        property.key.type !== 'Identifier' ||
        property.key.name !== 'loader'
      ) {
        return undefined;
      }
      const config = ancestors[index - 1];
      const primitive = ancestors[index - 2];
      if (config?.type !== 'ObjectExpression') return undefined;
      if (primitive?.type !== 'CallExpression') return undefined;
      const primitiveName = calleeName(primitive);
      if (!primitiveName || !RESOURCE_PRIMITIVES.has(imports.resolve(primitiveName))) {
        return undefined;
      }
      for (const key of REACTIVE_TRIGGERS) {
        const trigger = findProperty(config, key);
        if (!trigger) continue;
        const value = unwrap(trigger.value);
        // A method that maps call arguments is a gesture, not a reaction.
        if (key === 'method' && !isReactionCall(value)) continue;
        return {
          trigger: describe(
            key === 'method' ? value.arguments[0] : value,
            `its ${key}`,
          ),
          where: `the loader of ${imports.resolve(primitiveName)}`,
        };
      }
      return undefined;
    }

    function isReactionCall(node) {
      if (node?.type !== 'CallExpression') return false;
      const name = calleeName(node);
      return Boolean(name && REACTION_CALLS.has(imports.resolve(name)));
    }

    function describe(node, fallback) {
      if (!node || isFunction(node)) return fallback;
      const text = sourceCode.getText(node);
      return text.length <= 40 ? `'${text}'` : fallback;
    }
  },
};
