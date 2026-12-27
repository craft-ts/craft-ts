'use strict';

const { HEADING_HELPERS } = require('./html-helpers.cjs');
const { hyperscriptOf } = require('./hyperscript-walk.cjs');
const { propertyName } = require('./declarative-pattern-utils.cjs');

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'In Craft templates, use heading() instead of absolute h1–h6 so outline level comes from composition.',
    },
    schema: [],
    fixable: 'code',
    messages: {
      absolute:
        'Use heading(...) instead of {{callee}}(...). Absolute heading levels break when the component is composed under a different parent.',
    },
  },
  create(context) {
    const { parseHyperscriptCall } = hyperscriptOf(context);
    const filename = context.filename ?? context.getFilename() ?? '';
    if (/\.(spec|test)\.[cm]?[jt]sx?$/.test(filename)) return {};
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const found = [];
    return {
      CallExpression(node) {
        const call = parseHyperscriptCall(node);
        if (!call || !call.tag) return;
        if (
          HEADING_HELPERS.has(call.tag) ||
          (call.via === 'h' && HEADING_HELPERS.has(call.tag))
        ) {
          found.push({ node, call });
        }
      },
      'Program:exit'(program) {
        const fixable = found.filter(
          ({ call, node }) =>
            call.via === 'helper' && node.callee.type === 'Identifier',
        );
        const plan = planFix(sourceCode, program, fixable);
        let first = true;
        for (const { node, call } of found) {
          const callee = call.via === 'helper' ? call.tag : `h('${call.tag}')`;
          const fixes = fixable.some((entry) => entry.node === node);
          context.report({
            node,
            messageId: 'absolute',
            data: { callee },
            fix:
              fixes && plan
                ? (fixer) => {
                    // The first report carries the whole file-level fix (every
                    // call plus the imports), so the result compiles in one pass.
                    if (!first) return null;
                    first = false;
                    return plan(fixer);
                  }
                : null,
          });
        }
      },
    };
  },
};

const HEADING = 'heading';
const COMPONENT_MODULE = '@craft-ts/component';

// The fix replaces every absolute helper call with `heading(...)`, then makes
// the imports match: `heading` is imported when missing (an existing import,
// alias included, is reused) and a helper import nothing uses any more is
// dropped, since a dead import is itself a lint error.
function planFix(sourceCode, program, fixable) {
  if (fixable.length === 0) return null;

  const imports = program.body.filter(
    (statement) => statement.type === 'ImportDeclaration',
  );
  const importedHeading = findImportedName(imports, HEADING);
  const moduleScope = sourceCode.getScope(program);
  const headingTaken = moduleScope.set.get(HEADING);
  // `heading` is something else in this file: renaming calls would change meaning.
  if (headingTaken && !importedHeading) return null;
  const headingName = importedHeading ? importedHeading.local.name : HEADING;

  // Which helper specifiers lose every use once their calls are rewritten.
  const rewritten = new Set(fixable.map(({ node }) => node.callee));
  const removals = new Map();
  for (const specifier of imports.flatMap((declaration) =>
    declaration.importKind === 'type' ? [] : declaration.specifiers,
  )) {
    if (
      specifier.type !== 'ImportSpecifier' ||
      specifier.importKind === 'type' ||
      !HEADING_HELPERS.has(propertyName(specifier.imported))
    ) {
      continue;
    }
    const [variable] = sourceCode.getDeclaredVariables(specifier);
    if (
      variable &&
      variable.references.length > 0 &&
      variable.references.every((reference) =>
        rewritten.has(reference.identifier),
      )
    ) {
      removals.set(specifier.parent, [
        ...(removals.get(specifier.parent) ?? []),
        specifier,
      ]);
    }
  }

  const additionTarget = importedHeading
    ? null
    : imports.find(
        (declaration) =>
          declaration.source.value === COMPONENT_MODULE &&
          declaration.importKind !== 'type' &&
          declaration.specifiers.some(
            (specifier) => specifier.type === 'ImportSpecifier',
          ),
      );

  return (fixer) => {
    const fixes = fixable.map(({ node }) =>
      fixer.replaceText(node.callee, headingName),
    );
    const declarations = new Set([...removals.keys()]);
    if (additionTarget) declarations.add(additionTarget);
    for (const declaration of declarations) {
      fixes.push(
        ...rewriteNamedImports(
          sourceCode,
          fixer,
          declaration,
          removals.get(declaration) ?? [],
          declaration === additionTarget,
        ),
      );
    }
    if (!importedHeading && !additionTarget) {
      const last = imports[imports.length - 1];
      const statement = `import { ${HEADING} } from '${COMPONENT_MODULE}';`;
      fixes.push(
        last
          ? fixer.insertTextAfter(last, `\n${statement}`)
          : fixer.insertTextBeforeRange([0, 0], `${statement}\n\n`),
      );
    }
    return fixes;
  };
}

function findImportedName(imports, importedName) {
  for (const declaration of imports) {
    if (declaration.importKind === 'type') continue;
    for (const specifier of declaration.specifiers) {
      if (
        specifier.type === 'ImportSpecifier' &&
        specifier.importKind !== 'type' &&
        (specifier.imported.name ?? specifier.imported.value) === importedName
      ) {
        return specifier;
      }
    }
  }
  return null;
}

// Rewrites the `{ ... }` of one import: drops the given specifiers and, when
// asked, adds `heading`. An import left with nothing is removed entirely.
function rewriteNamedImports(
  sourceCode,
  fixer,
  declaration,
  removed,
  addHeading,
) {
  const named = declaration.specifiers.filter(
    (specifier) => specifier.type === 'ImportSpecifier',
  );
  const kept = named.filter((specifier) => !removed.includes(specifier));
  const texts = kept.map((specifier) => sourceCode.getText(specifier));
  if (addHeading) texts.push(HEADING);

  const hasOtherBindings = declaration.specifiers.length > named.length;
  if (texts.length === 0 && !hasOtherBindings) {
    const next = sourceCode.getText().slice(declaration.range[1]);
    const newline = /^[ \t]*\r?\n/.exec(next);
    return [
      fixer.removeRange([
        declaration.range[0],
        declaration.range[1] + (newline ? newline[0].length : 0),
      ]),
    ];
  }

  const multiline = declaration.loc.start.line !== declaration.loc.end.line;
  const separator = multiline
    ? `,\n${' '.repeat(named[0].loc.start.column)}`
    : ', ';
  const first = named[0];
  const last = named[named.length - 1];
  if (texts.length === 0) {
    // Only a default import remains: `import A, { h2 } from` -> `import A from`.
    const defaultSpecifier = declaration.specifiers.find(
      (specifier) => specifier.type !== 'ImportSpecifier',
    );
    const closing = sourceCode.getTokenAfter(last, {
      filter: (token) => token.value === '}',
    });
    return [fixer.removeRange([defaultSpecifier.range[1], closing.range[1]])];
  }
  return [
    fixer.replaceTextRange(
      [first.range[0], last.range[1]],
      texts.join(separator),
    ),
  ];
}
