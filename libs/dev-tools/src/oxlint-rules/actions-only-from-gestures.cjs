/**
 * An action (a primitive's method, `set`/`update` of another primitive, a
 * service method, an `emit`) has two legitimate callers:
 *
 * 1. a user gesture: a template event handler;
 * 2. a primitive's own insertion, writing its OWN value through its context
 *    (`set`, `update`, `reload`, `cancelLoading`…), reactions included.
 *
 * Anywhere else (a loader, a craftEffect, a craftComputed, a service body, a
 * reaction or an insertion that targets ANOTHER primitive) the call
 * orchestrates by hand what the target should declare: `params`,
 * `on$` in its insertion, `insertStateReactOnMutation`.
 *
 * The rule walks up the enclosing functions of each action call to the first
 * one whose role it knows, and only reports when it is sure: a helper whose
 * caller it cannot see is never reported. Navigation is left to
 * `no-reactive-navigation`. A craftMethod, or a function published with
 * craftExpose, counts as part of the gesture by default
 * (`{ craftMethod: 'report' }` tightens it).
 *
 * What is an action: a primitive's built-in write (`set`, `update`, `reload`,
 * `mutate`…), a member an insertion or a craftMethod of the same file
 * declares, an `emit`/`next` on an event source (`x$`), and, for a service
 * declared elsewhere, a call with arguments whose result is dropped (a
 * command, not a read). That last guess is skipped in loaders (they call the
 * API), effects (they write to the outside world) and templates (their calls
 * produce bindings).
 */
const { isComponentFactory } = require('./component-factory-utils.cjs');
const { insertionYields } = require('./craft-insertion-utils.cjs');
const {
  calleeName,
  createCoreImportTracker,
  isFunction,
  propertyName,
  unwrap,
} = require('./declarative-pattern-utils.cjs');

