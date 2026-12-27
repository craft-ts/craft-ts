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

module.exports = { loaderOf };
