/**
 * Every resource already exposes the flags people derive from its status:
 * `isLoading` (loading or reloading), `hasException`, `hasValue`. A computed
 * that re-derives one of them is a second name for the same fact, and the
 * hand-written `status() === 'loading'` is also wrong once the resource
 * reloads (its status is then `'reloading'`).
 */
const {
  calleeName,
  createCoreImportTracker,
  isFunction,
  unwrap,
  yieldedMemberRead,
} = require('./declarative-pattern-utils.cjs');

const STATUS_FLAGS = new Map([
  ['loading', 'isLoading'],
  ['exception', 'hasException'],
]);

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Disallow a craftComputed that re-derives a resource flag (isLoading, hasException, hasValue) from its status or value.',
    },
    schema: [],
    messages: {
      flag: "'{{name}}' re-derives '{{resource}}.{{flag}}'. Read that flag directly{{note}}.",
    },
  },

  create(context) {
    const imports = createCoreImportTracker();
    const sourceCode = context.sourceCode ?? context.getSourceCode();

    return {
      ImportDeclaration: imports.ImportDeclaration,

      CallExpression(node) {
        if (imports.resolve(calleeName(node) ?? '') !== 'craftComputed') return;
        const callback = [...node.arguments].reverse().find(isFunction);
        const comparison = comparedRead(callback);
        if (!comparison) return;
        const flag = flagOf(comparison);
        if (!flag) return;
        context.report({
          node,
          messageId: 'flag',
          data: {
            name:
              node.arguments[0]?.type === 'Literal'
                ? String(node.arguments[0].value)
                : 'This computed',
            resource: sourceCode.getText(comparison.read.object),
            flag,
            note:
              flag === 'isLoading'
                ? " (it is also true while the resource reloads, which `status() === 'loading'` misses)"
                : '',
          },
        });
      },
    };
  },
};

/**
 * `return (yield* r.status()) === 'loading'`, or
 * `const status = yield* r.status(); return status === 'loading';`
 */
function comparedRead(fn) {
  if (!isFunction(fn)) return undefined;
  if (fn.body.type !== 'BlockStatement') {
    return comparison(unwrap(fn.body), new Map());
  }
  const statements = fn.body.body;
  const locals = new Map();
  for (const statement of statements.slice(0, -1)) {
    if (statement.type !== 'VariableDeclaration') return undefined;
    for (const declaration of statement.declarations) {
      const read = yieldedMemberRead(declaration.init);
      if (declaration.id.type !== 'Identifier' || !read) return undefined;
      locals.set(declaration.id.name, read);
    }
  }
  const last = statements.at(-1);
  if (last?.type !== 'ReturnStatement') return undefined;
  return comparison(unwrap(last.argument), locals);
}

function comparison(node, locals) {
  if (node?.type !== 'BinaryExpression') return undefined;
  if (!['===', '!==', '==', '!='].includes(node.operator)) return undefined;
  const sides = [unwrap(node.left), unwrap(node.right)];
  const readSide = sides.find(
    (side) =>
      yieldedMemberRead(side) ||
      (side.type === 'Identifier' && locals.has(side.name)),
  );
  const other = sides.find((side) => side !== readSide);
  if (!readSide || !other) return undefined;
  const read =
    yieldedMemberRead(readSide) ?? locals.get(readSide.name);
  return { read, operator: node.operator, other };
}

function flagOf({ read, operator, other }) {
  const positive = operator === '===' || operator === '==';
  if (read.member === 'status' && positive && other.type === 'Literal') {
    return STATUS_FLAGS.get(other.value);
  }
  if (
    read.member === 'value' &&
    !positive &&
    other.type === 'Identifier' &&
    other.name === 'undefined'
  ) {
    return 'hasValue';
  }
  return undefined;
}
