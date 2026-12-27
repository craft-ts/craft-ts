const { isServiceExposure } = require('./craft-service-exposure-utils.cjs');
const { isInsertionExposure } = require('./craft-insertion-utils.cjs');

function createNameMatchRule({
  calleeName,
  // Other factories that take the name the same way.
  calleeAliases = [],
  description,
  supportsObjectConfigForm = false,
  requireImport = false,
  // `state('')`: a lone argument is the initial value, not a name (the
  // runtime tells them apart the same way).
  unnamedWhenSingleArgument = false,
  // `source$<T, 'name'>('name')`: the position of the type argument that
  // repeats the name. TypeScript infers no type argument once one is written,
  // so a call that writes the earlier ones must write the name there too.
  nameTypeArgumentIndex = undefined,
  // Other declared names a call that is NOT consumed with `yield*` may be
  // bound to: a module-level `queryParams` definition is listed on a route and
  // named like the helper `craftRoutes` returns for it (`fooQueryParams` or
  // `FooQueryParams` for `'foo'`). Inside a service, only the name itself.
  definitionAliases = undefined,
}) {
  return {
    meta: {
      type: 'problem',
      docs: { description },
      fixable: 'code',
      schema: [],
      messages: {
        missingName:
          "{{calleeName}} must be called with a string literal name matching '{{declaredName}}' as the first argument.",
        mismatchedName:
          "{{calleeName}} first argument '{{actual}}' must match the declared name '{{declaredName}}'.",
        missingNameTypeArgument:
          "{{calleeName}}<{{typeArguments}}>('{{name}}') does not infer its name once a type argument is written: write {{calleeName}}<{{typeArguments}}, '{{name}}'>('{{name}}').",
        mismatchedNameTypeArgument:
          "{{calleeName}} type argument '{{actual}}' must match its name '{{name}}'.",
      },
    },
    create(originalContext) {
      const sourceCode =
        originalContext.sourceCode ?? originalContext.getSourceCode();
      let exposure = false;
      // Renaming an exposed primitive renames the service's (or the insertion
      // owner's) public key and breaks its consumers: report it, but never fix
      // it automatically.
      const context = {
        report(descriptor) {
          originalContext.report(
            exposure ? { ...descriptor, fix: undefined } : descriptor,
          );
        },
      };

      const typeArgumentsOf = (node) =>
        nameTypeArgumentIndex === undefined
          ? undefined
          : (node.typeArguments ?? node.typeParameters)?.params;

      // Writes `name` into the type argument that repeats it, when the call
      // writes the type arguments before it (none written: all are inferred).
      const nameTypeArgumentFixes = (fixer, node, name) => {
        const params = typeArgumentsOf(node);
        if (!params || params.length < nameTypeArgumentIndex) return [];
        const current = params[nameTypeArgumentIndex];
        return current
          ? [fixer.replaceText(current, `'${name}'`)]
          : [fixer.insertTextAfter(params[params.length - 1], `, '${name}'`)];
      };

      // Keeping the type argument in line with the name renames nothing at
      // runtime, so it is fixed even on an exposed primitive.
      const checkNameTypeArgument = (node, name) => {
        const params = typeArgumentsOf(node);
        if (!params || params.length < nameTypeArgumentIndex) return;
        const current = params[nameTypeArgumentIndex];
        if (!current) {
          originalContext.report({
            node: params[params.length - 1],
            messageId: 'missingNameTypeArgument',
            data: {
              calleeName,
              name,
              typeArguments: params
                .map((param) => sourceCode.getText(param))
                .join(', '),
            },
            fix: (fixer) => nameTypeArgumentFixes(fixer, node, name),
          });
          return;
        }
        if (
          current.type === 'TSLiteralType' &&
          isStringLiteral(current.literal) &&
          getStringLiteralValue(current.literal) !== name
        ) {
          originalContext.report({
            node: current,
            messageId: 'mismatchedNameTypeArgument',
            data: {
              calleeName,
              name,
              actual: getStringLiteralValue(current.literal),
            },
            fix: (fixer) => nameTypeArgumentFixes(fixer, node, name),
          });
        }
      };

      return {
        CallExpression(node) {
          if (
            node.callee.type !== 'Identifier' ||
            ![calleeName, ...calleeAliases].includes(node.callee.name)
          ) {
            return;
          }
          if (requireImport && !isImported(node.callee, sourceCode)) {
            return;
          }
          exposure = isServiceExposure(node) || isInsertionExposure(node);

          const declaredName = getDeclaredName(node);
          const firstArg = node.arguments[0];
          if (!declaredName) {
            if (firstArg && isStringLiteral(firstArg)) {
              checkNameTypeArgument(node, getStringLiteralValue(firstArg));
            }
            return;
          }

          if (
            unnamedWhenSingleArgument &&
            node.arguments.length === 1 &&
            firstArg.type !== 'SpreadElement'
          ) {
            context.report({
              node: firstArg,
              messageId: 'missingName',
              data: { calleeName, declaredName },
              fix(fixer) {
                return fixer.insertTextBefore(firstArg, `'${declaredName}', `);
              },
            });
            return;
          }

          if (!firstArg) {
            context.report({
              node,
              messageId: 'missingName',
              data: { calleeName, declaredName },
              fix(fixer) {
                const openParen = sourceCode.getTokenAfter(
                  node.typeArguments ?? node.typeParameters ?? node.callee,
                  (token) => token.type === 'Punctuator' && token.value === '(',
                );
                if (!openParen) return null;
                return [
                  fixer.insertTextAfter(openParen, `'${declaredName}'`),
                  ...nameTypeArgumentFixes(fixer, node, declaredName),
                ];
              },
            });
            return;
          }

          if (
            supportsObjectConfigForm &&
            firstArg.type === 'ObjectExpression'
          ) {
            const nameProp = firstArg.properties.find(
              (p) =>
                p.type === 'Property' &&
                !p.computed &&
                p.key.type === 'Identifier' &&
                p.key.name === 'name',
            );
            if (!nameProp) {
              context.report({
                node: firstArg,
                messageId: 'missingName',
                data: { calleeName, declaredName },
              });
              return;
            }
            const nameValue = nameProp.value;
            if (isStringLiteral(nameValue)) {
              const actual = getStringLiteralValue(nameValue);
              if (actual === declaredName) {
                return;
              }
              context.report({
                node: nameValue,
                messageId: 'mismatchedName',
                data: { calleeName, declaredName, actual },
                fix(fixer) {
                  return fixer.replaceText(nameValue, `'${declaredName}'`);
                },
              });
            } else {
              context.report({
                node: nameValue,
                messageId: 'mismatchedName',
                data: {
                  calleeName,
                  declaredName,
                  actual: sourceCode.getText(nameValue),
                },
              });
            }
            return;
          }

          if (isStringLiteral(firstArg)) {
            const actual = getStringLiteralValue(firstArg);
            if (
              definitionAliases &&
              !isYielded(node) &&
              definitionAliases(actual).includes(declaredName)
            ) {
              return;
            }
            if (actual === declaredName) {
              checkNameTypeArgument(node, declaredName);
              return;
            }
            context.report({
              node: firstArg,
              messageId: 'mismatchedName',
              data: { calleeName, declaredName, actual },
              fix(fixer) {
                return [
                  fixer.replaceText(firstArg, `'${declaredName}'`),
                  ...nameTypeArgumentFixes(fixer, node, declaredName),
                ];
              },
            });
            return;
          }

          context.report({
            node: firstArg,
            messageId: 'missingName',
            data: { calleeName, declaredName },
            fix(fixer) {
              return [
                fixer.insertTextBefore(firstArg, `'${declaredName}', `),
                ...nameTypeArgumentFixes(fixer, node, declaredName),
              ];
            },
          });
        },
      };
    },
  };
}

