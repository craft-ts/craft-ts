const {
  COMPONENT_FACTORIES,
  isComponentFactory,
} = require('./component-factory-utils.cjs');
const PRIMITIVES = new Set([
  'asyncProcess',
  'craftPipe',
  'mutation',
  'query',
  'queryParam',
  'queryParams',
  'state',
]);

const ALLOWED_HOSTS = new Set([
  ...COMPONENT_FACTORIES,
  'craftGen',
  'craftRoute',
  'craftRoutes',
  'craftService',
]);

const CORE_IMPORTS = new Set([
  'asyncProcess',
  'craftGen',
  'craftPipe',
  'craftRoute',
  'craftRoutes',
  'craftService',
  'mutation',
  'query',
  'queryParam',
  'queryParams',
  'state',
]);

// A primitive taking insertions: the third argument and the following ones.
const PRIMITIVES_WITH_INSERTIONS = new Set([
  'asyncProcess',
  'mutation',
  'query',
  'queryParams',
  'state',
]);
const FIRST_INSERTION_INDEX = 2;
const INSERTION_MEMBERS = new Set(['state', 'craftPipe']);

const COMPONENT_IMPORTS = new Set([...COMPONENT_FACTORIES]);
const CORE_MODULES = new Set(['@craft-ts/core']);
const COMPONENT_MODULES = new Set(['@craft-ts/component']);

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require Craft primitive creation calls to run inside a Craft host.',
    },
    schema: [],
    messages: {
      primitiveContext:
        "'{{name}}(...)' must be created inside craftComponent, craftService, craftGen, craftRoute, or craftRoutes; module-level primitive creation can fail without an injection context.",
      primitiveInInsertion:
        "'{{name}}(...)' is declared inside the insertion of '{{insertion}}(...)'. Only 'state' may be declared in an insertion: any other primitive is born and dies with its host, and escapes the rules that read the service level. Declare '{{name}}' at the service level, next to '{{insertion}}', and when it needs a cache cover it per key with identifier + insertQueryCache (sharing entities across keys is the loader's job).",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();

    return {
      CallExpression(node) {
        if (
          node.callee.type !== 'Identifier' ||
          node.arguments.length === 0 ||
          !PRIMITIVES.has(node.callee.name) ||
          !resolvesToImportedName(
            node.callee,
            sourceCode,
            CORE_IMPORTS,
            CORE_MODULES,
          )
        ) {
          return;
        }

        // A queryParams definition may be declared directly in a route's
        // `queryParams: [...]` list. craftRoute/craftRoutes own its context,
        // even though the call is not nested inside a generator callback.
        if (
          node.callee.name === 'queryParams' &&
          (isListedQueryParamsDefinition(node, sourceCode) ||
            isModuleLevelQueryParamsDefinition(node) ||
            isNonGeneratorQueryParamsFactory(node))
        ) {
          return;
        }

        const { host, insertion } = climbToHost(node, sourceCode);
        if (host) {
          // `state` is the one primitive an insertion may declare, and
          // `craftPipe` only composes the insertion it sits in.
          if (insertion && !INSERTION_MEMBERS.has(node.callee.name)) {
            context.report({
              node,
              messageId: 'primitiveInInsertion',
              data: { name: node.callee.name, insertion },
            });
          }
          return;
        }

        context.report({
          node,
          messageId: 'primitiveContext',
          data: { name: node.callee.name },
        });
      },
    };
  },
};

function isListedQueryParamsDefinition(node, sourceCode) {
  let current = node;
  while (current?.parent) {
    current = current.parent;
    if (
      current.type === 'Property' &&
      current.key?.type === 'Identifier' &&
      current.key.name === 'queryParams' &&
      current.value.type === 'ArrayExpression'
    ) {
      let owner = current.parent?.parent;
      while (owner) {
        if (
          owner.type === 'CallExpression' &&
          owner.callee.type === 'Identifier' &&
          ['craftRoute', 'craftRoutes'].includes(owner.callee.name) &&
          isAllowedHostImport(owner.callee, sourceCode)
        ) {
          return true;
        }
        owner = owner.parent;
      }
      return false;
    }
  }
  return false;
}

