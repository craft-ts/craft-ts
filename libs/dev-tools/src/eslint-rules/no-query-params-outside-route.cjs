const TEST_FILE =
  /(?:^|[\\/])__tests__(?:[\\/]|$)|\.(?:spec|test)\.[cm]?[jt]sx?$/;

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Declare query params with routeQueryParams in the queryParams array of the route that owns them, not with a free queryParams(...) call.',
      url: 'https://craft-ts.github.io/craft/guide/routing/eslint-rules#declare-query-params-on-their-route',
    },
    schema: [],
    messages: {
      declareOnRoute:
        'Declare these query params on their route: `routeQueryParams(...)` listed in the `queryParams` array of `craftRoute(...)`, and read with `yield* definition()`. The route then types its navigation, owns its keys, and stays declarative. A URL state that belongs to no route keeps this call with an `eslint-disable-next-line {{rule}} -- <reason>`.',
    },
  },

  create(context) {
    const filename = context.filename ?? context.getFilename();
    if (filename.startsWith('<') || TEST_FILE.test(filename)) return {};

    const localNames = new Set();
    const namespaces = new Set();

    return {
      ImportDeclaration(node) {
        if (!/^@craft-ts\/core(?:\/|$)/.test(String(node.source.value))) return;
        for (const specifier of node.specifiers) {
          if (
            specifier.type === 'ImportSpecifier' &&
            specifier.imported.type === 'Identifier' &&
            specifier.imported.name === 'queryParams'
          ) {
            localNames.add(specifier.local.name);
          }
          if (specifier.type === 'ImportNamespaceSpecifier') {
            namespaces.add(specifier.local.name);
          }
        }
      },
      CallExpression(node) {
        const { callee } = node;
        const isQueryParams =
          (callee.type === 'Identifier' && localNames.has(callee.name)) ||
          (callee.type === 'MemberExpression' &&
            !callee.computed &&
            callee.object.type === 'Identifier' &&
            namespaces.has(callee.object.name) &&
            callee.property.type === 'Identifier' &&
            callee.property.name === 'queryParams');
        if (!isQueryParams) return;
        context.report({
          node,
          messageId: 'declareOnRoute',
          data: { rule: 'craft-ts/no-query-params-outside-route' },
        });
      },
    };
  },
};
