const { isFunctionNode } = require('./craft-insertion-utils.cjs');
const {
  STORAGE_WRITES,
  createBrowserBoundaries,
} = require('./browser-boundary-calls.cjs');

/** The `loader` given to a resource primitive call, if it writes one out. */
function loaderOf(call) {
  for (const argument of call.arguments) {
    if (argument.type !== 'ObjectExpression') continue;
    const loader = argument.properties.find(
      (property) =>
        property.type === 'Property' &&
        !property.computed &&
        (property.key.name ?? property.key.value) === 'loader',
    );
    if (loader) return loader.value;
  }
  return undefined;
}

/** An asyncProcess that saves has nothing to put in the URL. */
function savesToStorage(sourceCode, call) {
  const { resolveReference, callsOf } = createBrowserBoundaries(sourceCode);
  const loader = resolveReference(loaderOf(call));
  return (
    isFunctionNode(loader) &&
    callsOf(loader).some(
      ({ kind, method }) => kind === 'storage' && STORAGE_WRITES.has(method),
    )
  );
}

module.exports = { loaderOf, savesToStorage };
