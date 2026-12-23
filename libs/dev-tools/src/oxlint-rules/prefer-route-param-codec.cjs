const { withTypes } = require('./rule-types.cjs');
const ts = require('typescript');
const { unwrap } = require('./craft-service-exposure-utils.cjs');

// `pathParams` and `queryParams` refs carry a type-only brand. TypeScript
// stores a name that starts with `__` escaped (`___pathParamName`), so the
// brands are compared through `getName()`, which unescapes it.
const BRANDS = new Map([
  ['__pathParamName', 'path'],
  ['__queryParamsRef', 'query'],
]);

const GLOBAL_CASTS = new Set(['Number', 'parseInt', 'parseFloat', 'Boolean']);
const STATIC_CASTS = new Map([
  ['Number', new Set(['parseInt', 'parseFloat'])],
  ['JSON', new Set(['parse'])],
]);

/** `Number(…)`, `JSON.parse(…)`, …: the name written, or undefined. */
function castName(call) {
  const { callee } = call;
  if (callee.type === 'Identifier') {
    return GLOBAL_CASTS.has(callee.name) ? callee.name : undefined;
  }
  if (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.object.type === 'Identifier' &&
    callee.property.type === 'Identifier' &&
    STATIC_CASTS.get(callee.object.name)?.has(callee.property.name)
  ) {
    return `${callee.object.name}.${callee.property.name}`;
  }
  return undefined;
}

function strip(node) {
  let current = unwrap(node);
  while (current?.type === 'ChainExpression')
    current = unwrap(current.expression);
  return current;
}

/** The object a reader is read from: `address` for `address.page`. */
function readerRoot(callee) {
  let current = strip(callee);
  while (current?.type === 'MemberExpression') current = strip(current.object);
  return current;
}

module.exports = withTypes({
  meta: {
    type: 'problem',
    docs: {
      description:
        'Cast a route parameter in its codec, not with Number, parseInt, parseFloat, JSON.parse or Boolean at the read.',
      url: 'https://craft-ts.github.io/craft/guide/routing/oxlint-rules#cast-a-route-parameter-in-its-codec',
    },
    schema: [],
    messages: {
      castPathParam:
        "`{{cast}}` casts a path parameter after it was read. Give `pathParams({{name}}, { codec })` a `decode` that throws or returns a `craftException`: a segment that does not decode reaches the route's `handleExceptions` as a `PathParamDecodeError` (or your own exception) before the page runs, and the page reads the decoded type with no cast.",
      castQueryParam:
        '`{{cast}}` casts a query parameter after it was read. Put the cast in the `codec` of its entry in `queryParams(…, { state })`: a value that does not decode falls back to `fallbackValue` and is listed in the `exceptions` of the `queryParams` (never a route exception), and the page reads the decoded type with no cast.',
      missingTypeInfo:
        'This rule requires TypeScript type information to recognise a read of pathParams or queryParams.',
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const parserServices = sourceCode.parserServices ?? context.parserServices;
    const checker = parserServices?.program?.getTypeChecker?.();
    const nodeMap = parserServices?.esTreeNodeToTSNodeMap;

    if (!checker || !nodeMap) {
      return {
        Program(node) {
          context.report({ node, messageId: 'missingTypeInfo' });
        },
      };
    }

    const typeOf = (node) => {
      const tsNode = nodeMap.get(node);
      return tsNode ? checker.getTypeAtLocation(tsNode) : undefined;
    };

    /** The brand a type carries: `{ kind, name }`, or undefined. */
    function brandOf(type, seen = new Set()) {
      if (!type || seen.has(type)) return undefined;
      seen.add(type);
      if (type.isUnion?.() || type.isIntersection?.()) {
        for (const part of type.types) {
          const found = brandOf(part, seen);
          if (found) return found;
        }
        return undefined;
      }
      for (const property of checker.getPropertiesOfType(type)) {
        const kind = BRANDS.get(property.getName());
        if (kind) return { kind, property };
      }
      return undefined;
    }

    /** The name of the path parameter a ref was declared for, as written. */
    function pathParamName(brand, node) {
      const tsNode = nodeMap.get(node);
      if (!tsNode) return '…';
      const type = checker.getNonNullableType(
        checker.getTypeOfSymbolAtLocation(brand.property, tsNode),
      );
      return type.isStringLiteral() ? `'${type.value}'` : '…';
    }

    function isStringLike(type) {
      if (!type) return false;
      if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return true;
      if (type.isUnion()) {
        const parts = type.types.filter(
          (part) =>
            !(part.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)),
        );
        return parts.length > 0 && parts.every(isStringLike);
      }
      return Boolean(type.flags & ts.TypeFlags.StringLike);
    }

    /**
     * The brand of the route parameter an expression reads, if it reads one:
     * `yield* userId()`, `yield* address.page()`, either of them behind a
     * `??`, or a `const` bound to one.
     */
    function routeParamRead(expression, seen = new Set()) {
      const node = strip(expression);
      if (!node || seen.has(node)) return undefined;
      seen.add(node);
      if (node.type === 'YieldExpression' && node.delegate) {
        const call = strip(node.argument);
        if (call?.type !== 'CallExpression' || call.arguments.length > 0) {
          return undefined;
        }
        const root = readerRoot(call.callee);
        const brand = root ? brandOf(typeOf(root)) : undefined;
        return brand ? { ...brand, root } : undefined;
      }
      if (node.type === 'LogicalExpression') {
        return (
          routeParamRead(node.left, seen) ?? routeParamRead(node.right, seen)
        );
      }
      if (node.type === 'Identifier') {
        const variable = findVariable(node);
        const definition = variable?.defs[0];
        return definition?.type === 'Variable' &&
          definition.parent?.kind === 'const' &&
          definition.node.init
          ? routeParamRead(definition.node.init, seen)
          : undefined;
      }
      return undefined;
    }

    function findVariable(identifier) {
      for (
        let scope = sourceCode.getScope(identifier);
        scope;
        scope = scope.upper
      ) {
        const variable = scope.set.get(identifier.name);
        if (variable) return variable;
      }
      return undefined;
    }

    return {
      CallExpression(node) {
        const cast = castName(node);
        if (!cast || node.arguments.length === 0) return;
        const [argument] = node.arguments;
        const read = routeParamRead(argument);
        if (!read || !isStringLike(typeOf(strip(argument)))) return;

        context.report({
          node,
          messageId: read.kind === 'path' ? 'castPathParam' : 'castQueryParam',
          data: {
            cast,
            name: read.kind === 'path' ? pathParamName(read, read.root) : '',
          },
        });
      },
    };
  },
});
