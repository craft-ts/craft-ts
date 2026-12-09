const {
  findProperty,
  isFunction,
  propertyName,
  unwrap,
  walk,
} = require('./declarative-pattern-utils.cjs');

const TEXT_INPUT_TYPES = new Set([
  'text',
  'search',
  'email',
  'tel',
  'url',
  'password',
  'number',
]);

function member(node, name) {
  return (
    node?.type === 'MemberExpression' &&
    !node.computed &&
    propertyName(node.property) === name
  );
}

// Only reason about an ordinary, explicit props literal. A spread or a computed
// property can override its value, handlers or submission target.
function propsOf(call) {
  const args = call.arguments;
  const position =
    args[0]?.type === 'Literal' && typeof args[0].value === 'string' ? 1 : 0;
  const props = args[position];
  if (
    props?.type !== 'ObjectExpression' ||
    props.properties.some((prop) => prop.type !== 'Property' || prop.computed)
  )
    return;
  return { props, position };
}

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Bind editable Craft text controls in locally submitted forms to a Craft field instead of hand wiring their draft.',
    },
    schema: [],
    messages: {
      manualField:
        'This submitted Craft form binds a draft manually with value and an input handler. Model the draft with state(..., insertForm(...)) and bind it with CraftFieldDirective. Keep the native submit and its local action; use insertFormSubmit only for mutation-backed submission.',
    },
  },
  create(context) {
    const source = context.sourceCode ?? context.getSourceCode();
    function binding(node) {
      if (node?.type !== 'Identifier') return;
      for (let scope = source.getScope(node); scope; scope = scope.upper) {
        if (scope.set.has(node.name)) return scope.set.get(node.name);
      }
    }

    function imported(node, name, pkg) {
      if (member(node, name)) {
        const def = binding(node.object)?.defs[0];
        return (
          def?.type === 'ImportBinding' &&
          def.node.type === 'ImportNamespaceSpecifier' &&
          def.parent.source.value === pkg
        );
      }
      const def = binding(node)?.defs[0];
      return (
        def?.type === 'ImportBinding' &&
        def.node.type === 'ImportSpecifier' &&
        propertyName(def.node.imported) === name &&
        def.parent.source.value === pkg
      );
    }

    function anyCall(fn, matches) {
      if (!isFunction(fn)) return false;
      const event = binding(fn.params[0]);
      if (!event) return false;
      let found = false;
      walk(fn.body, (node) => {
        if (found || isFunction(node)) return false;
        if (node.type === 'CallExpression' && matches(node, event))
          found = true;
      });
      return found;
    }

    function manuallyUpdatesDraft(handler) {
      return anyCall(handler, (call, event) => {
        if (call.callee.type !== 'MemberExpression') return false;
        let readsValue = false;
        for (const arg of call.arguments) {
          walk(arg, (node) => {
            if (readsValue || isFunction(node)) return false;
            if (
              member(node, 'value') &&
              (member(node.object, 'target') ||
                member(node.object, 'currentTarget')) &&
              binding(node.object.object) === event
            )
              readsValue = true;
          });
        }
        return readsValue;
      });
    }

    function submittedForm(call) {
      for (let node = call; node.parent; node = node.parent) {
        const parent = node.parent;
        if (
          parent.type !== 'CallExpression' ||
          !imported(parent.callee, 'form', '@craft-ts/component')
        )
          continue;
        const config = propsOf(parent);
        if (
          !config ||
          parent.arguments.indexOf(node) <= config.position ||
          findProperty(config.props, 'action')
        )
          return false;
        const submit = findProperty(config.props, 'submit')?.value;
        return anyCall(
          submit,
          ({ callee }, event) =>
            member(callee, 'preventDefault') &&
            binding(callee.object) === event,
        );
      }
      return false;
    }

    function hasFieldDirective(node) {
      for (
        let current = node;
        member(current.parent, 'pipe') && current.parent.object === current;

      ) {
        const pipe = current.parent.parent;
        if (pipe?.type !== 'CallExpression' || pipe.callee !== current.parent)
          return false;
        if (
          pipe.arguments.some((arg) => {
            const directive = unwrap(arg);
            return (
              directive?.type === 'CallExpression' &&
              imported(
                directive.callee,
                'CraftFieldDirective',
                '@craft-ts/core',
              )
            );
          })
        )
          return true;
        current = pipe;
      }
      return false;
    }

    return {
      CallExpression(node) {
        const textInput = imported(node.callee, 'input', '@craft-ts/component');
        if (
          !textInput &&
          !imported(node.callee, 'textarea', '@craft-ts/component')
        )
          return;
        const config = propsOf(node);
        if (!config) return;
        const { props } = config;
        const type = findProperty(props, 'type')?.value;
        if (
          textInput &&
          type &&
          (type.type !== 'Literal' || !TEXT_INPUT_TYPES.has(type.value))
        )
          return;
        if (
          ['readOnly', 'readonly', 'disabled'].some((key) => {
            const value = findProperty(props, key)?.value;
            return value && (value.type !== 'Literal' || value.value !== false);
          })
        )
          return;
        const value = findProperty(props, 'value')?.value;
        if (!value || value.type === 'Literal') return;
        const input = findProperty(props, 'input');
        if (
          input &&
          submittedForm(node) &&
          !hasFieldDirective(node) &&
          manuallyUpdatesDraft(input.value)
        ) {
          context.report({ node: input.key, messageId: 'manualField' });
        }
      },
    };
  },
};