function isModuleLevelQueryParamsDefinition(node) {
  const declaration = node.parent;
  if (declaration?.type !== 'VariableDeclarator' || declaration.init !== node) {
    return false;
  }
  let current = declaration.parent?.parent;
  if (
    current?.type === 'ExportNamedDeclaration' ||
    current?.type === 'ExportDefaultDeclaration'
  ) {
    current = current.parent;
  }
  return current?.type === 'Program';
}

function isNonGeneratorQueryParamsFactory(node) {
  let current = node.parent;
  while (current) {
    if (
      current.type === 'FunctionDeclaration' ||
      current.type === 'FunctionExpression' ||
      current.type === 'ArrowFunctionExpression'
    ) {
      return current.generator !== true;
    }
    current = current.parent;
  }
  return false;
}

/**
 * Climbs from a primitive call to its Craft host. `insertion` names the
 * primitive (or `insert*` helper) whose insertion callback the climb crossed
 * on the way, the nearest one first.
 */
function climbToHost(node, sourceCode) {
  let insertion;
  let child = node;
  let current = node.parent;
  while (current) {
    if (
      current.type === 'CallExpression' &&
      current.callee.type === 'Identifier'
    ) {
      if (isAllowedHostImport(current.callee, sourceCode)) {
        return { host: current, insertion };
      }
      if (!insertion && isInsertionArgument(current, child, sourceCode)) {
        insertion = current.callee.name;
      }
    }
    child = current;
    current = current.parent;
  }
  return { host: undefined, insertion };
}

/** Whether `argument` is an insertion of the primitive or `insert*` call. */
function isInsertionArgument(call, argument, sourceCode) {
  const index = call.arguments.indexOf(argument);
  if (index === -1) return false;
  const name = call.callee.name;
  if (
    PRIMITIVES_WITH_INSERTIONS.has(name) &&
    resolvesToImportedName(call.callee, sourceCode, CORE_IMPORTS, CORE_MODULES)
  ) {
    return index >= FIRST_INSERTION_INDEX;
  }
  return (
    /^insert[A-Z]/.test(name) &&
    resolvesToImportedName(
      call.callee,
      sourceCode,
      new Set([name]),
      CORE_MODULES,
    )
  );
}

function isAllowedHostImport(identifier, sourceCode) {
  const allowedNames = isComponentFactory(identifier.name)
    ? COMPONENT_IMPORTS
    : CORE_IMPORTS;
  const allowedModules = isComponentFactory(identifier.name)
    ? COMPONENT_MODULES
    : CORE_MODULES;
  return (
    ALLOWED_HOSTS.has(identifier.name) &&
    resolvesToImportedName(identifier, sourceCode, allowedNames, allowedModules)
  );
}

function resolvesToImportedName(
  identifier,
  sourceCode,
  importedNames,
  moduleNames,
) {
  const scope = sourceCode.getScope(identifier);
  let current = scope;

  while (current) {
    const variable = current.variables.find(
      (candidate) => candidate.name === identifier.name,
    );
    if (variable) {
      return variable.defs.some(
        (definition) =>
          definition.type === 'ImportBinding' &&
          importedNames.has(importedName(definition)) &&
          moduleNames.has(definition.parent?.source?.value),
      );
    }
    current = current.upper;
  }

  return false;
}

function importedName(definition) {
  if (definition.node?.type === 'ImportSpecifier') {
    return definition.node.imported.type === 'Identifier'
      ? definition.node.imported.name
      : definition.node.imported.value;
  }

  if (definition.node?.type === 'ImportDefaultSpecifier') {
    return 'default';
  }

  return undefined;
}
