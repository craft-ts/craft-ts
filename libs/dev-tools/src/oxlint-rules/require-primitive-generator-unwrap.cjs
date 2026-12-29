const { allowsCraftUse } = require('./no-craft-use.cjs');

const DEFAULT_PRIMITIVES = [
  'state',
  'query',
  'mutation',
  'asyncProcess',
  'queryParam',
  'queryParams',
  'craftComputed',
  'craftMethod',
  'craftEffect',
  'craftExpose',
];

/**
 * Where the yieldable helpers must come from: `host/craft-signal` exports a
 * low-level `craftComputed` of its own, which is a plain signal.
 */
const HELPER_MODULE = {
  craftComputed: /^@craft-ts\/core$|\/craft-computed(\.js)?$/,
  craftMethod: /^@craft-ts\/core$|\/craft-method(\.js)?$/,
  craftEffect: /^@craft-ts\/core$|\/craft-effect(\.js)?$/,
  craftExpose: /^@craft-ts\/core$|\/craft-primitive-gen(\.js)?$/,
};

// A component is a template, never a primitive factory: returning `state(...)`
// from it renders a generator instead of consuming it.
const FACTORY_HOST_CALLEES = new Set(['craftService']);

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require craft primitive invocations (which return a generator) to be consumed with `yield*` inside a generator factory or `craftUse(...)` elsewhere.',
    },
    fixable: 'code',
    schema: [
      {
        type: 'object',
        properties: {
          primitives: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      requireUnwrap:
        "'{{name}}(...)' returns a primitive generator that must be consumed: use `yield* {{name}}(...)` inside a generator factory.",
      requireUnwrapInTest:
        "'{{name}}(...)' returns a primitive generator that must be consumed: use `yield* {{name}}(...)` inside a generator factory, or `craftUse({{name}}(...))` elsewhere.",
    },
  },
  create(context) {
    const options = context.options[0] ?? {};
    const primitives = new Set(options.primitives ?? DEFAULT_PRIMITIVES);
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const craftUseAllowed = allowsCraftUse(
      context.filename ?? context.getFilename(),
    );

    return {
      CallExpression(node) {
        if (
          node.callee.type !== 'Identifier' ||
          !primitives.has(node.callee.name) ||
          // Creation calls always take a config; destructured readers such as
          // `({ state }) => state().page` are argument-less.
          node.arguments.length === 0
        ) {
          return;
        }

        const importSource = resolvesToImport(node.callee, sourceCode, context);
        if (!importSource) {
          return;
        }
        const expectedModule = HELPER_MODULE[node.callee.name];
        if (expectedModule && !expectedModule.test(importSource)) {
          return;
        }

        if (
          isConsumed(node) ||
          isDirectFactoryReturn(node) ||
          (node.callee.name === 'queryParams' &&
            (isInsideRouteQueryParamsList(node, sourceCode, context) ||
              isModuleLevelQueryParamsDefinition(node) ||
              isNonGeneratorQueryParamsFactory(node))) ||
          isTrackedTypeOnlyPosition(node)
        ) {
          return;
        }

        const primitiveName = node.callee.name;

        context.report({
          node,
          messageId: craftUseAllowed ? 'requireUnwrapInTest' : 'requireUnwrap',
          data: { name: primitiveName },
          fix(fixer) {
            const text = sourceCode.getText(node);

            if (isInsideGeneratorFunction(node)) {
              const wrapped = needsYieldParens(node)
                ? `(yield* ${text})`
                : `yield* ${text}`;
              return [fixer.replaceText(node, wrapped)];
            }

            if (!craftUseAllowed) return null;

            const fixes = [fixer.replaceText(node, `craftUse(${text})`)];
            const importFix = createCraftUseImportFix(fixer, sourceCode);
            if (importFix) {
              fixes.push(importFix);
            }
            return fixes;
          },
        });
      },
    };
  },
};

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

