// The driver of a `query`, `mutation` or `asyncProcess` loader waits for what
// the loader returns, so wrapping a Craft HTTP request in `craftAwait` to return
// it at once changes nothing at run time (see
// `libs/core/src/lib/craft-await-http-redundancy.spec.ts`). It does add
// `CRAFT_PROMISE_REJECTED` to the exceptions of the resource.
//
// The request is recognised by its type, not by a name: a client made with
// `craftHttpClient` or a service method is then seen wherever it is declared.
// Without type information nothing is proven, and the rule says nothing.

const { findVariable, isFunctionNode } = require('./craft-handle-utils.cjs');
const { withTypes } = require('./rule-types.cjs');

const PRIMITIVES = new Set(['query', 'mutation', 'asyncProcess']);

// The phantom property every `CraftHttpRequest` declares.
const REQUEST_MARKER = /CRAFT_HTTP_CLIENT_SUCCESS_MARKER/;

module.exports = withTypes({
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    docs: {
      description:
        'Disallow `craftAwait` around a Craft HTTP request that a resource loader returns at once.',
      url: 'https://craft-ts.github.io/craft/guide/routing/oxlint-rules',
    },
    schema: [],
    messages: {
      redundant:
        'The loader already waits for the request it returns, so this `craftAwait` adds nothing but a `CRAFT_PROMISE_REJECTED` exception. Return the request itself; `craftAwait` is for promises Craft does not manage, such as those of an SDK or a browser API.',
      removeCraftAwait: 'Return the request without `craftAwait`.',
    },
  },

  create(context) {
    const { sourceCode } = context;
    // Local binding -> exported name, for `@craft-ts/core`.
    const imports = new Map();
    const namespaces = new Set();
    const configs = [];

    return {
      ImportDeclaration(node) {
        if (String(node.source.value) !== '@craft-ts/core') return;
        for (const specifier of node.specifiers) {
          if (specifier.type === 'ImportSpecifier') {
            imports.set(specifier.local.name, keyName(specifier.imported));
          } else {
            namespaces.add(specifier.local.name);
          }
        }
      },

      CallExpression(node) {
        if (!PRIMITIVES.has(craftName(node.callee))) return;
        // `query(name, config)`; insertions follow and are not the config.
        configs.push(...node.arguments.slice(0, 2));
      },

      // Last, so that every use of a loader declared apart is known.
      'Program:exit'() {
        const uses = new Set();
        const loaders = new Set();
        for (const argument of configs) {
          const config = resolveValue(argument);
          if (config?.type !== 'ObjectExpression') continue;
          for (const property of config.properties) {
            if (property.type !== 'Property' || property.computed) continue;
            if (keyName(property.key) !== 'loader') continue;
            uses.add(property.value);
            const loader = resolveLoader(property.value);
            if (loader?.generator) loaders.add(loader);
          }
        }
        for (const loader of loaders) {
          if (onlyUsedAsLoader(loader, uses)) checkBlock(loader.body);
        }
      },
    };

    // The returns of the loader itself: a nested function is not visited, and
    // neither is a `try`, whose `catch` would no longer see the failure.
    function checkBlock(node) {
      if (!node) return;
      if (node.type === 'BlockStatement') {
        node.body.forEach((statement, index) => {
          checkDeclaration(statement, node.body[index + 1]);
          checkBlock(statement);
        });
      } else if (node.type === 'ReturnStatement') {
        const found = redundantAwait(node.argument);
        if (found) report(found, node.argument, found.text);
      } else if (node.type === 'IfStatement') {
        checkBlock(node.consequent);
        checkBlock(node.alternate);
      } else if (node.type === 'SwitchStatement') {
        for (const { consequent } of node.cases) consequent.forEach(checkBlock);
      } else if (/^(For|While|DoWhile|Labeled)/.test(node.type)) {
        checkBlock(node.body);
      }
    }

    // `const item = yield* craftAwait(…); return item;`, with no other use.
    function checkDeclaration(statement, next) {
      if (
        statement.type !== 'VariableDeclaration' ||
        statement.declarations.length !== 1 ||
        next?.type !== 'ReturnStatement' ||
        next.argument?.type !== 'Identifier'
      )
        return;
      const [{ id, init }] = statement.declarations;
      if (id.type !== 'Identifier' || id.typeAnnotation) return;
      if (next.argument.name !== id.name) return;
      const reads = findVariable(id, sourceCode).references.filter(
        (reference) => reference.isRead(),
      );
      const found = reads.length === 1 && redundantAwait(init);
      if (!found) return;
      report(found, init, `return ${found.text};`, [
        statement.range[0],
        next.range[1],
      ]);
    }

    /** `yield* craftAwait(<Craft HTTP request>)`, without options. */
    function redundantAwait(node) {
      if (node?.type !== 'YieldExpression' || !node.delegate) return undefined;
      const call = node.argument;
      if (
        call?.type !== 'CallExpression' ||
        craftName(call.callee) !== 'craftAwait' ||
        call.arguments.length !== 1 ||
        !isHttpRequest(call.arguments[0])
      )
        return undefined;
      return { call, text: sourceCode.getText(call.arguments[0]) };
    }

    function report({ call }, expression, text, range = expression.range) {
      context.report({
        node: call,
        messageId: 'redundant',
        // A suggestion, not a fix: the exception type of the resource loses
        // `CRAFT_PROMISE_REJECTED`, which a reaction may name.
        suggest: [
          {
            messageId: 'removeCraftAwait',
            fix: (fixer) => [
              ...unusedImportFixes(call.callee, fixer),
              fixer.replaceTextRange(range, text),
            ],
          },
        ],
      });
    }

    function unusedImportFixes(callee, fixer) {
      if (callee.type !== 'Identifier') return [];
      const variable = findVariable(callee, sourceCode);
      if (variable.references.length !== 1) return [];
      const specifier = variable.defs[0].node;
      const declaration = specifier.parent;
      if (declaration.specifiers.length === 1) {
        return [fixer.remove(declaration)];
      }
      const next = sourceCode.getTokenAfter(specifier);
      if (next.value === ',') {
        const following = sourceCode.getTokenAfter(next);
        return [fixer.removeRange([specifier.range[0], following.range[0]])];
      }
      const comma = sourceCode.getTokenBefore(specifier);
      return [fixer.removeRange([comma.range[0], specifier.range[1]])];
    }

    function isHttpRequest(node) {
      const services = sourceCode.parserServices;
      const checker = services?.program?.getTypeChecker();
      const tsNode = services?.esTreeNodeToTSNodeMap?.get(node);
      if (!checker || !tsNode) return false;
      const type = checker.getTypeAtLocation(tsNode);
      return (type.isUnion() ? type.types : [type]).every((member) =>
        member
          .getProperties()
          .some((property) => REQUEST_MARKER.test(property.getName())),
      );
    }

    function craftName(callee) {
      if (callee.type === 'Identifier') {
        // A local binding of the same name hides the import.
        return findVariable(callee, sourceCode)?.defs[0]?.type ===
          'ImportBinding'
          ? imports.get(callee.name)
          : undefined;
      }
      if (callee.type !== 'MemberExpression' || callee.computed) {
        return undefined;
      }
      return namespaces.has(callee.object.name)
        ? callee.property.name
        : undefined;
    }

    // Follows a local `const config = …` or `function* load() {}` declaration.
    function resolveValue(node) {
      if (node?.type !== 'Identifier') return node;
      const definition = findVariable(node, sourceCode)?.defs[0];
      if (definition?.type === 'FunctionName') return definition.node;
      if (
        definition?.type === 'Variable' &&
        definition.node.id.type === 'Identifier'
      ) {
        return definition.node.init;
      }
      return undefined;
    }

    // `craftGen(…)` keeps what the loader returns; `.pipe(…)` is left alone, as
    // an operator can see the failure `craftAwait` throws inside the loader.
    function resolveLoader(node) {
      const value = resolveValue(node);
      if (isFunctionNode(value)) return value;
      return value?.type === 'CallExpression' &&
        craftName(value.callee) === 'craftGen'
        ? resolveLoader(value.arguments[0])
        : undefined;
    }

    // A function that something else also calls hands it the value `craftAwait`
    // gave, so its return must not change.
    function onlyUsedAsLoader(loader, uses) {
      let value = loader;
      while (
        value.parent.type === 'CallExpression' &&
        craftName(value.parent.callee) === 'craftGen'
      ) {
        value = value.parent;
      }
      if (uses.has(value)) return true;
      const declaration =
        value.type === 'FunctionDeclaration' ? value : value.parent;
      if (
        declaration.type !== 'FunctionDeclaration' &&
        declaration.type !== 'VariableDeclarator'
      )
        return false;
      const statement =
        declaration.type === 'VariableDeclarator'
          ? declaration.parent
          : declaration;
      if (statement.parent.type.startsWith('Export')) return false;
      return findVariable(declaration.id, sourceCode)
        .references.filter((reference) => reference.isRead())
        .every((reference) => uses.has(reference.identifier));
    }
  },
});

function keyName(node) {
  return node.type === 'Identifier' ? node.name : node.value;
}
