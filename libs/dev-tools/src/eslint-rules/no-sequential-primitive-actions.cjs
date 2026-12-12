// A method that performs two actions in a row on primitives is orchestrating by
// hand what the primitives can declare. The rule follows how each receiver was
// obtained, never a method name: any `yield* handle.action()` counts.
const {
  BOUNDARY_SERVICES,
  declaratorOf,
  delegatedCall,
  findVariable,
  insideServiceFactory,
  isOwnPrimitiveCreation,
  isFunctionNode,
  isInsertionCallback,
  memberChain,
} = require('./craft-handle-utils.cjs');

const { CORE, importedCall } = require('./craft-resource-read-utils.cjs');
const {
  findProperty,
  propertyName,
  unwrap,
} = require('./declarative-pattern-utils.cjs');

const EVENT_PROPS = new Set([
  'click',
  'submit',
  'keydown',
  'keyup',
  'change',
  'input',
]);
const STATE_WRITES = new Set(['set', 'update', 'patch', 'reset']);

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Flag a generator that performs several yielded actions on primitives or services in sequence: declare the later ones as reactions of the first.',
    },
    schema: [],
    messages: {
      writeAfterMutation:
        'This handler calls {{write}} immediately after starting {{mutation}}. If the write depends on success, declare it on the target state with insertStateReactOnMutation instead of running it at submission.',
      sequence:
        'This generator performs {{count}} actions in one block ({{actions}}). Check whether one input is derived or whether a later action should also react when the first primitive changes elsewhere.',
    },
  },
  create(context) {
    const code = context.sourceCode ?? context.getSourceCode();

    const readMembers = new Set([
      'value',
      'status',
      'state',
      'hasValue',
      'hasException',
      'isLoading',
      'settledValue',
      'select',
      'resourceParamsSrc',
    ]);

    function isHandle(identifier) {
      const variable = findVariable(identifier, code);
      if (!variable) return false;
      const declarator = declaratorOf(variable);
      if (declarator) {
        const init = declarator.init;
        const origin = init && delegatedCall(init);
        return Boolean(origin && isOwnPrimitiveCreation(origin));
      }
      // A destructured parameter of an insertion: `function* ({ set, update }) { … }`.
      const definition = variable.defs[0];
      return (
        definition?.type === 'Parameter' && isInsertionCallback(definition.node)
      );
    }

    /** The label of the action a statement performs, or undefined. */
    function actionOf(statement) {
      const expression =
        statement.type === 'ExpressionStatement'
          ? statement.expression
          : statement.type === 'ReturnStatement'
            ? statement.argument
            : undefined;
      const call = expression ? delegatedCall(expression) : undefined;
      if (!call) return undefined;
      const callee = call.callee;
      if (callee.type === 'Identifier') {
        const variable = findVariable(callee, code);
        const definition = variable?.defs[0];
        if (
          definition?.type === 'Parameter' &&
          isInsertionCallback(definition.node)
        ) {
          return callee.name;
        }
        // A mutation handle is callable directly (unlike state/query handles).
        // Count only bindings whose initializer proves that origin.
        const init = declaratorOf(variable)?.init;
        const origin = init && delegatedCall(init);
        return isMutation(importedCall(origin, code)) ? callee.name : undefined;
      }
      const chain = memberChain(callee);
      if (!chain || chain.path.length === 0) return undefined;
      if (
        BOUNDARY_SERVICES.has(chain.root.name) ||
        readMembers.has(chain.path.at(-1))
      ) {
        return undefined;
      }
      return isHandle(chain.root)
        ? `${chain.root.name}.${chain.path.join('.')}`
        : undefined;
    }

    function isMutation(binding) {
      return (
        (binding?.pkg === CORE && binding.name === 'mutation') ||
        (binding?.pkg === '@craft-ts/effect' &&
          binding.name === 'mutationEffect')
      );
    }

    function statementsOf(fn) {
      return fn?.body?.type === 'BlockStatement' ? fn.body.body : [];
    }

    function yieldedIn(statement) {
      return delegatedCall(statement?.expression ?? statement?.argument);
    }

    function literalName(call) {
      const name = call?.arguments[0];
      return name?.type === 'Literal' && typeof name.value === 'string'
        ? name.value
        : undefined;
    }

    // Resolve only direct local craftService bindings. No guessing from a
    // .mutate or .clear name on a foreign object or imported service.
    function serviceFactoryOf(root) {
      const binding = findVariable(root, code);
      const local = declaratorOf(binding);
      if (local?.parent.kind !== 'const') return undefined;
      const acquire = delegatedCall(local.init);
      if (acquire?.callee.type !== 'Identifier') return undefined;
      const serviceBinding = findVariable(acquire.callee, code);
      const creator = declaratorOf(serviceBinding);
      if (
        creator?.parent.kind !== 'const' ||
        creator.id.type !== 'ObjectPattern'
      )
        return undefined;
      const call = unwrap(creator.init);
      const origin = importedCall(call, code);
      if (origin?.pkg !== CORE || origin.name !== 'craftService')
        return undefined;
      const name = findProperty(call.arguments[0], 'name')?.value;
      if (
        name?.type !== 'Literal' ||
        typeof name.value !== 'string' ||
        !name.value
      )
        return undefined;
      const getter = name.value[0].toUpperCase() + name.value.slice(1);
      if (
        !creator.id.properties.some(
          (entry) =>
            entry.type === 'Property' &&
            !entry.computed &&
            propertyName(entry.key) === getter &&
            entry.value === serviceBinding.identifiers[0],
        )
      )
        return undefined;
      return call.arguments.find(isFunctionNode);
    }

    function stateMethodWrites(state, name) {
      const insertion = state.arguments[2];
      const bindings = insertion?.params?.[0];
      if (bindings?.type !== 'ObjectPattern') return false;
      const mutations = bindings.properties
        .filter(
          (entry) =>
            entry.type === 'Property' &&
            !entry.computed &&
            STATE_WRITES.has(propertyName(entry.key)),
        )
        .map(({ value }) => value);
      for (const statement of statementsOf(insertion)) {
        const method = yieldedIn(statement);
        const declared = importedCall(method, code);
        if (
          declared?.pkg !== CORE ||
          declared.name !== 'craftMethod' ||
          literalName(method) !== name
        )
          continue;
        const callback = method.arguments.at(-1);
        const expression =
          callback?.body?.type === 'BlockStatement'
            ? (callback.body.body[0]?.expression ??
              callback.body.body[0]?.argument)
            : callback?.body;
        const call = delegatedCall(expression) ?? unwrap(expression);
        if (
          call?.type !== 'CallExpression' ||
          call.callee.type !== 'Identifier'
        )
          continue;
        if (mutations.includes(findVariable(call.callee, code)?.defs[0]?.name))
          return true;
      }
      return false;
    }

    function boundAction(statement) {
      const call = yieldedIn(statement);
      const chain = memberChain(call?.callee);
      if (chain?.path.length !== 2) return undefined;
      const [primitive, action] = chain.path;
      const factory = serviceFactoryOf(chain.root);
      for (const statement of statementsOf(factory)) {
        const creations =
          statement.type === 'VariableDeclaration'
            ? statement.declarations.map(({ init }) => delegatedCall(init))
            : [yieldedIn(statement)];
        for (const creator of creations) {
          if (literalName(creator) !== primitive) continue;
          const binding = importedCall(creator, code);
          const label = `${chain.root.name}.${primitive}.${action}`;
          if (action === 'mutate' && isMutation(binding))
            return {
              kind: 'mutation',
              label,
              root: findVariable(chain.root, code),
            };
          if (
            binding?.pkg === CORE &&
            binding.name === 'state' &&
            stateMethodWrites(creator, action)
          ) {
            return {
              kind: 'state',
              label,
              root: findVariable(chain.root, code),
            };
          }
        }
      }
      return undefined;
    }

    function templateHandlers(property) {
      if (property.computed || !EVENT_PROPS.has(propertyName(property.key)))
        return;
      if (property.value.type !== 'Identifier') return;
      const element = property.parent?.parent;
      if (importedCall(element, code)?.pkg !== '@craft-ts/component') return;
      let inTemplate = false;
      for (
        let ancestor = element.parent;
        ancestor;
        ancestor = ancestor.parent
      ) {
        const binding = importedCall(ancestor, code);
        if (
          binding?.pkg === '@craft-ts/component' &&
          binding.name === 'craftComponent'
        ) {
          inTemplate = true;
          break;
        }
      }
      if (!inTemplate) return;
      const variable = findVariable(property.value, code);
      const fn =
        variable?.defs.find(({ type }) => type === 'FunctionName')?.node ??
        declaratorOf(variable)?.init;
      if (!isFunctionNode(fn) || !fn.generator || insideServiceFactory(fn))
        return;
      namedHandlers.add(fn);
    }

    const namedHandlers = new Set();
    function checkNamedHandler(fn) {
      function visit(node) {
        if (node !== fn && isFunctionNode(node)) return;
        if (node.type === 'BlockStatement') {
          let start;
          for (const statement of node.body) {
            const action = boundAction(statement);
            if (action?.kind === 'mutation') start = action;
            if (
              action?.kind === 'state' &&
              start?.root === action.root &&
              start
            ) {
              context.report({
                node: statement,
                messageId: 'writeAfterMutation',
                data: { write: action.label, mutation: start.label },
              });
              start = undefined;
            }
          }
        }
        for (const key of code.visitorKeys[node.type] ?? []) {
          const child = node[key];
          if (Array.isArray(child)) child.forEach(visit);
          else if (child) visit(child);
        }
      }
      visit(fn);
    }

    function check(fn) {
      if (!fn.generator || !insideServiceFactory(fn)) return;
      const blocks = new Map();
      const visit = (node) => {
        if (!node || typeof node !== 'object') return;
        if (node !== fn && isFunctionNode(node)) return;
        if (node.type === 'BlockStatement') {
          const actions = node.body
            .map((statement) => ({ statement, action: actionOf(statement) }))
            .filter((entry) => entry.action);
          if (actions.length >= 2) blocks.set(node, actions);
        }
        for (const [key, value] of Object.entries(node)) {
          if (key === 'parent') continue;
          if (Array.isArray(value)) value.forEach(visit);
          else if (value && typeof value.type === 'string') visit(value);
        }
      };
      visit(fn.body);
      for (const actions of blocks.values()) {
        context.report({
          node: actions[1].statement,
          messageId: 'sequence',
          data: {
            count: String(actions.length),
            actions: actions.map((entry) => entry.action).join(', '),
          },
        });
      }
    }

    return {
      Property: templateHandlers,
      'Program:exit'() {
        for (const fn of namedHandlers) checkNamedHandler(fn);
      },
      FunctionExpression: check,
      ArrowFunctionExpression: check,
    };
  },
};