function isInsideRouteQueryParamsList(node, sourceCode, context) {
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
          resolvesToImport(owner.callee, sourceCode, context) ===
            '@craft-ts/core'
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

function resolvesToImport(identifier, sourceCode, context) {
  const scope = sourceCode.getScope
    ? sourceCode.getScope(identifier)
    : context.getScope();
  let current = scope;
  while (current) {
    const variable = current.variables.find(
      (candidate) => candidate.name === identifier.name,
    );
    if (variable) {
      if (variable.defs.length === 0) {
        return undefined;
      }
      const imports = variable.defs.filter(
        (def) => def.type === 'ImportBinding',
      );
      if (imports.length !== variable.defs.length) return undefined;
      return imports[0].parent.source.value;
    }
    current = current.upper;
  }
  // Unresolved (globals) — not an import of the primitive.
  return undefined;
}

function isConsumed(node) {
  const parent = skipParens(node.parent);
  if (!parent) {
    return false;
  }
  if (parent.type === 'YieldExpression') {
    return true;
  }
  // `craftPrivate(...)` relays the generator; it is itself consumed.
  return (
    parent.type === 'CallExpression' &&
    parent.callee.type === 'Identifier' &&
    (parent.callee.name === 'craftUse' ||
      parent.callee.name === 'craftPrivate') &&
    skipParensDown(parent.arguments[0]) === node
  );
}

function isDirectFactoryReturn(node) {
  const arrow = skipParens(node.parent);
  if (!arrow || arrow.type !== 'ArrowFunctionExpression') {
    return false;
  }
  if (skipParensDown(arrow.body) !== node) {
    return false;
  }
  return isFactoryHostArrow(arrow);
}

function isFactoryHostArrow(arrow) {
  const parent = arrow.parent;
  if (
    parent &&
    parent.type === 'CallExpression' &&
    parent.callee.type === 'Identifier' &&
    FACTORY_HOST_CALLEES.has(parent.callee.name)
  ) {
    return parent.arguments.includes(arrow);
  }
  return (
    parent &&
    parent.type === 'Property' &&
    parent.key &&
    ((parent.key.type === 'Identifier' && parent.key.name === 'queryParams') ||
      (parent.key.type === 'Literal' && parent.key.value === 'queryParams')) &&
    parent.value === arrow
  );
}

// `mockHttpRequestForRoute` / type-only fixtures sometimes reference a
// primitive purely for inference through `typeof`; those never run.
function isTrackedTypeOnlyPosition(node) {
  let current = node.parent;
  while (current) {
    if (
      current.type === 'TSTypeQuery' ||
      current.type === 'TSTypeReference' ||
      current.type === 'TSTypeAnnotation'
    ) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

function isInsideGeneratorFunction(node) {
  let current = node.parent;
  while (current) {
    if (current.type === 'ArrowFunctionExpression') {
      return false;
    }
    if (
      current.type === 'FunctionDeclaration' ||
      current.type === 'FunctionExpression'
    ) {
      return current.generator === true;
    }
    current = current.parent;
  }
  return false;
}

function needsYieldParens(node) {
  const parent = node.parent;
  if (!parent) {
    return false;
  }
  return (
    parent.type === 'SpreadElement' ||
    parent.type === 'MemberExpression' ||
    parent.type === 'BinaryExpression' ||
    parent.type === 'ConditionalExpression' ||
    parent.type === 'TemplateLiteral' ||
    (parent.type === 'CallExpression' && parent.callee === node)
  );
}

function skipParens(node) {
  let current = node;
  while (
    current &&
    (current.type === 'ParenthesizedExpression' ||
      current.type === 'TSAsExpression' ||
      current.type === 'TSSatisfiesExpression' ||
      current.type === 'TSNonNullExpression')
  ) {
    current = current.parent;
  }
  return current;
}

function skipParensDown(node) {
  let current = node;
  while (current && current.type === 'ParenthesizedExpression') {
    current = current.expression;
  }
  return current;
}

function createCraftUseImportFix(fixer, sourceCode) {
  const program = sourceCode.ast;
  let craftImport;

  for (const statement of program.body) {
    if (
      statement.type === 'ImportDeclaration' &&
      statement.source.value === '@craft-ts/core'
    ) {
      const alreadyImported = statement.specifiers.some(
        (specifier) =>
          specifier.type === 'ImportSpecifier' &&
          specifier.imported.type === 'Identifier' &&
          specifier.imported.name === 'craftUse',
      );
      if (alreadyImported) {
        return undefined;
      }
      craftImport = statement;
      break;
    }
  }

  if (!craftImport) {
    return fixer.insertTextBefore(
      program.body[0] ?? program,
      "import { craftUse } from '@craft-ts/core';\n",
    );
  }

  const namedSpecifiers = craftImport.specifiers.filter(
    (specifier) => specifier.type === 'ImportSpecifier',
  );

  if (namedSpecifiers.length === 0) {
    return undefined;
  }

  const lastSpecifier = namedSpecifiers[namedSpecifiers.length - 1];
  return fixer.insertTextAfter(lastSpecifier, ', craftUse');
}
