const { isComponentFactory } = require('./component-factory-utils.cjs');
const { withTypes } = require('./rule-types.cjs');
const REACTIVE_BRANDS = ['SIGNAL', 'YIELDABLE_VALUE', 'INPUT_BRAND'];
const { NAMED_HTML_HELPERS } = require('./html-helpers.cjs');
const STRUCTURAL_HELPERS = new Set([
  'catchNode',
  'content',
  'deferNode',
  'forNode',
  'heading',
  'headingSection',
  'ifNode',
  'liveRegion',
  'matchNode',
  'pendingNode',
  'renderContent',
  'renderTemplate',
]);
const RENDER_HELPERS = new Set(['customElement', 'h', ...NAMED_HTML_HELPERS]);
const EVENT_NAMES = new Set([
  'blur',
  'change',
  'click',
  'contextmenu',
  'dblclick',
  'focus',
  'input',
  'keydown',
  'keypress',
  'keyup',
  'mousedown',
  'mouseup',
  'pointerenter',
  'pointerleave',
  'pointerdown',
  'pointerup',
  'reset',
  'scroll',
  'submit',
]);
const EAGER_CALLBACK_METHODS = new Set([
  'every',
  'filter',
  'find',
  'findIndex',
  'findLast',
  'findLastIndex',
  'flatMap',
  'forEach',
  'map',
  'reduce',
  'reduceRight',
  'some',
  'sort',
  // Promise callbacks used by deferNode resolve an insertion; they are not
  // reactive template bindings.
  'then',
]);
const PRESENTATION_FUNCTIONS = new Set(['Boolean', 'Number', 'String']);
const PRESENTATION_METHODS = new Set([
  'charAt',
  'padEnd',
  'padStart',
  'slice',
  'substring',
  'toLowerCase',
  'toString',
  'toUpperCase',
  'trim',
  // Router and style builders decorate an already-created CraftNode; the
  // call does not derive template data.
  'pipe',
]);
const SAFE_TEMPLATE_CALLS = new Set([
  'safeUrl',
  'safeResourceUrl',
  'safeUrlList',
  'safeLocalImageUrl',
  // `style:` writes typed variables through `assign(v.x, value)` from
  // @craft-ts/style: a presentation call, not a business derivation.
  'assign',
]);
// `unit.px(...)`, `unit.pct(...)`: the typed value an `assign` writes, built
// from @craft-ts/style's unit constructors. Presentation, like `assign`.
const STYLE_VALUE_NAMESPACES = new Set(['unit']);

const ARITHMETIC_OPERATORS = new Set(['+', '-', '*', '/', '%', '**']);

// Properties holding an identifier, not a displayed text.
const TECHNICAL_PROPERTIES = new Set([
  'aria-activedescendant',
  'aria-controls',
  'aria-describedby',
  'aria-labelledby',
  'aria-owns',
  'class',
  'for',
  'href',
  'htmlFor',
  'id',
  'key',
  'name',
  'src',
  'style',
]);
// Helpers whose object argument holds element properties. A component's object
// argument holds inputs, which may well be displayed.
const ELEMENT_HELPERS = new Set([
  ...RENDER_HELPERS,
  'heading',
  'headingSection',
  'liveRegion',
]);

// Inputs of a component that hold an identifier by their name. Any other input
// may be displayed.
const IDENTIFIER_INPUT =
  /^(?:id|for|htmlFor|aria-(?:activedescendant|controls|describedby|labelledby|owns)|data-.+|.*[a-z0-9]Ids?)$/;

const { templateRegions } = require('./craft-template-region.cjs');

