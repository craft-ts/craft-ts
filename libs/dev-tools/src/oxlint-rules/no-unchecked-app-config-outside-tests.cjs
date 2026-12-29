'use strict';

const { relative, sep } = require('node:path');

const FORBIDDEN = 'uncheckedAppConfig';
const PACKAGE = /^@craft-ts\/component(\/.*)?$/;
const TEST_FILE = /\.(spec|test)\.[cm]?[jt]sx?$/;
const TEST_FOLDERS = new Set(['e2e', 'tests']);

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Allow uncheckedAppConfig, which turns off the provider check of the app start, in test files only.',
    },
    schema: [],
    messages: {
      outsideTests:
        'uncheckedAppConfig turns off the check that every route, screen and root component finds its services. Use it in tests only; here, pass the config to the start call and provide what it reports as missing.',
    },
  },
  create(context) {
    if (isTestFile(context.filename, context.cwd)) return {};

    const namespaces = new Set();
    const report = (node) =>
      context.report({ node, messageId: 'outsideTests' });
    const reportForbidden = (specifiers, imported) => {
      for (const specifier of specifiers) {
        if (nameOf(specifier[imported]) === FORBIDDEN) report(specifier);
      }
    };

    return {
      ImportDeclaration(node) {
        if (!isComponentPackage(node.source)) return;
        for (const specifier of node.specifiers) {
          if (specifier.type === 'ImportNamespaceSpecifier') {
            namespaces.add(specifier.local.name);
          }
        }
        reportForbidden(
          node.specifiers.filter(({ type }) => type === 'ImportSpecifier'),
          'imported',
        );
      },
      ExportNamedDeclaration(node) {
        if (!node.source || !isComponentPackage(node.source)) return;
        reportForbidden(node.specifiers, 'local');
      },
      MemberExpression(node) {
        if (nameOf(node.property) !== FORBIDDEN) return;
        const { object } = node;
        if (
          (object.type === 'Identifier' && namespaces.has(object.name)) ||
          isComponentImportCall(object)
        ) {
          report(node);
        }
      },
      VariableDeclarator(node) {
        if (node.id.type !== 'ObjectPattern') return;
        if (!isComponentImportCall(node.init)) return;
        reportForbidden(
          node.id.properties.filter(({ type }) => type === 'Property'),
          'key',
        );
      },
    };
  },
};

function isTestFile(filename, cwd) {
  return (
    TEST_FILE.test(filename) ||
    relative(cwd, filename)
      .split(sep)
      .slice(0, -1)
      .some((folder) => TEST_FOLDERS.has(folder))
  );
}

function isComponentPackage(source) {
  return typeof source.value === 'string' && PACKAGE.test(source.value);
}

function isComponentImportCall(node) {
  const value = node?.type === 'AwaitExpression' ? node.argument : node;
  return value?.type === 'ImportExpression' && isComponentPackage(value.source);
}

function nameOf(node) {
  return node?.type === 'Identifier' ? node.name : node?.value;
}
