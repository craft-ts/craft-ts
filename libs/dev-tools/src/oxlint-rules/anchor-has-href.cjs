'use strict';

const {
  hasProp,
  staticPropString,
  hasCraftRouterLinkPipe,
  hyperscriptOf,
} = require('./hyperscript-walk.cjs');

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require href or a navigation name on anchors, or an interactive role plus keyboard handling if the element is a button in disguise.',
    },
    schema: [],
    messages: {
      missingHref:
        '<a> must have href, name its navigation (a("back", {}, …)), or have role="button" with click and keydown (prefer a real <button>).',
    },
  },
  create(context) {
    const { parseHyperscriptCall } = hyperscriptOf(context);
    return {
      CallExpression(node) {
        const call = parseHyperscriptCall(node);
        if (!call || call.tag !== 'a') return;
        // A named link asks its route for the address: the types check the answer.
        if (call.name) return;
        if (hasProp(call.props, 'href') || hasCraftRouterLinkPipe(node)) return;
        const role = staticPropString(call.props, 'role');
        const hasClick =
          hasProp(call.props, 'click') || hasProp(call.props, 'onClick');
        const hasKey =
          hasProp(call.props, 'keydown') ||
          hasProp(call.props, 'onKeydown') ||
          hasProp(call.props, 'keypress');
        if (role === 'button' && hasClick && hasKey) return;
        context.report({ node, messageId: 'missingHref' });
      },
    };
  },
};
