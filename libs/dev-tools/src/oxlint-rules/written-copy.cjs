'use strict';

const ast = require('tsrs/ast');

/** Copy has letters: a separator or a number is not something to translate. */
const CARRIES_COPY = /\p{L}/u;

/** A path or a URL: `/api/images/`, `https://`. */
const ADDRESS = /^(?:[a-z][a-z\d+.-]*:)?\/\S/;

/** A hex or functional CSS colour, or one of the two colour keywords no UI shows. */
const CSS_COLOR =
  /^(?:#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\((?:[^()]|\([^()]*\))*\))$/i;
const CSS_COLOR_KEYWORD = /^(?:transparent|currentColor|currentcolor)$/;

const isCssColor = (text) =>
  CSS_COLOR.test(text) || CSS_COLOR_KEYWORD.test(text);

const carriesCopy = (text) =>
  typeof text === 'string' &&
  CARRIES_COPY.test(text) &&
  !ADDRESS.test(text) &&
  !isCssColor(text);

const MAX_DEPTH = 16;
const ALIAS = 1 << 21; // SymbolFlags.Alias

const TEXT_OPERATORS = new Set([
  ast.SyntaxKind.PlusToken,
  ast.SyntaxKind.BarBarToken,
  ast.SyntaxKind.QuestionQuestionToken,
]);

/**
 * Whether the function `callee` names, usually in another module, returns text
 * written in the source: a literal, a template, a table of labels.
 *
 * It descends through the shapes that keep text in place, and through the
 * functions and constants they name. A parameter, a method call (`toFixed`,
 * `format`) or a declaration without a body does not say where the text comes
 * from: nothing is proven, so the answer is `false`.
 */
function returnsWrittenCopy(callee, checker) {
  const seen = new Set();

  const declarationOf = (name) => {
    const symbol = checker.getSymbolAtLocation(name);
    if (!symbol) return undefined;
    return (symbol.flags & ALIAS ? checker.getAliasedSymbol(symbol) : symbol)
      .valueDeclaration;
  };

  const calls = (name, depth) => {
    const declaration = declarationOf(name);
    if (!declaration || seen.has(declaration)) return false;
    seen.add(declaration);
    const fn = ast.isVariableDeclaration(declaration)
      ? declaration.initializer
      : declaration;
    return Boolean(
      fn &&
        (ast.isFunctionDeclaration(fn) ||
          ast.isFunctionExpression(fn) ||
          ast.isArrowFunction(fn)) &&
        fn.body &&
        returnedExpressions(fn.body).some((part) => writes(part, depth + 1)),
    );
  };

  const writes = (node, depth) => {
    if (!node || depth > MAX_DEPTH) return false;
    const next = (child) => writes(child, depth + 1);
    if (ast.isStringLiteral(node) || ast.isNoSubstitutionTemplateLiteral(node))
      return carriesCopy(node.text);
    if (ast.isTemplateExpression(node))
      return (
        !ADDRESS.test(node.head.text) &&
        (carriesCopy(node.head.text) ||
          node.templateSpans.some((span) => carriesCopy(span.literal.text)))
      );
    if (
      ast.isParenthesizedExpression(node) ||
      ast.isAsExpression(node) ||
      ast.isSatisfiesExpression(node) ||
      ast.isNonNullExpression(node)
    )
      return next(node.expression);
    if (ast.isConditionalExpression(node))
      return next(node.whenTrue) || next(node.whenFalse);
    if (ast.isBinaryExpression(node))
      return (
        TEXT_OPERATORS.has(node.operatorToken.kind) &&
        (next(node.left) || next(node.right))
      );
    if (ast.isArrayLiteralExpression(node)) return node.elements.some(next);
    if (ast.isObjectLiteralExpression(node))
      return node.properties.some(
        (entry) => ast.isPropertyAssignment(entry) && next(entry.initializer),
      );
    if (
      ast.isElementAccessExpression(node) ||
      ast.isPropertyAccessExpression(node)
    )
      return next(node.expression);
    if (ast.isIdentifier(node)) {
      const declaration = declarationOf(node);
      if (
        !declaration ||
        seen.has(declaration) ||
        !ast.isVariableDeclaration(declaration)
      )
        return false;
      seen.add(declaration);
      return next(declaration.initializer);
    }
    if (ast.isCallExpression(node)) {
      const target = node.expression;
      if (ast.isIdentifier(target)) return calls(target, depth);
      // `[...].join(' · ')`: the parts are the text, the separator is not.
      return (
        ast.isPropertyAccessExpression(target) &&
        target.name.text === 'join' &&
        next(target.expression)
      );
    }
    return false;
  };

  return calls(
    ast.isPropertyAccessExpression(callee) ? callee.name : callee,
    0,
  );
}

/** What a function body answers, its nested functions left out. */
function returnedExpressions(body) {
  if (!ast.isBlock(body)) return [body];
  const returned = [];
  const visit = (node) => {
    if (ast.isFunctionLike(node)) return;
    if (ast.isReturnStatement(node)) {
      if (node.expression) returned.push(node.expression);
      return;
    }
    node.forEachChild(visit);
  };
  body.forEachChild(visit);
  return returned;
}

module.exports = { isCssColor, returnsWrittenCopy };
