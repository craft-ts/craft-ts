/**
 * Finds a delayed stream whose reaction moves a machine. Shared by
 * `no-delayed-transition`, which reports it, and `no-event-started-timer`, which
 * leaves it to that rule.
 */
const {
  isFunction,
  propertyName,
  unwrap,
  walk,
} = require('./declarative-pattern-utils.cjs');
const { findVariable } = require('./craft-handle-utils.cjs');
const { isImportedCallee } = require('./imported-callee-utils.cjs');

const CORE_PACKAGE = '@craft-ts/core';
const STREAM_PACKAGE = '@craft-ts/stream';
const DELAYS = ['delay', 'debounce', 'timer', 'interval'];

/**
 * The delaying operator of an `on$(source, reaction)` call that moves the
 * machine around it, or `undefined`.
 */
function findDelayedTransition(node, sourceCode) {
  if (!isImportedCallee(node.callee, 'on$', CORE_PACKAGE, sourceCode)) {
    return undefined;
  }
  const [source, reaction] = node.arguments;
  if (!source || !isFunction(unwrap(reaction))) return undefined;

  const transit = transitVariable(node, sourceCode);
  if (!transit || !calls(unwrap(reaction), transit, sourceCode)) {
    return undefined;
  }
  return findDelay(followConst(unwrap(source), sourceCode), sourceCode);
}

/** The variable the machine around `node` moves with, inside a step only. */
function transitVariable(node, sourceCode) {
  let step = node.parent;
  while (
    step &&
    !(
      step.type === 'CallExpression' &&
      isImportedCallee(step.callee, 'transitionStep', CORE_PACKAGE, sourceCode)
    )
  ) {
    step = step.parent;
  }
  let owner = step?.parent;
  while (owner && !isFunction(owner)) owner = owner.parent;
  const parameter = owner?.params[1];
  return parameter?.type === 'Identifier'
    ? findVariable(parameter, sourceCode)
    : undefined;
}

function calls(root, variable, sourceCode) {
  let found = false;
  walk(root, (child) => {
    if (
      child.type === 'CallExpression' &&
      child.callee.type === 'Identifier' &&
      findVariable(child.callee, sourceCode) === variable
    ) {
      found = true;
    }
  });
  return found;
}

/** `const x = <source>; on$(x, ...)` → `<source>`, one level. */
function followConst(expression, sourceCode) {
  if (expression?.type !== 'Identifier') return expression;
  const definition = findVariable(expression, sourceCode)?.defs[0];
  if (definition?.type !== 'Variable') return expression;
  return unwrap(definition.node.init) ?? expression;
}

/** The first delaying operator of a source that goes through `.pipe(...)`. */
function findDelay(source, sourceCode) {
  let piped = false;
  let delayed;
  walk(source, (child) => {
    if (child.type !== 'CallExpression') return;
    if (
      child.callee.type === 'MemberExpression' &&
      propertyName(child.callee.property) === 'pipe'
    ) {
      piped = true;
    }
    const name = DELAYS.find((each) =>
      isImportedCallee(child.callee, each, STREAM_PACKAGE, sourceCode),
    );
    if (name) delayed ??= { name, node: child };
  });
  return piped ? delayed : undefined;
}

module.exports = { findDelayedTransition };