const PRIMITIVES = new Set([
  'state',
  'query',
  'mutation',
  'asyncProcess',
  'queryParams',
  'pathParams',
  'craftStateMachine',
  'streamSignal',
]);
const BUILTIN_ACTIONS = new Set([
  'set',
  'update',
  'patch',
  'reset',
  'restore',
  'unset',
  'reload',
  'cancelLoading',
  'mutate',
  'method',
  'call',
]);
const TYPE_WRAPPERS = new Set([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'ParenthesizedExpression',
]);
/** Only an emission on an event source (`x$`) is an action: `random.next()` reads. */
const EMISSIONS = new Set(['emit', 'next']);
/** Calls with arguments that read: selectors, array and stream helpers. */
const READ_WITH_ARGS = new Set([
  'select',
  'selectOrCreate',
  'map',
  'filter',
  'some',
  'every',
  'includes',
  'indexOf',
  'slice',
  'at',
  'concat',
  'join',
  'pipe',
]);
const NAVIGATION = new Set(['navigate', 'navigateByUrl']);
const WHERE = {
  loader: 'a loader',
  effect: 'a craftEffect',
  computed: 'a craftComputed',
  reaction: 'a reaction (on$) outside the target',
  insertion: "another primitive's insertion",
  service: 'a service body',
  craftMethod: 'a craftMethod / craftExpose',
  render: 'a template render callback',
  guard: 'a route guard',
};

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Allow actions only from a template event handler (a user gesture) or from a primitive writing its own value in its insertion.',
    },
    schema: [
      {
        type: 'object',
        properties: { craftMethod: { enum: ['allow', 'report'] } },
        additionalProperties: false,
      },
    ],
    messages: {
      action:
        "'{{action}}' is called from {{where}}. Only a user gesture (a template event handler) calls an action, and a primitive writes only its own value from its insertion. Let the primitive that must change declare it: params, on$ in its insertion, insertStateReactOnMutation.",
    },
  },

  create(context) {
    const filename = context.filename ?? context.getFilename();
    if (/\.(spec|test)\.[cm]?[jt]sx?$/.test(filename)) return {};
    const reportCraftMethod = context.options[0]?.craftMethod === 'report';
    const imports = createCoreImportTracker();
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const handles = new Set();
    const declaredActions = new Set();
    const candidates = [];
    const resolve = (node) => imports.resolve(calleeName(node) ?? '');

    return {
      ImportDeclaration(node) {
        imports.ImportDeclaration(node);
        if (!String(node.source.value).startsWith('.')) return;
        for (const specifier of node.specifiers) {
          if (isServiceName(specifier.local.name))
            handles.add(specifier.local.name);
        }
      },

      VariableDeclarator(node) {
        const init = unwrap(node.init);
        const yielded = init?.type === 'YieldExpression' && init.delegate;
        const call = yielded ? unwrap(init.argument) : init;
        if (call?.type !== 'CallExpression') return;
        const name = resolve(call);
        const producesHandle = yielded
          ? PRIMITIVES.has(name) ||
            (call.callee.type === 'Identifier' &&
              isServiceName(call.callee.name))
          : name === 'craftService';
        if (producesHandle) bindNames(node.id);
      },

      CallExpression(node) {
        const name = resolve(node);
        if (name === 'craftMethod' && node.arguments[0]?.type === 'Literal') {
          declaredActions.add(String(node.arguments[0].value));
        }
        if (
          (PRIMITIVES.has(name) || name.startsWith('insert')) &&
          node.arguments.some(isFunction)
        ) {
          for (const fn of node.arguments.filter(isFunction)) {
            collectInsertionActions(fn);
          }
        }
        const callee = unwrap(node.callee);
        if (callee?.type !== 'MemberExpression' || callee.computed) return;
        const root = chainRoot(callee);
        if (root) {
          candidates.push({
            node,
            root,
            member: propertyName(callee.property),
            onSource: lastName(callee.object)?.endsWith('$') ?? false,
          });
        }
      },

      'Program:exit'() {
        for (const { node, root, member, onSource } of candidates) {
          if (!member || NAVIGATION.has(member)) continue;
          const emission = onSource && EMISSIONS.has(member);
          if (!emission) {
            if (!handles.has(root)) continue;
            if (EMISSIONS.has(member) && !declaredActions.has(member)) continue;
            const known =
              BUILTIN_ACTIONS.has(member) || declaredActions.has(member);
            // A member declared in another file: a command (its result is
            // dropped) with arguments, not a read whose value is used.
            const command =
              !known &&
              node.arguments.length > 0 &&
              !READ_WITH_ARGS.has(member) &&
              !/^(is|has|get|select|find)/.test(member) &&
              resultIsDropped(node);
            if (!known && !command) continue;
            const where = placeOf(node);
            if (!where) continue;
            // A loader calls the API, an effect writes to the outside world, a
            // render's calls produce bindings: only a known action counts there.
            if (command && ['loader', 'effect', 'render'].includes(where))
              continue;
            report(node, where);
            continue;
          }
          const where = placeOf(node, member === 'emit');
          if (!where) continue;
          report(node, where);
        }
      },
    };

    function report(node, where) {
      context.report({
        node,
        messageId: 'action',
        data: { action: sourceCode.getText(node.callee), where: WHERE[where] },
      });
    }

    function bindNames(pattern) {
      if (pattern.type === 'Identifier') handles.add(pattern.name);
      if (pattern.type === 'ObjectPattern') {
        for (const property of pattern.properties) {
          if (property.type === 'Property') bindNames(property.value);
        }
      }
    }

    /**
     * The functions an insertion publishes are actions: the methods it yields
     * (`craftMethod`, already collected), the functions it exposes with
     * `craftExpose('name', fn)`, and the emit methods of its `source$`.
     */
    function collectInsertionActions(fn) {
      for (const entry of insertionYields(fn)) {
        if (entry.isPrivate || entry.name === undefined) continue;
        const name = imports.resolve(entry.callee ?? '');
        if (name === 'source$') declaredActions.add(entry.name);
        if (
          name === 'craftExpose' &&
          isFunction(unwrap(entry.call.arguments[1]))
        ) {
          declaredActions.add(entry.name);
        }
      }
    }

    /**
     * The role of the first enclosing function that decides, or undefined
     * when the call is allowed or its caller cannot be known.
     */
    function placeOf(call, sourceEmission = false) {
      let viaReaction = false;
      for (let node = call.parent; node; node = node.parent) {
        if (!isFunction(node)) continue;
        // A named helper runs where it is called, which this walk cannot see.
        if (
          node.type === 'FunctionDeclaration' ||
          node.parent?.type === 'VariableDeclarator'
        ) {
          return undefined;
        }
        const role = roleOf(node, sourceEmission);
        if (role === 'handler') return undefined;
        if (role === 'craftMethod') {
          if (viaReaction && sourceEmission) return 'reaction';
          return reportCraftMethod ? 'craftMethod' : undefined;
        }
        if (role === 'reaction') {
          viaReaction = true;
          continue;
        }
        if (role === 'insertion' || role === 'service') {
          return viaReaction ? 'reaction' : role;
        }
        if (role) return role;
      }
      return undefined;
    }

    function roleOf(target, sourceEmission = false) {
      let fn = target;
      while (TYPE_WRAPPERS.has(fn.parent?.type)) fn = fn.parent;
      const parent = fn.parent;
      if (parent?.type === 'Property' && !parent.computed) {
        const key = propertyName(parent.key);
        if (
          (key === 'loader' || key === 'stream') &&
          configOfPrimitive(parent.parent)
        ) {
          return 'loader';
        }
        // In a template, a function-valued property is an event handler or a
        // component output (`press`); an input generator only reads.
        if (insideComponent(parent)) return 'handler';
        return undefined;
      }
      if (parent?.type === 'ArrayExpression') {
        const owner = parent.parent;
        if (
          owner?.type === 'Property' &&
          ['canActivate', 'canMatch', 'canDeactivate'].includes(
            propertyName(owner.key),
          )
        ) {
          return 'guard';
        }
        return undefined;
      }
      if (parent?.type !== 'CallExpression') return undefined;
      const name = resolve(parent);
      // `craftGen(function* …)` takes the role of where the wrapped generator goes.
      if (name === 'craftGen') return roleOf(parent, sourceEmission);
      // A function a service publishes is an action of its own, like a
      // craftMethod. A method an insertion yields belongs to that insertion: it
      // takes the insertion's role.
      if (name === 'craftMethod' || name === 'craftExpose') {
        // Emitting a gesture does not write another primitive. The graph's
        // source-trigger-ownership rule checks that a template owns the method.
        if (name === 'craftMethod' && sourceEmission) return 'craftMethod';
        return yieldedByInsertion(parent) ? undefined : 'craftMethod';
      }
      if (name === 'craftEffect' || name === 'craftWatch') return 'effect';
      if (name === 'craftComputed') return 'computed';
      if (name === 'on$') return 'reaction';
      if (name === 'craftService') return 'service';
      if (isComponentFactory(name)) return 'render';
      if (PRIMITIVES.has(name) && parent.arguments.indexOf(fn) >= 2)
        return 'insertion';
      if (name.startsWith('insert')) return 'insertion';
      return undefined;
    }

    /** `yield* craftMethod(…)` written directly in an insertion body. */
    function yieldedByInsertion(call) {
      let node = call.parent;
      while (node && !isFunction(node)) node = node.parent;
      // At module level the walk ends on the `null` parent of `Program`.
      return Boolean(node) && roleOf(node) === 'insertion';
    }

    function configOfPrimitive(object) {
      const call = object?.parent;
      return (
        object?.type === 'ObjectExpression' &&
        call?.type === 'CallExpression' &&
        PRIMITIVES.has(resolve(call))
      );
    }

    function insideComponent(node) {
      for (let current = node; current; current = current.parent) {
        if (
          current.type === 'CallExpression' &&
          isComponentFactory(resolve(current))
        ) {
          return true;
        }
      }
      return false;
    }
  },
};

