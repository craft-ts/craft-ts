const { providerOperatorOf } = require('./component-provider-operators.cjs');

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Move providers that both branches of withDynamicProviders declare identically, and that do not read the inputs, to withProviders.',
    },
    schema: [],
    messages: {
      stable:
        '`{{provider}}` is declared identically by `then` and `else` and does not read the inputs, so it does not depend on `when`. Declare it with `.pipe(withProviders(() => [...]))` before withDynamicProviders: the instance then lives in the stable parent scope and is kept when the branch changes.',
    },
  },
  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    return {
      CallExpression(node) {
        if (
          providerOperatorOf(node.callee, sourceCode) !== 'withDynamicProviders'
        ) {
          return;
        }
        const factory = node.arguments[0];
        if (!isFunction(factory)) return;
        const spec = returnedObject(factory);
        if (!spec) return;
        const thenList = branchList(property(spec, 'then'));
        const elseList = branchList(property(spec, 'else'));
        if (!thenList || !elseList) return;
        const inputNames = parameterNames(factory);
        const elseTexts = new Set(
          elseList.elements.filter(Boolean).map((entry) => textOf(entry)),
        );
        for (const entry of thenList.elements) {
          if (!entry || entry.type !== 'CallExpression') continue;
          if (!elseTexts.has(textOf(entry))) continue;
          if (readsAny(entry, inputNames)) continue;
          context.report({
            node: entry,
            messageId: 'stable',
            data: { provider: textOf(entry) },
          });
        }
      },
    };

    function textOf(node) {
      return sourceCode.getText(node).replace(/\s+/g, ' ');
    }
  },
};

function isFunction(node) {
  return (
    node?.type === 'ArrowFunctionExpression' ||
    node?.type === 'FunctionExpression'
  );
}

function unwrap(node) {
  while (
    node &&
    [
      'TSAsExpression',
      'TSTypeAssertion',
      'TSNonNullExpression',
      'TSSatisfiesExpression',
    ].includes(node.type)
  ) {
    node = node.expression;
  }
  return node;
}

/** The object literal a callback returns, from a concise or single-return body. */
function returned(fn) {
  if (!isFunction(fn)) return undefined;
  if (fn.body.type !== 'BlockStatement') return unwrap(fn.body);
  const statements = fn.body.body;
  const last = statements[statements.length - 1];
  return last?.type === 'ReturnStatement' ? unwrap(last.argument) : undefined;
}

function returnedObject(fn) {
  const value = returned(fn);
  return value?.type === 'ObjectExpression' ? value : undefined;
}

function property(object, name) {
  const found = object.properties.find(
    (candidate) =>
      candidate.type === 'Property' &&
      !candidate.computed &&
      (candidate.key.name ?? candidate.key.value) === name,
  );
  if (!found) return undefined;
  return found.value;
}

function branchList(fn) {
  const value = returned(fn);
  return value?.type === 'ArrayExpression' ? value : undefined;
}

function parameterNames(fn) {
  const names = new Set();
  const collect = (pattern) => {
    if (!pattern) return;
    switch (pattern.type) {
      case 'Identifier':
        names.add(pattern.name);
        break;
      case 'ObjectPattern':
        pattern.properties.forEach((entry) =>
          collect(entry.type === 'RestElement' ? entry.argument : entry.value),
        );
        break;
      case 'ArrayPattern':
        pattern.elements.forEach(collect);
        break;
      case 'AssignmentPattern':
        collect(pattern.left);
        break;
      case 'RestElement':
        collect(pattern.argument);
        break;
      default:
    }
  };
  fn.params.forEach(collect);
  return names;
}

function readsAny(node, names) {
  if (names.size === 0) return false;
  let found = false;
  const visit = (current) => {
    if (found || !current || typeof current.type !== 'string') return;
    if (current.type === 'Identifier' && names.has(current.name)) {
      found = true;
      return;
    }
    for (const key of Object.keys(current)) {
      if (key === 'parent') continue;
      const child = current[key];
      if (Array.isArray(child)) child.forEach(visit);
      else if (child && typeof child === 'object') visit(child);
    }
  };
  visit(node);
  return found;
}
