/**
 * A `declare module '*.tsrx'` gives every `.tsrx` import the type `any` as soon
 * as the content mapper is missing: the compiler then reports nothing, not even
 * the proofs made on the routes. Without it, the same situation is an error.
 */

/**
 * Whether a module pattern written in `declare module` covers a `.tsrx` import:
 * it names the extension, or it can match a relative path ending with it.
 * `virtual:*` and `assets/*` match no relative path.
 */
function coversTsrx(pattern) {
  if (pattern.endsWith('.tsrx')) return true;
  const star = pattern.indexOf('*');
  if (star === -1) return false;
  const prefix = pattern.slice(0, star);
  return (
    /^($|\.\.?($|\/))/.test(prefix) && '.tsrx'.endsWith(pattern.slice(star + 1))
  );
}

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow ambient declarations of .tsrx modules, which type them any.',
    },
    schema: [],
    messages: {
      ambient:
        "`declare module '{{pattern}}'` types .tsrx imports without reading them, so a broken .tsrx compiles silently. Remove it and declare the content mapper in the tsconfig (`contentMappers`, run with --runExternalCode).",
    },
  },
  create(context) {
    return {
      TSModuleDeclaration(node) {
        const { id } = node;
        if (id.type !== 'Literal' || !coversTsrx(id.value)) return;
        context.report({
          node: id,
          messageId: 'ambient',
          data: { pattern: id.value },
        });
      },
    };
  },
};