/**
 * The name a primitive call is bound to — looking through the ways a primitive
 * generator is consumed: `yield* x(...)`, `craftUse(x(...))`,
 * `craftPrivate(x(...))` (and their combinations).
 */
/** Whether a call is consumed with `yield*` (possibly through parentheses or `as`). */
function isYielded(callNode) {
  let parent = callNode.parent;
  while (
    parent &&
    (parent.type === 'TSAsExpression' ||
      parent.type === 'ParenthesizedExpression')
  ) {
    parent = parent.parent;
  }
  return parent?.type === 'YieldExpression' && parent.delegate === true;
}

function getDeclaredName(callNode) {
  let node = callNode;
  let parent = node.parent;
  while (
    parent &&
    ((parent.type === 'YieldExpression' && parent.delegate) ||
      parent.type === 'TSAsExpression' ||
      parent.type === 'ParenthesizedExpression' ||
      (parent.type === 'CallExpression' &&
        parent.callee.type === 'Identifier' &&
        (parent.callee.name === 'craftUse' ||
          parent.callee.name === 'craftPrivate') &&
        parent.arguments[0] === node))
  ) {
    node = parent;
    parent = node.parent;
  }
  return getBindingName(node, parent);
}

function getBindingName(callNode, parent) {
  if (!parent) return undefined;

  if (
    parent.type === 'VariableDeclarator' &&
    parent.init === callNode &&
    parent.id.type === 'Identifier'
  ) {
    return parent.id.name;
  }

  if (
    parent.type === 'PropertyDefinition' &&
    parent.value === callNode &&
    !parent.computed &&
    parent.key.type === 'Identifier'
  ) {
    return parent.key.name;
  }

  return undefined;
}

/** `true` when `identifier` resolves to an import binding. */
function isImported(identifier, sourceCode) {
  let scope = sourceCode.getScope(identifier);
  while (scope) {
    const variable = scope.variables.find(
      (candidate) => candidate.name === identifier.name,
    );
    if (variable) {
      return (
        variable.defs.length > 0 &&
        variable.defs.every((def) => def.type === 'ImportBinding')
      );
    }
    scope = scope.upper;
  }
  return false;
}

function isStringLiteral(node) {
  if (node.type === 'Literal' && typeof node.value === 'string') {
    return true;
  }
  if (
    node.type === 'TemplateLiteral' &&
    node.expressions.length === 0 &&
    node.quasis.length === 1
  ) {
    return true;
  }
  return false;
}

function getStringLiteralValue(node) {
  if (node.type === 'Literal') {
    return node.value;
  }
  return node.quasis[0].value.cooked;
}

module.exports = { createNameMatchRule };