module.exports = withTypes({
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require reactive values rendered by Craft components to be read inside granular bindings, and keep derived calls out of those bindings.',
    },
    schema: [],
    messages: {
      directRead:
        'Do not read a reactive value directly while building a Craft template. Wrap the rendered expression in a binding callback, for example `() => value()`.',
      derivedCall:
        'Do not call a derived helper or data transformation from a reactive Craft template binding. Expose the value through an insertion or service computed, then bind that value.',
      composedText:
        'Do not compose text in a reactive Craft template binding. Expose the text, or its translation, through an insertion or service computed, then bind that value.',
      arithmetic:
        'Do not calculate in a reactive Craft template binding. Expose the result through an insertion or service computed, then bind that value.',
      missingTypeInfo:
        'This rule requires TypeScript type information to identify reactive template values.',
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const parserServices = sourceCode.parserServices ?? context.parserServices;
    const checker = parserServices?.program?.getTypeChecker?.();
    const esTreeNodeToTSNodeMap = parserServices?.esTreeNodeToTSNodeMap;
    let reportedMissingTypeInfo = false;
    let craftNodeType;

    return {
      Program() {
        if (!checker || !esTreeNodeToTSNodeMap) {
          context.report({
            node: sourceCode.ast,
            messageId: 'missingTypeInfo',
          });
          reportedMissingTypeInfo = true;
        }
      },

      CallExpression(node) {
        if (
          reportedMissingTypeInfo ||
          !checker ||
          !esTreeNodeToTSNodeMap ||
          node.callee.type !== 'Identifier' ||
          !isComponentFactory(node.callee.name) ||
          node.arguments.length < 2
        ) {
          return;
        }
        for (const region of templateRegions(node.arguments[1])) {
          inspectTemplate(region, node.arguments[1]);
        }
      },
    };

    // `region` is what the component returns; `template` stays the function, so
    // the "am I inside a binding?" walks keep the same boundary as before.
    function inspectTemplate(region, template) {
      walk(region, (node) => {
        if (node !== region && isNestedCraftComponent(node)) {
          return 'skip';
        }
        const computation = computationKind(node);
        if (computation) {
          if (
            !isPartOfComputation(node) &&
            !isInsideEventOrAction(node, template) &&
            isInsideReactiveBinding(node, template) &&
            !isTechnicalIdentifier(node, template) &&
            !(
              computation === 'composedText' &&
              isComponentIdentifier(node, template)
            ) &&
            !(computation === 'arithmetic' && isIndexArithmetic(node))
          ) {
            context.report({ node, messageId: computation });
          }
          return;
        }
        if (
          node.type !== 'CallExpression' ||
          isInsideEventOrAction(node, template)
        ) {
          return;
        }

        if (node.arguments.length === 0 && isReactiveRead(node)) {
          if (
            !isInsideBindingOrAction(node, template) &&
            !isStructuralConditionSource(node)
          ) {
            context.report({ node, messageId: 'directRead' });
          }
          return;
        }

        if (
          isInsideReactiveBinding(node, template) &&
          !isRenderCall(node) &&
          !isYieldedCall(node) &&
          !isPresentationCall(node) &&
          !isReactiveRead(node) &&
          // Already reported with the whole text or calculation around it.
          !(
            isPartOfComputation(node) &&
            !isTechnicalIdentifier(node, template) &&
            !isComponentIdentifier(node, template)
          )
        ) {
          context.report({ node, messageId: 'derivedCall' });
        }
      });
    }

    // Text put together from values, or a calculation: `${a} items`, `a * 12`.
    // A comparison is not one of them.
    function computationKind(node) {
      if (node.type === 'TemplateLiteral') {
        return node.expressions.length > 0 ? 'composedText' : undefined;
      }
      if (
        node.type !== 'BinaryExpression' ||
        !ARITHMETIC_OPERATORS.has(node.operator)
      ) {
        return undefined;
      }
      return node.operator === '+' && isText(node)
        ? 'composedText'
        : 'arithmetic';
    }

    function isText(node) {
      const tsNode = esTreeNodeToTSNodeMap.get(node);
      return Boolean(
        tsNode &&
          checker.isTypeAssignableTo(
            checker.getTypeAtLocation(tsNode),
            checker.getStringType(),
          ),
      );
    }

    // `a + b + c` and `${a * 2} items` are one computation: only the whole is
    // reported.
    function isPartOfComputation(node) {
      let current = node.parent;
      while (current && !isFunctionNode(current)) {
        if (computationKind(current)) return true;
        current = current.parent;
      }
      return false;
    }

    // `Field({ inputId: … })`: an input named as an identifier.
    function isComponentIdentifier(node, template) {
      let current = node;
      while (current?.parent && current !== template) {
        if (isFunctionNode(current)) {
          const { name, call } = boundProperty(current);
          if (
            name &&
            IDENTIFIER_INPUT.test(name) &&
            call?.type === 'CallExpression' &&
            call.callee.type === 'Identifier' &&
            /^[A-Z]/.test(call.callee.name)
          ) {
            return true;
          }
        }
        current = current.parent;
      }
      return false;
    }

    function isTechnicalIdentifier(node, template) {
      let current = node;
      while (current?.parent && current !== template) {
        if (isViewTransitionName(current)) return true;
        if (isFunctionNode(current) && isTechnicalBinding(current)) return true;
        current = current.parent;
      }
      return false;
    }

    // `{ class: { active: fn } }` belongs to `class`: the outermost property of
    // the object decides.
    function boundProperty(fn) {
      let current = fn;
      let name;
      while (
        current.parent?.type === 'Property' ||
        current.parent?.type === 'ObjectExpression'
      ) {
        current = current.parent;
        if (current.type === 'Property') name = propertyName(current);
      }
      return { name, call: current.parent };
    }

    function isTechnicalBinding(fn) {
      const { name, call } = boundProperty(fn);
      return Boolean(
        name &&
          (TECHNICAL_PROPERTIES.has(name) || name.startsWith('data-')) &&
          call?.type === 'CallExpression' &&
          ELEMENT_HELPERS.has(callName(call)),
      );
    }

    function isViewTransitionName(node) {
      if (node.type !== 'Property' || propertyName(node) !== 'name') {
        return false;
      }
      const owner = node.parent?.parent;
      return (
        owner?.type === 'Property' && propertyName(owner) === 'viewTransition'
      );
    }

    // `(yield* index()) + 1`: only the view knows the position of a row.
    function isIndexArithmetic(node) {
      if (node.type === 'Literal') return typeof node.value === 'number';
      if (node.type === 'BinaryExpression') {
        return (
          ARITHMETIC_OPERATORS.has(node.operator) &&
          isIndexArithmetic(node.left) &&
          isIndexArithmetic(node.right)
        );
      }
      const read = node.type === 'YieldExpression' ? node.argument : node;
      return (
        read?.type === 'CallExpression' &&
        read.arguments.length === 0 &&
        read.callee.type === 'Identifier' &&
        isForNodeIndex(read.callee)
      );
    }

    // The second parameter of the row template given to `forNode`.
    function isForNodeIndex(reader) {
      let current = reader.parent;
      while (current) {
        if (isFunctionNode(current)) {
          const names = current.params.map((param) => param.name);
          const position = names.indexOf(reader.name);
          if (position !== -1) {
            const call = current.parent;
            return (
              position === 1 &&
              call?.type === 'CallExpression' &&
              callName(call) === 'forNode' &&
              call.arguments[2] === current
            );
          }
        }
        current = current.parent;
      }
      return false;
    }

    function isPresentationCall(node) {
      // Message catalogs often expose interpolation helpers (for example
      // `t().queueSummary(count)`). These format already-derived values for
      // display and do not belong in the business-derivation rule.
      if (
        node.callee.type === 'MemberExpression' &&
        !node.callee.computed &&
        node.callee.object.type === 'Identifier' &&
        node.callee.object.name === 'i18n' &&
        node.callee.property.type === 'Identifier' &&
        node.callee.property.name === 't'
      ) {
        return true;
      }
      if (
        node.callee.type === 'MemberExpression' &&
        !node.callee.computed &&
        node.callee.object.type === 'YieldExpression' &&
        node.callee.object.argument.type === 'CallExpression' &&
        node.callee.object.argument.callee.type === 'Identifier' &&
        node.callee.object.argument.callee.name === 't' &&
        node.callee.object.argument.arguments.length === 0
      ) {
        return true;
      }
      if (node.callee.type === 'Identifier') {
        return (
          PRESENTATION_FUNCTIONS.has(node.callee.name) ||
          SAFE_TEMPLATE_CALLS.has(node.callee.name)
        );
      }
      if (
        node.callee.type === 'MemberExpression' &&
        !node.callee.computed &&
        node.callee.object.type === 'Identifier' &&
        STYLE_VALUE_NAMESPACES.has(node.callee.object.name)
      ) {
        return true;
      }
      return (
        node.callee.type === 'MemberExpression' &&
        !node.callee.computed &&
        node.callee.property.type === 'Identifier' &&
        PRESENTATION_METHODS.has(node.callee.property.name)
      );
    }

    function isYieldedCall(node) {
      return (
        node.parent?.type === 'YieldExpression' && node.parent.argument === node
      );
    }

    function isReactiveRead(node) {
      const tsNode = esTreeNodeToTSNodeMap.get(node.callee);
      if (!tsNode) return false;
      return hasReactiveBrand(checker.getTypeAtLocation(tsNode), new Set());
    }

    function hasReactiveBrand(type, seen) {
      if (!type || seen.has(type)) return false;
      seen.add(type);
      if (type.isUnion?.() || type.isIntersection?.()) {
        return type.types.some((part) => hasReactiveBrand(part, seen));
      }
      return checker
        .getPropertiesOfType(type)
        .some((property) =>
          REACTIVE_BRANDS.some((brand) =>
            String(property.escapedName ?? property.name).includes(brand),
          ),
        );
    }

    function isInsideBindingOrAction(node, template) {
      let current = node.parent;
      while (current && current !== template) {
        if (isFunctionNode(current)) {
          if (isEventOrOutputCallback(current)) return true;
          if (isReactiveBindingFunction(current)) return true;
        }
        current = current.parent;
      }
      return false;
    }

    // A service shortcut passed directly to the named `ifNode` overload is
    // already a lazy Craft condition. It is consumed by the structural node,
    // so it is not an eager template read that needs another callback.
    function isStructuralConditionSource(node) {
      let current = node;
      while (
        current &&
        current.type !== 'ArrowFunctionExpression' &&
        current.type !== 'FunctionExpression'
      ) {
        current = current.parent;
      }
      const call = current?.parent;
      return (
        call?.type === 'CallExpression' &&
        call.callee.type === 'Identifier' &&
        call.callee.name === 'ifNode' &&
        call.arguments[0]?.type === 'Literal' &&
        typeof call.arguments[0].value === 'string' &&
        call.arguments[1] === current
      );
    }

    function isInsideReactiveBinding(node, template) {
      let current = node.parent;
      while (current && current !== template) {
        if (isFunctionNode(current)) {
          if (isEventOrOutputCallback(current)) return false;
          const renderCall = enclosingRenderCall(current);
          if (renderCall) {
            if (isReactiveBindingFunction(current)) return true;
            if (
              isStructuralTemplateFunction(
                current,
                renderCall,
                callName(renderCall),
              )
            ) {
              return false;
            }
          }
        }
        current = current.parent;
      }
      return false;
    }

    function isInsideEventOrAction(node, template) {
      let current = node.parent;
      while (current && current !== template) {
        if (isFunctionNode(current) && isEventOrOutputCallback(current)) {
          return true;
        }
        current = current.parent;
      }
      return false;
    }

    function isReactiveBindingFunction(fn) {
      const renderCall = enclosingRenderCall(fn);
      if (!renderCall) return !isEagerCollectionCallback(fn);
      const name = callName(renderCall);
      return !isStructuralTemplateFunction(fn, renderCall, name);
    }

    function isEagerCollectionCallback(fn) {
      const call = fn.parent;
      return Boolean(
        call?.type === 'CallExpression' &&
          call.callee.type === 'MemberExpression' &&
          !call.callee.computed &&
          call.callee.property.type === 'Identifier' &&
          EAGER_CALLBACK_METHODS.has(call.callee.property.name),
      );
    }

    function isStructuralTemplateFunction(fn, call, name) {
      const argument = directArgumentContaining(fn, call);
      const argumentIndex = argument ? call.arguments.indexOf(argument) : -1;
      const key = enclosingPropertyName(fn, call);

      if (name === 'forNode') {
        return argumentIndex === 2 || key === 'empty' || key === 'track';
      }
      if (name === 'ifNode') {
        return argumentIndex === 1 || argumentIndex === 2;
      }
      if (name === 'deferNode') {
        return (
          argumentIndex === 0 ||
          ['resolve', 'placeholder', 'loading', 'error'].includes(key)
        );
      }
      if (name === 'exhaustive') {
        // `matchNode.exhaustive` reads its source from its first argument;
        // `catchNode.exhaustive` and `fieldErrorNode.exhaustive` take only
        // the handlers, which build nodes.
        return takesOnlyNodeHandlers(call) || argumentIndex !== 0;
      }
      // A heading's content function is its text binding, exactly like a
      // paragraph's: the helper only picks the rank.
      if (name === 'heading') return false;
      return Boolean(name && STRUCTURAL_HELPERS.has(name));
    }

    function takesOnlyNodeHandlers(call) {
      return (
        call.callee.type === 'MemberExpression' &&
        call.callee.object.type === 'Identifier' &&
        ['catchNode', 'fieldErrorNode'].includes(call.callee.object.name)
      );
    }

    function directArgumentContaining(node, call) {
      let current = node;
      while (current?.parent && current.parent !== call) {
        current = current.parent;
      }
      return current?.parent === call ? current : undefined;
    }

    function enclosingPropertyName(node, call) {
      let current = node.parent;
      while (current && current !== call) {
        if (current.type === 'Property') return propertyName(current);
        current = current.parent;
      }
      return undefined;
    }

    function enclosingRenderCall(node) {
      let current = node.parent;
      while (current) {
        if (current.type === 'CallExpression') {
          return isRenderCall(current) ? current : undefined;
        }
        if (
          current.type !== 'Property' &&
          current.type !== 'ObjectExpression' &&
          current.type !== 'ArrayExpression' &&
          current.type !== 'SpreadElement' &&
          current.type !== 'TSAsExpression' &&
          current.type !== 'TSSatisfiesExpression' &&
          current.type !== 'ChainExpression'
        ) {
          return undefined;
        }
        current = current.parent;
      }
      return undefined;
    }

    function isRenderCall(node) {
      const name = callName(node);
      if (name && (RENDER_HELPERS.has(name) || STRUCTURAL_HELPERS.has(name))) {
        return true;
      }
      if (name === 'exhaustive') return true;
      return (
        isCraftNodeResult(node) ||
        (node.callee.type === 'Identifier' &&
          /^[A-Z]/.test(node.callee.name) &&
          ![
            'Array',
            'BigInt',
            'Boolean',
            'Date',
            'Number',
            'Object',
            'String',
          ].includes(node.callee.name))
      );
    }

    function isCraftNodeResult(node) {
      const tsNode = esTreeNodeToTSNodeMap.get(node);
      if (!tsNode) return false;
      const type = checker.getTypeAtLocation(tsNode);
      if (craftNodeType === undefined) {
        const sourceFile = tsNode.getSourceFile();
        const componentImport = sourceFile.statements.find(
          (statement) =>
            statement.moduleSpecifier?.text === '@craft-ts/component',
        );
        const moduleSymbol = componentImport?.moduleSpecifier
          ? checker.getSymbolAtLocation(componentImport.moduleSpecifier)
          : undefined;
        const craftNodeSymbol = moduleSymbol
          ? checker
              .getExportsOfModule(moduleSymbol)
              .find((symbol) => symbol.name === 'CraftNode')
          : undefined;
        craftNodeType = craftNodeSymbol
          ? checker.getDeclaredTypeOfSymbol(craftNodeSymbol)
          : null;
      }
      return Boolean(
        craftNodeType && checker.isTypeAssignableTo(type, craftNodeType),
      );
    }

    function callName(node) {
      if (node.callee.type === 'Identifier') return node.callee.name;
      if (
        node.callee.type === 'MemberExpression' &&
        !node.callee.computed &&
        node.callee.property.type === 'Identifier'
      ) {
        return node.callee.property.name;
      }
      return undefined;
    }

    function isEventOrOutputCallback(fn) {
      const property = fn.parent;
      if (property?.type !== 'Property' || property.value !== fn) return false;
      const name = propertyName(property);
      return Boolean(name && (EVENT_NAMES.has(name) || /^on[A-Z]/.test(name)));
    }

    function propertyName(property) {
      if (property.computed) return undefined;
      if (property.key.type === 'Identifier') return property.key.name;
      return property.key.type === 'Literal' &&
        typeof property.key.value === 'string'
        ? property.key.value
        : undefined;
    }

    function isNestedCraftComponent(node) {
      return (
        node.type === 'CallExpression' &&
        node.callee.type === 'Identifier' &&
        isComponentFactory(node.callee.name)
      );
    }

    function isFunctionNode(node) {
      return (
        node?.type === 'ArrowFunctionExpression' ||
        node?.type === 'FunctionExpression'
      );
    }

    function walk(node, visitor) {
      if (!node || typeof node.type !== 'string') return;
      if (visitor(node) === 'skip') return;
      const keys = sourceCode.visitorKeys[node.type] ?? [];
      for (const key of keys) {
        const child = node[key];
        if (Array.isArray(child)) {
          child.forEach((entry) => walk(entry, visitor));
        } else {
          walk(child, visitor);
        }
      }
    }
  },
});
