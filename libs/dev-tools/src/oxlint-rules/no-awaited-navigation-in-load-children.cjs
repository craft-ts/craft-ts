'use strict';

/**
 * A navigation answers once its page is reached, and the page of a child route
 * waits for `loadChildren`. A loader that waits for a navigation to one of its
 * routes therefore waits for itself: the outlet stays empty, with no error.
 *
 * The rule follows the promise from the navigation call to the loader: `await`,
 * `craftAwait`, a return, a variable, a promise chain, and the functions the
 * loader itself waits for. It reads one file, so a service that the loader
 * calls is out of its reach.
 */
const { findVariable } = require('./craft-handle-utils.cjs');
const {
  calleeName,
  createCoreImportTracker,
  isFunction,
  propertyName,
  unwrap,
} = require('./declarative-pattern-utils.cjs');

const NAVIGATION_METHODS = new Set(['navigate', 'navigateByUrl']);
/** Methods of a promise whose result waits for that promise. */
const CHAIN_METHODS = new Set(['then', 'catch', 'finally']);
/** `Promise` methods that wait for every promise given. */
const GATHERING_METHODS = new Set(['all', 'allSettled']);
/** Calls that hand back what they are given, for the loader to wait on. */
const WRAPPER_CALLS = new Set(['withRetry', 'craftGen']);
/** Nodes whose value is the value of one of their expressions. */
const PASS_THROUGH = new Set([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'ChainExpression',
  'ParenthesizedExpression',
  'LogicalExpression',
]);

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow `loadChildren` waiting for a router navigation, which can wait for itself.',
      url: 'https://craft-ts.github.io/craft/guide/routing/scaling#do-not-await-a-navigation-in-loadchildren',
    },
    schema: [],
    messages: {
      awaited:
        '`loadChildren` waits for this navigation. The page of a child route waits for `loadChildren`, so a navigation to one of them waits for itself: the outlet stays empty, with no error. Call it without waiting for its answer: `void router.navigateByUrl(url)`.',
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const imports = createCoreImportTracker();
    const navigations = [];

    return {
      ImportDeclaration: imports.ImportDeclaration,

      CallExpression(node) {
        const callee = unwrap(node.callee);
        const method =
          callee.type === 'Identifier' ? callee.name : calleeName(node);
        if (callee.type === 'Identifier' || NAVIGATION_METHODS.has(method)) {
          navigations.push(node);
        }
      },

      // Last, so that a function or a variable used before it is declared is known.
      'Program:exit'() {
        for (const node of navigations) {
          if (isRouterNavigation(node) && loaderWaits(node, new Set())) {
            context.report({ node, messageId: 'awaited' });
          }
        }
      },
    };

    function isRouterNavigation(call) {
      const callee = unwrap(call.callee);
      if (callee.type === 'Identifier') return isDestructuredMethod(callee);
      if (callee.type !== 'MemberExpression' || callee.computed) return false;
      return isRouter(unwrap(callee.object));
    }

    // `const { navigateByUrl } = yield* CraftRouter();`
    function isDestructuredMethod(identifier) {
      const definition = findVariable(identifier, sourceCode)?.defs[0];
      if (definition?.type !== 'Variable') return false;
      const { id, init } = definition.node;
      if (id.type !== 'ObjectPattern' || !init || !isRouterValue(init)) {
        return false;
      }
      return id.properties.some(
        (property) =>
          property.type === 'Property' &&
          NAVIGATION_METHODS.has(propertyName(property.key)) &&
          property.value.name === identifier.name,
      );
    }

    /** Whether `node` holds the router: by what gave it, else by its name. */
    function isRouter(node) {
      if (isRouterValue(node)) return true;
      if (node.type === 'MemberExpression') {
        return !node.computed && isRouterName(propertyName(node.property));
      }
      if (node.type !== 'Identifier') return false;
      if (imports.resolve(node.name) === 'CraftRouter') return true;
      const definition = findVariable(node, sourceCode)?.defs[0];
      if (definition?.type === 'Variable') {
        const init = unwrap(definition.node.init);
        if (init && isRouterValue(init)) return true;
        // Built here, so it is not the router of the application.
        if (/^(ObjectExpression|NewExpression)$/.test(init?.type)) return false;
      }
      const annotation =
        definition?.name?.typeAnnotation?.typeAnnotation?.typeName;
      if (annotation && imports.resolve(annotation.name) === 'CraftRouter') {
        return true;
      }
      return isRouterName(node.name);
    }

    function isRouterName(name) {
      return /router$/i.test(name ?? '');
    }

    /** `yield* CraftRouter()` or `inject(CraftRouter)`. */
    function isRouterValue(node) {
      const value = unwrap(node);
      const call =
        value.type === 'YieldExpression' ? unwrap(value.argument) : value;
      if (call?.type !== 'CallExpression') return false;
      const name = imports.resolve(calleeName(call) ?? '');
      if (name === 'CraftRouter') return call.callee.type === 'Identifier';
      return (
        name === 'inject' &&
        imports.resolve(call.arguments[0]?.name) === 'CraftRouter'
      );
    }

    /** Whether `loadChildren` ends only after the value of `node` settles. */
    function loaderWaits(node, seen) {
      if (seen.has(node)) return false;
      seen.add(node);
      const parent = node.parent;
      if (PASS_THROUGH.has(parent.type)) return loaderWaits(parent, seen);
      switch (parent.type) {
        case 'AwaitExpression':
          return waitedBody(parent, seen);
        case 'ReturnStatement':
          return waitedBody(parent, seen);
        case 'ArrowFunctionExpression':
          return parent.body === node && functionWaited(parent, seen);
        // `yield*` of `CraftRouter.navigate(...)` gives the promise itself.
        case 'YieldExpression':
          return parent.delegate && loaderWaits(parent, seen);
        case 'ConditionalExpression':
          return parent.test !== node && loaderWaits(parent, seen);
        case 'VariableDeclarator':
          return (
            parent.id.type === 'Identifier' && readsWaited(parent.id, seen)
          );
        case 'AssignmentExpression':
          return (
            parent.left.type === 'Identifier' && readsWaited(parent.left, seen)
          );
        case 'MemberExpression':
          return (
            parent.object === node &&
            CHAIN_METHODS.has(propertyName(parent.property)) &&
            parent.parent.type === 'CallExpression' &&
            loaderWaits(parent.parent, seen)
          );
        case 'ArrayExpression':
          return isGathered(parent) && loaderWaits(parent.parent, seen);
        case 'CallExpression': {
          if (!parent.arguments.includes(node)) return false;
          const name = imports.resolve(calleeName(parent) ?? '');
          if (name === 'craftAwait') return waitedBody(parent, seen);
          return WRAPPER_CALLS.has(name) && loaderWaits(parent, seen);
        }
        default:
          return false;
      }
    }

    function isGathered(array) {
      const call = array.parent;
      return (
        call.type === 'CallExpression' &&
        call.callee.type === 'MemberExpression' &&
        call.callee.object.name === 'Promise' &&
        GATHERING_METHODS.has(propertyName(call.callee.property))
      );
    }

    function readsWaited(identifier, seen) {
      return (findVariable(identifier, sourceCode)?.references ?? []).some(
        (reference) =>
          reference.isRead() && loaderWaits(reference.identifier, seen),
      );
    }

    /** Whether the loader waits for the function that holds `node`. */
    function waitedBody(node, seen) {
      let current = node.parent;
      while (current && !isFunction(current)) current = current.parent;
      return Boolean(current) && functionWaited(current, seen);
    }

    /** Whether `fn` is the loader, or a function whose result it waits for. */
    function functionWaited(fn, seen) {
      return fn.type === 'FunctionDeclaration'
        ? usesWaited(fn.id, fn, seen)
        : positionWaited(fn, fn, seen);
    }

    /** Whether `fn`, written or named at `node`, is run for the loader. */
    function positionWaited(node, fn, seen) {
      if (seen.has(node)) return false;
      seen.add(node);

      let value = node;
      while (PASS_THROUGH.has(value.parent.type)) value = value.parent;
      const parent = value.parent;

      if (isLoaderProperty(parent, value)) return true;
      if (parent.type === 'VariableDeclarator') {
        return usesWaited(parent.id, fn, seen);
      }
      if (parent.type !== 'CallExpression') return false;
      // `go()`, `(async () => …)()` and `yield* go()` of a local generator.
      if (parent.callee === value) {
        const delegation = parent.parent;
        return fn.generator && delegation.type === 'YieldExpression'
          ? waitedBody(delegation, seen)
          : loaderWaits(parent, seen);
      }

      const name = imports.resolve(calleeName(parent) ?? '');
      // `withRetry(fn)` and `craftGen(fn)` are the function they are given.
      if (WRAPPER_CALLS.has(name)) return positionWaited(parent, fn, seen);
      if (name === 'craftAwait') return waitedBody(parent, seen);
      return CHAIN_METHODS.has(name) && loaderWaits(parent, seen);
    }

    /** A named function: every place that uses its name. */
    function usesWaited(id, fn, seen) {
      if (id?.type !== 'Identifier') return false;
      return (findVariable(id, sourceCode)?.references ?? []).some(
        (reference) =>
          reference.isRead() && positionWaited(reference.identifier, fn, seen),
      );
    }

    function isLoaderProperty(parent, value) {
      return (
        parent.type === 'Property' &&
        parent.value === value &&
        propertyName(parent.key) === 'loadChildren'
      );
    }
  },
};
