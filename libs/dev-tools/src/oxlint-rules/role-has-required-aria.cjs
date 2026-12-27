'use strict';

const ariaQuery = require('aria-query');
const {
  hasProp,
  staticPropString,
  hyperscriptOf,
} = require('./hyperscript-walk.cjs');

/**
 * Roles whose required state a native `<input>` already carries (`checked`,
 * `value`): an `aria-*` written beside it could only contradict it.
 */
const NATIVE_STATE_ROLES = new Map([
  ['checkbox', new Set(['switch', 'menuitemcheckbox'])],
  ['radio', new Set(['radio', 'menuitemradio'])],
  ['range', new Set(['slider'])],
]);

function hasNativeState(call, role) {
  if (call.tag !== 'input') return false;
  const type = staticPropString(call.props, 'type');
  return NATIVE_STATE_ROLES.get(type)?.has(role) ?? false;
}

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Require ARIA properties that a role declares as required.',
    },
    schema: [],
    messages: {
      missing: 'role="{{role}}" requires {{prop}}.',
    },
  },
  create(context) {
    const { parseHyperscriptCall } = hyperscriptOf(context);
    return {
      CallExpression(node) {
        const call = parseHyperscriptCall(node);
        if (!call) return;
        const role = staticPropString(call.props, 'role');
        if (!role || hasNativeState(call, role)) return;
        const definition = ariaQuery.roles.get(role);
        if (!definition?.requiredProps) return;
        for (const prop of Object.keys(definition.requiredProps)) {
          if (hasProp(call.props, prop)) continue;
          context.report({
            node,
            messageId: 'missing',
            data: { role, prop },
          });
        }
      },
    };
  },
};
