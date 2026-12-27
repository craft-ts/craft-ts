'use strict';

const {
  NONINTERACTIVE_TAGS,
  INTERACTIVE_TAGS,
  INTERACTIVE_ROLES,
  COMPOSITE_ROLES,
} = require('./html-helpers.cjs');
const {
  hasProp,
  staticPropString,
  property,
  walk,
  hyperscriptOf,
} = require('./hyperscript-walk.cjs');

const INTERACTION_PROPS = new Set([
  'click',
  'onClick',
  'keydown',
  'onKeydown',
  'keyup',
  'onKeyup',
  'keypress',
  'onKeypress',
]);

function hasInteraction(props) {
  if (!props || props.type !== 'ObjectExpression') return false;
  return props.properties.some((entry) => {
    if (entry.type !== 'Property' || entry.computed) return false;
    const name =
      entry.key.type === 'Identifier'
        ? entry.key.name
        : entry.key.type === 'Literal'
          ? String(entry.key.value)
          : '';
    return INTERACTION_PROPS.has(name);
  });
}

function hasTabIndex(props) {
  return hasProp(props, 'tabIndex') || hasProp(props, 'tabindex');
}

function isFocusable(call) {
  if (hasTabIndex(call.props)) return true;
  if (!INTERACTIVE_TAGS.has(call.tag)) return false;
  return call.tag !== 'a' || hasProp(call.props, 'href');
}

/** A focusable element written inside `children`, rows and blocks included. */
function hasFocusableDescendant(children, sourceCode, parseHyperscriptCall) {
  let found = false;
  walk(children, sourceCode, (node) => {
    if (found) return 'skip';
    if (node.type !== 'CallExpression') return undefined;
    const call = parseHyperscriptCall(node);
    if (call && isFocusable(call)) found = true;
    return undefined;
  });
  return found;
}

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Forbid click/keydown on non-interactive elements unless they have an interactive role and tabIndex.',
    },
    schema: [],
    messages: {
      noninteractive:
        'Do not add {{handler}} to <{{tag}}>. Use a button/a, or add an interactive role plus tabIndex. A composite widget (tree, grid, tablist…) may instead set aria-activedescendant or hold a focusable element.',
    },
  },
  create(context) {
    const { parseHyperscriptCall } = hyperscriptOf(context);
    return {
      CallExpression(node) {
        const call = parseHyperscriptCall(node);
        if (!call || !call.tag || !NONINTERACTIVE_TAGS.has(call.tag)) return;
        if (!hasInteraction(call.props)) return;
        const role = staticPropString(call.props, 'role');
        if (role && INTERACTIVE_ROLES.has(role)) {
          if (hasTabIndex(call.props)) return;
          if (
            COMPOSITE_ROLES.has(role) &&
            (hasProp(call.props, 'aria-activedescendant') ||
              hasFocusableDescendant(
                call.children,
                context.sourceCode,
                parseHyperscriptCall,
              ))
          ) {
            return;
          }
        }
        const handler = property(call.props, 'click')
          ? 'click'
          : property(call.props, 'keydown')
            ? 'keydown'
            : 'keyboard/pointer handlers';
        context.report({
          node,
          messageId: 'noninteractive',
          data: { tag: call.tag, handler },
        });
      },
    };
  },
};
