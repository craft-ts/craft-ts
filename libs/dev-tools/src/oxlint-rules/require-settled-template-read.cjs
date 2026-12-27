const { isComponentFactory } = require('./component-factory-utils.cjs');
const { withTypes } = require('./rule-types.cjs');
const { HOST_EVENT_NAMES } = require('./component-host-properties.cjs');
const { templateRegions } = require('./craft-template-region.cjs');
const {
  importedCall,
  isResourceCreator,
} = require('./craft-resource-read-utils.cjs');
const {
  declaratorOf,
  delegatedCall,
  findVariable,
  memberChain,
} = require('./craft-handle-utils.cjs');
const {
  findProperty,
  propertyName,
  walk,
} = require('./declarative-pattern-utils.cjs');
const { NAMED_HTML_HELPERS } = require('./html-helpers.cjs');

const COMPONENT = '@craft-ts/component';
const RENDER = new Set([
  ...NAMED_HTML_HELPERS,
  'customElement',
  'h',
  'heading',
  'forNode',
  'ifNode',
]);
const CONVERSIONS = new Set(['String', 'Number', 'Boolean', 'BigInt']);
const STATUS = new Set(['status', 'isLoading', 'hasValue', 'hasException']);

module.exports = withTypes({
  meta: {
    type: 'problem',
    docs: {
      description:
        'Keep async loading and exception requirements visible when rendering Craft resource results.',
    },
    schema: [],
    messages: {
      missingEmpty:
        'A resolved query may contain no rows. Decide what forNode should render with `empty: () => p("No results")` or explicitly `empty: () => []` for an optional list.',
      hiddenSettledRead:
        'Calling `{{resource}}.settledValue()` inside a plain template lambda can lose the source and exception markers. Bind `{{resource}}.settledValue` by reference or use `yield* settled({{resource}})` in a craftComputed.',
      rawResult:
        'Rendering `{{resource}}.value` bypasses loading and exception checks. Bind `{{resource}}.settledValue` by reference or derive with `yield* settled({{resource}})` in a craftComputed. Answer its loading, reloading and idle states with an asyncStateNode, its exceptions with an asyncStateNode or a catchNode, or render the resource state explicitly.',
    },
  },
  create(context) {
    const source = context.sourceCode ?? context.getSourceCode();
    const services = source.parserServices ?? context.parserServices;
    const checker = services?.program?.getTypeChecker();

    function isComponentCall(call) {
      const binding = importedCall(call, source);
      return binding?.pkg === COMPONENT && isComponentFactory(binding.name);
    }

    // Service projections may be imported or destructured. Do not infer a
    // resource from its name or even from the presence of a `value` signal.
    function hasSettledBrand(receiver) {
      const tsNode = services?.esTreeNodeToTSNodeMap?.get(receiver);
      if (!checker || !tsNode) return false;
      const type = checker.getNonNullableType(
        checker.getTypeAtLocation(tsNode),
      );
      const settled = type.getProperty('settledValue');
      if (!settled) return false;
      return checker
        .getTypeOfSymbolAtLocation(settled, tsNode)
        .getProperties()
        .some((property) =>
          String(property.escapedName).startsWith('__@CRAFT_SETTLED_BRAND@'),
        );
    }

    function isLocalResource(variable) {
      const declaration = declaratorOf(variable);
      if (
        declaration?.parent.kind !== 'const' ||
        declaration.id !== variable.identifiers[0]
      )
        return false;
      const creator = delegatedCall(declaration.init);
      return (
        isResourceCreator(creator, source) &&
        !findProperty(creator.arguments[1], 'identifier')
      );
    }

    // A status in an enclosing view can cover a nested read, but a status in
    // a separate conditional arm cannot be visible alongside that read.
    function branches(node, region) {
      const arms = [];
      for (
        let child = node;
        child !== region && child.parent;
        child = child.parent
      ) {
        const parent = child.parent;
        if (parent.type === 'ConditionalExpression' && parent.test !== child) {
          arms.push(child);
        } else if (parent.type === 'CallExpression') {
          const binding = importedCall(parent, source);
          if (binding?.pkg !== COMPONENT || binding.name !== 'ifNode') continue;
          const args = parent.arguments;
          const named = args.length === 4 || typeof args[0]?.value === 'string';
          if (args.indexOf(child) >= (named ? 2 : 1)) arms.push(child);
        }
      }
      return arms;
    }

    // A settled list can resolve successfully without any rows. Only require
    // a decision for an identifiable resource, never an arbitrary local loop.
    function checkEmpty(call) {
      const [reader, options] = call.arguments;
      if (
        options?.type !== 'ObjectExpression' ||
        options.properties.some(
          (property) => property.type === 'SpreadElement',
        ) ||
        findProperty(options, 'empty')
      )
        return;
      const binding = importedCall(call, source);
      if (binding?.pkg !== COMPONENT || binding.name !== 'forNode') return;
      const chain = reader?.type === 'MemberExpression' && memberChain(reader);
      if (!chain || chain.path.at(-1) !== 'settledValue') return;
      const variable = findVariable(chain.root, source);
      if (
        (variable && chain.path.length === 1 && isLocalResource(variable)) ||
        hasSettledBrand(reader.object)
      ) {
        context.report({ node: options, messageId: 'missingEmpty' });
      }
    }

    function inspect(region) {
      const reads = [];
      const managed = new Map();
      walk(region, (node) => {
        if (node.type === 'CallExpression' && isComponentCall(node))
          return false;
        if (node.type === 'CallExpression') checkEmpty(node);
        if (node.type === 'Property') {
          const key = propertyName(node.key);
          if (HOST_EVENT_NAMES.has(key) || /^on[A-Z]/.test(key)) return false;
        }
        if (node.type !== 'MemberExpression') return;
        const name = propertyName(node.property);
        if (name !== 'value' && name !== 'settledValue' && !STATUS.has(name))
          return;
        const chain = memberChain(node);
        if (!chain) return;
        const variable = findVariable(chain.root, source);
        if (!variable) return;
        const path = JSON.stringify(chain.path.slice(0, -1));
        if (STATUS.has(name)) {
          // A manual status view might render a sibling indicator. Keep this
          // exemption local to the same return, lexical binding and path.
          if (!managed.has(variable)) managed.set(variable, []);
          managed.get(variable).push({ path, arms: branches(node, region) });
          return;
        }
        if (!isRendered(node, region)) return;
        if (name === 'settledValue' && !inPlainLambda(node, region)) return;
        if (
          (chain.path.length === 1 && isLocalResource(variable)) ||
          hasSettledBrand(node.object)
        ) {
          if (name === 'settledValue') {
            context.report({
              node,
              messageId: 'hiddenSettledRead',
              data: { resource: source.getText(node.object) },
            });
          } else reads.push({ node, variable, path });
        }
      });
      for (const { node, variable, path } of reads) {
        const active = branches(node, region);
        if (
          managed
            .get(variable)
            ?.some(
              (guard) =>
                guard.path === path &&
                guard.arms.every((arm) => active.includes(arm)),
            )
        )
          continue;
        context.report({
          node,
          messageId: 'rawResult',
          data: { resource: source.getText(node.object) },
        });
      }
    }

    function inPlainLambda(node, region) {
      if (node.parent?.type !== 'CallExpression' || node.parent.callee !== node)
        return false;
      for (
        let current = node.parent;
        current && current !== region;
        current = current.parent
      ) {
        if (
          current.type === 'ArrowFunctionExpression' ||
          current.type === 'FunctionExpression'
        )
          return !current.generator;
        if (
          current.type === 'CallExpression' &&
          importedCall(current, source)?.pkg === COMPONENT
        )
          return false;
      }
      return false;
    }

    // Require a known render site, not an arbitrary method taking a reader
    // (for example, an action passed to a directive). Calls on the way out
    // can consume the value without displaying it, so do not guess.
    function isRendered(node, region) {
      let current = node;
      if (
        current.parent?.type === 'CallExpression' &&
        current.parent.callee === current
      ) {
        if (current.parent.arguments.length) return false;
        current = current.parent;
      }
      while (current !== region && current.parent) {
        const parent = current.parent;
        if (parent.type === 'ExpressionStatement') return false;
        if (parent.type === 'CallExpression') {
          const callee = parent.callee;
          if (
            callee.type === 'Identifier' &&
            CONVERSIONS.has(callee.name) &&
            parent.arguments[0] === current &&
            !findVariable(callee, source)?.defs.length
          ) {
            current = parent;
            continue;
          }
          const binding = importedCall(parent, source);
          if (binding?.pkg !== COMPONENT || !RENDER.has(binding.name))
            return false;
          return binding.name !== 'forNode' || parent.arguments[1] !== current;
        }
        current = parent;
      }
      return false;
    }

    return {
      CallExpression(node) {
        if (!isComponentCall(node)) return;
        for (const region of templateRegions(node.arguments[1]))
          inspect(region);
      },
    };
  },
});
