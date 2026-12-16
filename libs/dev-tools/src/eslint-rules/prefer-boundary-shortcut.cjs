// Boundary resolver -> the shortcut that samples the same value in one step.
//
// The list is explicit because a lint rule cannot read the TypeScript types of
// `@craft-ts/core` while it runs. `prefer-boundary-shortcut.spec.ts` derives the
// expected list from the sources of `craft-random-runtime.ts`,
// `temporal-runtime.ts` and `browser-boundaries.ts` and fails when this map
// drifts, so a new homonymous shortcut cannot be forgotten silently.
//
// `Console.debug/info/log/warn/error` are absent on purpose: they add call-site
// metadata, so `ConsoleService().log(...)` is not the same call as
// `Console.log(...)`.
const BOUNDARY_SHORTCUTS = new Map([
  [
    'CraftRandomRuntime',
    { boundary: 'CraftRandomRuntime', methods: ['next', 'uuid'] },
  ],
  [
    'CraftTemporalRuntime',
    { boundary: 'CraftTemporalRuntime', methods: ['dateNow', 'now'] },
  ],
  [
    'ConsoleService',
    {
      boundary: 'Console',
      methods: [
        'group',
        'groupCollapsed',
        'groupEnd',
        'time',
        'timeEnd',
        'trace',
      ],
    },
  ],
  [
    'LocalStorageService',
    {
      boundary: 'LocalStorage',
      methods: ['clear', 'getItem', 'key', 'length', 'removeItem', 'setItem'],
    },
  ],
  [
    'SessionStorageService',
    {
      boundary: 'SessionStorage',
      methods: ['clear', 'getItem', 'key', 'length', 'removeItem', 'setItem'],
    },
  ],
  [
    'CookiesService',
    { boundary: 'Cookies', methods: ['get', 'getAll', 'has', 'remove', 'set'] },
  ],
  [
    'BrowserLocationService',
    {
      boundary: 'BrowserLocation',
      methods: [
        'assign',
        'hash',
        'host',
        'hostname',
        'href',
        'origin',
        'pathname',
        'port',
        'protocol',
        'reload',
        'replace',
        'search',
      ],
    },
  ],
  [
    'BrowserHistoryService',
    {
      boundary: 'BrowserHistory',
      methods: [
        'back',
        'forward',
        'go',
        'length',
        'pushState',
        'replaceState',
        'state',
      ],
    },
  ],
  [
    'BrowserNavigatorService',
    {
      boundary: 'BrowserNavigator',
      methods: [
        'cookieEnabled',
        'language',
        'languages',
        'onLine',
        'sendBeacon',
        'share',
        'userAgent',
        'writeClipboardText',
      ],
    },
  ],
  [
    'BrowserPerformanceService',
    {
      boundary: 'BrowserPerformance',
      methods: ['clearMarks', 'clearMeasures', 'mark', 'measure', 'now'],
    },
  ],
  [
    'BrowserCryptoService',
    { boundary: 'BrowserCrypto', methods: ['digest', 'randomUUID'] },
  ],
  [
    'BrowserDocumentService',
    {
      boundary: 'BrowserDocument',
      methods: [
        'dir',
        'eventTarget',
        'hasFocus',
        'isValidSelector',
        'lang',
        'setDir',
        'setLang',
        'setTitle',
        'title',
        'visibilityState',
      ],
    },
  ],
  [
    'BrowserWindowService',
    {
      boundary: 'BrowserWindow',
      methods: [
        'alert',
        'confirm',
        'eventTarget',
        'innerHeight',
        'innerWidth',
        'onFocus',
        'scrollTo',
        'scrollX',
        'scrollY',
      ],
    },
  ],
]);

const LOOP_TYPES = new Set([
  'DoWhileStatement',
  'ForInStatement',
  'ForOfStatement',
  'ForStatement',
  'WhileStatement',
]);

const FUNCTION_TYPES = new Set([
  'ArrowFunctionExpression',
  'FunctionDeclaration',
  'FunctionExpression',
]);

