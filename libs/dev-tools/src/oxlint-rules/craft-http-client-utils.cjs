const HTTP_CLIENT_METHODS = new Set([
  'get',
  'delete',
  'post',
  'put',
  'patch',
  'request',
  'putBinary',
  'postBinary',
  'patchBinary',
]);

/**
 * `Client.get(({ response }) => ({ url: '/users', … }))`: a request of a Craft
 * HTTP client, whatever the client is named and wherever it is declared. The
 * shape of the call identifies it, as the name of a client created with
 * `craftHttpClient` is free and a rule sees a single file.
 */
function isHttpClientRequest(call) {
  const { callee } = call;
  if (
    callee.type !== 'MemberExpression' ||
    callee.computed ||
    callee.object.type !== 'Identifier' ||
    !HTTP_CLIENT_METHODS.has(callee.property.name)
  ) {
    return false;
  }
  const config = returnedObject(call.arguments[0]);
  return Boolean(
    config?.properties.some(
      (property) =>
        property.type === 'Property' &&
        !property.computed &&
        (property.key.name ?? property.key.value) === 'url',
    ),
  );
}

function returnedObject(fn) {
  if (
    fn?.type !== 'ArrowFunctionExpression' &&
    fn?.type !== 'FunctionExpression'
  ) {
    return undefined;
  }
  const returned =
    fn.body.type === 'BlockStatement'
      ? fn.body.body.find((statement) => statement.type === 'ReturnStatement')
          ?.argument
      : fn.body;
  return returned?.type === 'ObjectExpression' ? returned : undefined;
}

module.exports = { isHttpClientRequest };