/** `x(...)`, `yield* x(...)`, `void x(...)` as a statement: nothing reads the result. */
function resultIsDropped(call) {
  let node = call;
  while (
    node.parent &&
    ((node.parent.type === 'YieldExpression' && node.parent.delegate) ||
      node.parent.type === 'AwaitExpression' ||
      (node.parent.type === 'UnaryExpression' &&
        node.parent.operator === 'void') ||
      node.parent.type === 'ChainExpression' ||
      node.parent.type === 'TSAsExpression')
  ) {
    node = node.parent;
  }
  const parent = node.parent;
  return (
    parent?.type === 'ExpressionStatement' ||
    (parent?.type === 'ArrowFunctionExpression' && parent.body === node)
  );
}

/** `CounterView`, not `SEASON_CHOICES`: a constant is not a service. */
function isServiceName(name) {
  return /^[A-Z]/.test(name) && !/^[A-Z0-9_]+$/.test(name);
}

/** `events.done$` → `done$`; `source$` → `source$`. */
function lastName(node) {
  const current = unwrap(node);
  if (current?.type === 'Identifier') return current.name;
  if (current?.type === 'MemberExpression' && !current.computed) {
    return propertyName(current.property);
  }
  return undefined;
}

/** `a.b.c(...)`, `a.select(id).set(...)` → `a`. */
function chainRoot(member) {
  let node = member;
  while (node) {
    node = unwrap(node);
    if (node.type === 'MemberExpression') node = node.object;
    else if (node.type === 'CallExpression') node = node.callee;
    else break;
  }
  return node?.type === 'Identifier' ? node.name : undefined;
}
