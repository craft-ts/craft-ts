'use strict';

const {
  property,
  hasProp,
  staticPropString,
  hasCraftRouterLinkPipe,
  hyperscriptOf,
} = require('./hyperscript-walk.cjs');

/** An `href` written `undefined` is no address: the types say the same. */
function hasAddress(props) {
  const href = property(props, 'href');
  return (
    !!href &&
    !(href.value.type === 'Identifier' && href.value.name === 'undefined')
  );
}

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
        '<a> must have href, name its navigation (a("back", {}, …)), be followed by .pipe(CraftRouterLink({ to: … })), or have role="button" with click and keydown (prefer a real <button>).',
      hrefInAttrs:
        'Write href beside attrs, a({ href: … }, …): inside attrs, the types do not see the address of the link and refuse it.',
    },
  },
  create(context) {
    const { parseHyperscriptCall } = hyperscriptOf(context);
    return {
      CallExpression(node) {
        const call = parseHyperscriptCall(node);
        if (!call || call.tag !== 'a') return;
        const attrs = property(call.props, 'attrs');
        if (attrs && hasProp(attrs.value, 'href')) {
          context.report({
            node: property(attrs.value, 'href'),
            messageId: 'hrefInAttrs',
          });
          return;
        }
        // A named link asks its route for the address: the types check the answer.
        if (call.name) return;
        if (hasAddress(call.props) || hasCraftRouterLinkPipe(node)) return;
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
