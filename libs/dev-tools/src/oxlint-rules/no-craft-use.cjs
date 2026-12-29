const TEST_FILE =
  /(?:^|[\\/])__tests__(?:[\\/]|$)|\.(?:spec|test)\.[cm]?[jt]sx?$/;

/** Where `craftUse(...)` is accepted; other rules must not write it elsewhere. */
const allowsCraftUse = (filename) =>
  filename.startsWith('<') || TEST_FILE.test(filename);

module.exports = {
  allowsCraftUse,
  meta: {
    type: 'suggestion',
    docs: {
      description: 'Discourage synchronous craftUse calls outside test files.',
    },
    schema: [],
    messages: {
      preferYield:
        '`craftUse(...)` is mainly useful at synchronous test boundaries. In business code, prefer a named Craft primitive and `yield*` in its generator; keep `craftUse` for focused synchronous tests.',
    },
  },

  create(context) {
    const filename = context.getFilename();
    if (allowsCraftUse(filename)) return {};

    const craftUseNames = new Set();
    const emitOutputNames = new Set();
    const calls = [];

    // A listener or a subscriber cannot be a generator: this is the only way it
    // can run an output whose handler may be one.
    function runsOutput(argument) {
      return (
        argument?.type === 'CallExpression' &&
        argument.callee.type === 'Identifier' &&
        emitOutputNames.has(argument.callee.name)
      );
    }

    return {
      ImportDeclaration(node) {
        if (
          node.source.value !== '@craft-ts/core' &&
          node.source.value !== '@craft-ts/component'
        ) {
          return;
        }

        for (const specifier of node.specifiers) {
          if (
            specifier.type === 'ImportSpecifier' &&
            specifier.imported.type === 'Identifier' &&
            specifier.imported.name === 'craftUse'
          ) {
            craftUseNames.add(specifier.local.name);
          }
          if (specifier.imported?.name === 'emitOutput') {
            emitOutputNames.add(specifier.local.name);
          }
        }
      },
      CallExpression(node) {
        if (
          node.callee.type === 'Identifier' &&
          craftUseNames.has(node.callee.name) &&
          !runsOutput(node.arguments[0])
        ) {
          calls.push(node);
        }
      },
      'Program:exit'() {
        for (const node of calls) {
          context.report({ node, messageId: 'preferYield' });
        }
      },
    };
  },
};
