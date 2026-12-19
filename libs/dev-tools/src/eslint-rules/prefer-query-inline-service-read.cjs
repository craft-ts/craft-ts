const {
  calleeName,
  isServiceFactory,
  unwrap,
} = require('./craft-service-exposure-utils.cjs');

/** Primitives whose config carries a `params` and a `loader` callback. */
const RESOURCE_PRIMITIVES = new Set(['query', 'mutation', 'asyncProcess']);
const CALLBACK_PROPERTIES = new Set(['params', 'loader']);

function isFunction(node) {
  return (
    node.type === 'FunctionExpression' ||
    node.type === 'ArrowFunctionExpression' ||
    node.type === 'FunctionDeclaration'
  );
}

/** `yield* Service()`: the service name, or undefined. */
function yieldedServiceName(init) {
  const yielded = unwrap(init);
  if (yielded?.type !== 'YieldExpression' || !yielded.delegate)
    return undefined;
  const call = unwrap(yielded.argument);
  if (
    call?.type !== 'CallExpression' ||
    call.arguments.length > 0 ||
    call.callee.type !== 'Identifier'
  ) {
    return undefined;
  }
  const { name } = call.callee;
  return name[0] === name[0].toUpperCase() && name[0] !== name[0].toLowerCase()
    ? name
    : undefined;
}

/** The generator of the `craftService(...)` the declarator opens, or undefined. */
function craftServiceBody(declarator) {
  const statement = declarator.parent;
  const body = statement?.parent;
  const fn = body?.parent;
  return statement?.type === 'VariableDeclaration' &&
    statement.kind === 'const' &&
    statement.declarations.length === 1 &&
    body?.type === 'BlockStatement' &&
    fn?.type === 'FunctionExpression' &&
    fn.generator &&
    isServiceFactory(fn)
    ? fn
    : undefined;
}

/**
 * The `params` / `loader` property a function is the value of, in the config
 * of a `query`, `mutation` or `asyncProcess`: its key, or undefined.
 */
function resourceCallbackKey(fn) {
  const property = fn.parent;
  if (property?.type !== 'Property' || property.value !== fn) return undefined;
  const key =
    property.key.type === 'Identifier' && !property.computed
      ? property.key.name
      : property.key.type === 'Literal'
        ? property.key.value
        : undefined;
  if (!CALLBACK_PROPERTIES.has(key)) return undefined;
  const config = property.parent;
  const call = config?.parent;
  return config?.type === 'ObjectExpression' &&
    call?.type === 'CallExpression' &&
    RESOURCE_PRIMITIVES.has(calleeName(call)) &&
    call.arguments.includes(config)
    ? key
    : undefined;
}

/**
 * The `params` / `loader` callback a reference sits in, below `service`:
 * `{ callback, key }`, or undefined when it is used anywhere else.
 */
function enclosingResourceCallback(reference, service) {
  let found;
  for (let node = reference.identifier.parent; node && node !== service; ) {
    if (isFunction(node)) {
      const key = resourceCallbackKey(node);
      if (key !== undefined) found = { callback: node, key };
    }
    node = node.parent;
  }
  return found;
}

function nearestFunction(node) {
  let current = node.parent;
  while (current && !isFunction(current)) current = current.parent;
  return current;
}

module.exports = {
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    docs: {
      description:
        'Read a service with yield* inside the params or loader that uses it, not at the top of the service body.',
      url: 'https://craft-ts.github.io/craft/guide/routing/eslint-rules#read-a-service-where-a-query-uses-it',
    },
    schema: [],
    messages: {
      readWhereUsed:
        '`{{variable}}` is read from `{{service}}()` at the top of the service but only used in {{where}}. Read it there, with `(yield* {{service}}()).…`, so each request states the dependency it needs and the service body keeps only what it exposes. This is about locality, not exposure: the service does not publish `{{service}}` either way, and a read in `params` or `loader` costs one lookup, not a second construction or load.',
      moveRead:
        'Read `{{service}}()` where `{{variable}}` is used and remove the declaration.',
      moveReadToCallback:
        'Declare `{{variable}}` with `yield* {{service}}()` at the top of the callback that uses it, and remove the declaration at the top of the service.',
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();

    return {
      VariableDeclarator(node) {
        if (node.id.type !== 'Identifier' || !node.init) return;
        const service = yieldedServiceName(node.init);
        if (!service) return;
        const serviceBody = craftServiceBody(node);
        if (!serviceBody) return;

        const [variable] = sourceCode.getDeclaredVariables(node);
        const references = (variable?.references ?? []).filter(
          (reference) => reference.identifier !== node.id,
        );
        if (references.length === 0) return;

        const places = references.map((reference) =>
          enclosingResourceCallback(reference, serviceBody),
        );
        if (places.some((place) => place === undefined)) return;

        const keys = [...new Set(places.map((place) => place.key))];
        const where = keys.map((key) => `\`${key}\``).join(' and ');
        const data = { variable: node.id.name, service, where };
        const [{ callback }] = places;
        // Several uses in one callback: declare the read once, at its top.
        const hoistable =
          references.length > 1 &&
          places.every((place) => place.callback === callback) &&
          callback.generator &&
          callback.body.type === 'BlockStatement';
        const movable = references.every(
          (reference, index) =>
            places[index].callback.generator &&
            nearestFunction(reference.identifier) === places[index].callback,
        );

        const moveToCallbackTop = {
          messageId: 'moveReadToCallback',
          data,
          fix: (fixer) => [
            fixer.remove(node.parent),
            fixer.insertTextAfterRange(
              [callback.body.range[0], callback.body.range[0] + 1],
              `\n  const ${node.id.name} = yield* ${service}();`,
            ),
          ],
        };
        const moveEachRead = {
          messageId: 'moveRead',
          data,
          fix(fixer) {
            const read = `(yield* ${service}())`;
            return [
              fixer.remove(node.parent),
              ...references.map(({ identifier }) =>
                identifier.parent.type === 'Property' &&
                identifier.parent.shorthand
                  ? fixer.replaceText(
                      identifier.parent,
                      `${identifier.name}: ${read}`,
                    )
                  : fixer.replaceText(identifier, read),
              ),
            ];
          },
        };

        context.report({
          node: node.parent,
          messageId: 'readWhereUsed',
          data,
          suggest: hoistable
            ? [moveToCallbackTop]
            : movable
              ? [moveEachRead]
              : [],
        });
      },
    };
  },
};
