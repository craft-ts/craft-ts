/**
 * The `params` of a `events$` event describe an attempt that already happened:
 * what a `resolved` answered, what a `failed` could not do, what a `cancelled`
 * left unsent. They are not an instruction.
 *
 * Handing them back to a trigger (`mutate`, `call`, `method`, an `emit`) or
 * letting them decide a `reload()` replays the attempt by hand, dressed as a
 * reaction. The resource that must run again declares what it depends on
 * (`params`, `insertStateReactOnMutation`, `insertDeferWhenOffline`); it is not
 * told to run again from the log of what it did.
 *
 * Syntax only. Each reaction of `on$(x.events$, handler)` (or
 * `x.events$.subscribe(handler)`) is read on its own: the names that carry
 * `event.params` (the member, its destructuring, an alias, anything computed
 * from them) are followed up to a trigger call. A helper that receives the
 * params and triggers elsewhere is out of sight and not reported.
 */
const {
  calleeName,
  isFunction,
  propertyName,
  unwrap,
  walk,
} = require('./declarative-pattern-utils.cjs');

/** Calls that start work again. `reload` takes no argument: it is judged by its condition. */
const TRIGGERS = new Set([
  'mutate',
  'call',
  'method',
  'reload',
  'emit',
  'next',
]);

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Forbid feeding the params of an events$ event back into mutate, call, method, emit or a reload.',
    },
    schema: [],
    messages: {
      replay:
        "The params of an `events$` event describe what happened; they do not trigger. '{{trigger}}' replays the attempt by hand. Declare what the resource depends on instead (params, insertStateReactOnMutation, insertDeferWhenOffline).",
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    return {
      CallExpression(node) {
        const handler = reactionOf(node);
        if (handler) checkHandler(handler);
      },
    };

    function checkHandler(handler) {
      const [parameter] = handler.params;
      const events = new Set();
      const tainted = new Set();
      if (parameter) bindEvent(parameter, events, tainted);
      if (events.size === 0 && tainted.size === 0) return;

      // Fixed point: an alias or a computation from a tainted name is tainted.
      const declarators = [];
      walk(handler.body, (node) => {
        if (node.type === 'VariableDeclarator') declarators.push(node);
      });
      for (let changed = true; changed; ) {
        changed = false;
        for (const { id, init } of declarators) {
          if (!init) continue;
          const fromEvent = isEventObject(init, events);
          const carries = carriesParams(init, events, tainted);
          if (!fromEvent && !carries) continue;
          const before = tainted.size + events.size;
          if (fromEvent) bindEvent(id, events, tainted);
          else bindTainted(id, tainted);
          if (tainted.size + events.size !== before) changed = true;
        }
      }

      walk(handler.body, (node) => {
        if (node.type !== 'CallExpression') return;
        const name = calleeName(node);
        if (!name || !TRIGGERS.has(name)) return;
        if (unwrap(node.callee)?.type !== 'MemberExpression') return;
        const replays =
          name === 'reload'
            ? decidedByParams(node, handler, events, tainted)
            : node.arguments.some((argument) =>
                carriesParams(argument, events, tainted),
              ) || decidedByParams(node, handler, events, tainted);
        if (!replays) return;
        context.report({
          node,
          messageId: 'replay',
          data: { trigger: sourceCode.getText(node.callee) },
        });
      });
    }
  },
};

/** `on$(x.events$, handler)` and `x.events$.subscribe(handler)`. */
function reactionOf(call) {
  const name = calleeName(call);
  if (name === 'on$') {
    const [source, handler] = call.arguments;
    if (endsWithEvents(source) && isFunction(unwrap(handler))) {
      return unwrap(handler);
    }
  }
  if (name === 'subscribe') {
    const callee = unwrap(call.callee);
    const [handler] = call.arguments;
    if (endsWithEvents(callee.object) && isFunction(unwrap(handler))) {
      return unwrap(handler);
    }
  }
  return undefined;
}

function endsWithEvents(node) {
  const current = unwrap(node);
  if (current?.type === 'Identifier') return current.name === 'events$';
  if (current?.type === 'MemberExpression' && !current.computed) {
    return propertyName(current.property) === 'events$';
  }
  return false;
}

/** The handler parameter, or a `const e = event` alias: an object whose `params` is the subject. */
function bindEvent(pattern, events, tainted) {
  if (pattern.type === 'Identifier') events.add(pattern.name);
  if (pattern.type === 'AssignmentPattern')
    bindEvent(pattern.left, events, tainted);
  if (pattern.type === 'ObjectPattern') {
    for (const property of pattern.properties) {
      if (property.type !== 'Property' || property.computed) continue;
      if (propertyName(property.key) === 'params') {
        bindTainted(property.value, tainted);
      }
    }
  }
}

function bindTainted(pattern, tainted) {
  if (!pattern) return;
  if (pattern.type === 'Identifier') tainted.add(pattern.name);
  if (pattern.type === 'AssignmentPattern') bindTainted(pattern.left, tainted);
  if (pattern.type === 'RestElement') bindTainted(pattern.argument, tainted);
  if (pattern.type === 'ArrayPattern') {
    for (const element of pattern.elements) bindTainted(element, tainted);
  }
  if (pattern.type === 'ObjectPattern') {
    for (const property of pattern.properties) {
      bindTainted(
        property.type === 'Property' ? property.value : property,
        tainted,
      );
    }
  }
}

function isEventObject(node, events) {
  const current = unwrap(node);
  return current?.type === 'Identifier' && events.has(current.name);
}

/** Whether `node` is, or is computed from, `event.params` or a name that carries it. */
function carriesParams(node, events, tainted) {
  let found = false;
  walk(node, (current) => {
    if (found) return;
    if (current.type === 'Identifier' && tainted.has(current.name)) {
      found = true;
    } else if (
      current.type === 'MemberExpression' &&
      !current.computed &&
      propertyName(current.property) === 'params' &&
      isEventObject(current.object, events)
    ) {
      found = true;
    }
  });
  return found;
}

/** The trigger sits in a branch whose condition reads the params. */
function decidedByParams(call, handler, events, tainted) {
  let child = call;
  for (let node = call.parent; node && node !== handler; node = node.parent) {
    const test =
      (node.type === 'IfStatement' || node.type === 'ConditionalExpression') &&
      node.test !== child
        ? node.test
        : node.type === 'LogicalExpression' && node.right === child
          ? node.left
          : undefined;
    if (test && carriesParams(test, events, tainted)) return true;
    child = node;
  }
  return false;
}