module.exports = {
  boundaryShortcuts: BOUNDARY_SHORTCUTS,
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Prefer the boundary shortcut (`yield* CraftRandomRuntime.next()`) over resolving the boundary only to call one method on it.',
    },
    fixable: 'code',
    schema: [],
    messages: {
      preferShortcut:
        'Resolving the boundary only to call `{{method}}()` once is verbose. Yield the shortcut instead: `yield* {{boundary}}.{{method}}(...)`.',
    },
  },
  create(context) {
    const sourceCode = context.sourceCode;

    function findVariable(node, name) {
      let scope = sourceCode.getScope(node);
      while (scope) {
        const variable = scope.set.get(name);
        if (variable) return variable;
        scope = scope.upper;
      }
      return undefined;
    }

    // An unresolved or imported name is the Craft boundary; a local binding
    // with the same name is something else.
    function isImportedOrGlobal(node, name) {
      const variable = findVariable(node, name);
      return (
        !variable ||
        variable.defs.length === 0 ||
        variable.defs.every((definition) => definition.type === 'ImportBinding')
      );
    }

    function boundaryOfYield(node) {
      if (
        !node ||
        node.type !== 'YieldExpression' ||
        !node.delegate ||
        node.argument?.type !== 'CallExpression'
      ) {
        return undefined;
      }
      const call = node.argument;
      if (
        call.arguments.length !== 0 ||
        call.optional ||
        call.callee.type !== 'Identifier'
      ) {
        return undefined;
      }
      const entry = BOUNDARY_SHORTCUTS.get(call.callee.name);
      if (!entry || !isImportedOrGlobal(call.callee, call.callee.name)) {
        return undefined;
      }
      return { entry, resolver: call.callee.name };
    }

    // The shortcut is spelled with the boundary, which must be in scope. The
    // runtime shortcuts reuse the resolver's own binding; a service resolver
    // (`LocalStorageService`) needs its DSL (`LocalStorage`) imported already.
    function canSpellShortcut(node, entry, resolver) {
      return (
        entry.boundary === resolver ||
        (Boolean(findVariable(node, entry.boundary)) &&
          isImportedOrGlobal(node, entry.boundary))
      );
    }

    function enclosingFunction(node) {
      let current = node.parent;
      while (current && !FUNCTION_TYPES.has(current.type)) {
        current = current.parent;
      }
      return current;
    }

    function contains(outer, inner) {
      return (
        outer.range[0] <= inner.range[0] && inner.range[1] <= outer.range[1]
      );
    }

    // True when a loop between the use and the function re-runs the use
    // without re-running the declaration.
    function isRepeatedAfter(declaration, use) {
      let current = use.parent;
      while (current && !FUNCTION_TYPES.has(current.type)) {
        if (LOOP_TYPES.has(current.type) && !contains(current, declaration)) {
          return true;
        }
        current = current.parent;
      }
      return false;
    }

    const FREE_POSITIONS = new Set([
      'ArrayExpression',
      'ExpressionStatement',
      'ReturnStatement',
      'SpreadElement',
      'TemplateLiteral',
    ]);

    // `yield*` binds looser than any operator: it may stay bare only where an
    // assignment expression is expected.
    function needsParentheses(node) {
      const parent = node.parent;
      if (FREE_POSITIONS.has(parent.type)) return false;
      if (parent.type === 'VariableDeclarator') return parent.init !== node;
      if (parent.type === 'Property') return parent.value !== node;
      if (parent.type === 'AssignmentExpression') return parent.right !== node;
      if (parent.type === 'ConditionalExpression') return parent.test === node;
      if (parent.type === 'CallExpression' || parent.type === 'NewExpression') {
        return !parent.arguments.includes(node);
      }
      return true;
    }

    function shortcutText(call, member, boundary) {
      const text = `yield* ${boundary}.${sourceCode.text.slice(
        member.property.range[0],
        call.range[1],
      )}`;
      return needsParentheses(call) ? `(${text})` : text;
    }

    function asDirectMethodCall(identifierOrYield, entry) {
      const member = identifierOrYield.parent;
      if (
        member?.type !== 'MemberExpression' ||
        member.object !== identifierOrYield ||
        member.computed ||
        member.optional ||
        member.property.type !== 'Identifier' ||
        !entry.methods.includes(member.property.name)
      ) {
        return undefined;
      }
      const call = member.parent;
      if (
        call?.type !== 'CallExpression' ||
        call.callee !== member ||
        call.optional ||
        call.typeArguments ||
        call.typeParameters
      ) {
        return undefined;
      }
      return { call, member, method: member.property.name };
    }

    return {
      // `const random = yield* CraftRandomRuntime(); ... random.next()`
      VariableDeclarator(declarator) {
        const declaration = declarator.parent;
        if (
          declaration.type !== 'VariableDeclaration' ||
          declaration.kind !== 'const' ||
          declaration.declarations.length !== 1 ||
          declarator.id.type !== 'Identifier' ||
          !/^(BlockStatement|Program|StaticBlock)$/.test(
            declaration.parent.type,
          )
        ) {
          return;
        }
        const boundary = boundaryOfYield(declarator.init);
        if (!boundary) return;

        const variable = sourceCode
          .getDeclaredVariables(declarator)
          .find((candidate) => candidate.identifiers[0] === declarator.id);
        if (!variable) return;

        // Exactly one read, no write: any other use (a second call, a pass to
        // another function, a capture, a type query) needs the named handle.
        const references = variable.references.filter((ref) => !ref.init);
        if (references.length !== 1 || !references[0].isRead()) return;
        if (variable.references.some((ref) => ref.isWrite() && !ref.init)) {
          return;
        }

        const use = references[0].identifier;
        const functionNode = enclosingFunction(declarator);
        if (
          !functionNode ||
          !functionNode.generator ||
          enclosingFunction(use) !== functionNode ||
          isRepeatedAfter(declaration, use)
        ) {
          return;
        }

        const direct = asDirectMethodCall(use, boundary.entry);
        if (!direct) return;

        const { entry, resolver } = boundary;
        const fixable = canSpellShortcut(use, entry, resolver);

        context.report({
          node: declarator,
          messageId: 'preferShortcut',
          data: { boundary: entry.boundary, method: direct.method },
          fix: fixable
            ? (fixer) => {
                const next = sourceCode.getTokenAfter(declaration, {
                  includeComments: true,
                });
                return [
                  fixer.removeRange([
                    declaration.range[0],
                    next ? next.range[0] : declaration.range[1],
                  ]),
                  fixer.replaceText(
                    direct.call,
                    shortcutText(direct.call, direct.member, entry.boundary),
                  ),
                ];
              }
            : null,
        });
      },
      // `(yield* CraftTemporalRuntime()).dateNow()`
      YieldExpression(node) {
        const boundary = boundaryOfYield(node);
        if (!boundary) return;
        const direct = asDirectMethodCall(node, boundary.entry);
        if (!direct) return;

        const { entry, resolver } = boundary;
        const fixable = canSpellShortcut(node, entry, resolver);

        context.report({
          node: direct.call,
          messageId: 'preferShortcut',
          data: { boundary: entry.boundary, method: direct.method },
          fix: fixable
            ? (fixer) =>
                fixer.replaceText(
                  direct.call,
                  shortcutText(direct.call, direct.member, entry.boundary),
                )
            : null,
        });
      },
    };
  },
};
