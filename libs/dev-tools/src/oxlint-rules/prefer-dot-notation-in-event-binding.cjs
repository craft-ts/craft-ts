const {
  COMPONENT_FACTORIES,
  isComponentFactory,
} = require('./component-factory-utils.cjs');
const { templateRegions } = require('./craft-template-region.cjs');

const EVENT_PROPERTIES = new Set([
  'click',
  'change',
  'input',
  'submit',
  'keydown',
  'keyup',
  'focus',
  'blur',
  'mouseenter',
  'mouseleave',
  'pointerdown',
  'pointerup',
  'press',
]);

module.exports = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Prefer dot notation when a Craft template binds to a statically named event method.',
    },
    fixable: 'code',
    schema: [],
    messages: {
      preferDot:
        'Pass the event callback as a reference (for example, `click: CounterView.addOne`), without `[]` or `()`. The template binds it; it does not run it.',
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const componentNames = new Set([...COMPONENT_FACTORIES]);

    return {
      ImportDeclaration(node) {
        if (node.source.value !== '@craft-ts/component') return;
        for (const specifier of node.specifiers) {
          if (
            specifier.type === 'ImportSpecifier' &&
            isComponentFactory(getIdentifierName(specifier.imported))
          ) {
            componentNames.add(specifier.local.name);
          }
        }
      },

      CallExpression(node) {
        if (
          node.callee.type !== 'Identifier' ||
          !componentNames.has(node.callee.name) ||
          node.arguments.length < 2
        ) {
          return;
        }

        const template = node.arguments[1];
        for (const region of templateRegions(template)) {
          walk(region, (child) => {
            if (
              child !== region &&
              isNestedCraftComponent(child, componentNames)
            ) {
              return 'skip';
            }
            if (!isEventProperty(child)) return;

            const call =
              child.value?.type === 'CallExpression' ? child.value : undefined;
            const member = call ? call.callee : child.value;
            const name = staticPropertyName(member);
            if (member?.type !== 'MemberExpression') {
              return;
            }

            const isComputedName = member.computed && isIdentifierName(name);
            const isCalledName = call && !member.computed;
            if (!isComputedName && !isCalledName) return;

            context.report({
              node: call ?? member,
              messageId: 'preferDot',
              fix(fixer) {
                const directMember = isComputedName
                  ? `${sourceCode.getText(member.object)}.${name}`
                  : sourceCode.getText(member);
                if (call && call.arguments.length > 0) return undefined;
                return fixer.replaceText(call ?? member, directMember);
              },
            });
          });
        }
      },
    };
  },
};

function isEventProperty(node) {
  if (node?.type !== 'Property' || node.computed) return false;
  const name = getIdentifierName(node.key);
  return Boolean(name && (EVENT_PROPERTIES.has(name) || /^on[A-Z]/.test(name)));
}

function staticPropertyName(node) {
  if (node?.type !== 'MemberExpression' || !node.computed) return undefined;
  if (
    node.property.type === 'Literal' &&
    typeof node.property.value === 'string'
  ) {
    return node.property.value;
  }
  return undefined;
}

function isIdentifierName(name) {
  return typeof name === 'string' && /^[$A-Z_a-z][$\w]*$/.test(name);
}

function isNestedCraftComponent(node, names) {
  return (
    node.type === 'CallExpression' &&
    node.callee.type === 'Identifier' &&
    names.has(node.callee.name)
  );
}

function getIdentifierName(node) {
  return node?.type === 'Identifier' ? node.name : undefined;
}

function walk(node, visitor) {
  if (!node || typeof node !== 'object') return;
  const action = node.type ? visitor(node) : undefined;
  if (action === 'skip') return;

  for (const [key, value] of Object.entries(node)) {
    if (key === 'parent' || key === 'tokens' || key === 'comments') continue;
    if (Array.isArray(value)) {
      for (const child of value) {
        if (child && typeof child.type === 'string') walk(child, visitor);
      }
    } else if (value && typeof value.type === 'string') {
      walk(value, visitor);
    }
  }
}
