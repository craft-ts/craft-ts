import { parseModule } from '@tsrx/core';
import { child, childNodes, isNode, list, prop, type Node } from './ast.ts';
import { ELEMENTS } from './elements.ts';
import { TsrxCompileError } from './error.ts';
import {
  print,
  sourceMap,
  type Part,
  type Position,
  type SourceMap,
} from './output.ts';
import {
  declaredNames,
  declaresType,
  isComponentImport,
  patternNames,
} from './scope.ts';

export interface CompileResult {
  readonly code: string;
  readonly map: SourceMap;
  /** Table des positions exactes, pour la vérification des types. */
  readonly positions: readonly Position[];
}

/** Ce qui peut apparaître dans un `.tsrx` accepté, en plus de `TS*`. */
const KNOWN_NODES: ReadonlySet<string> = new Set(
  (
    'Program Identifier PrivateIdentifier Literal TemplateLiteral TemplateElement ' +
    'TaggedTemplateExpression ArrayExpression ObjectExpression Property ' +
    'SpreadElement FunctionExpression ArrowFunctionExpression ' +
    'FunctionDeclaration ClassDeclaration ClassExpression ClassBody ' +
    'MethodDefinition PropertyDefinition StaticBlock Super ThisExpression ' +
    'MetaProperty UnaryExpression UpdateExpression BinaryExpression ' +
    'LogicalExpression AssignmentExpression ConditionalExpression ' +
    'CallExpression NewExpression MemberExpression ChainExpression ' +
    'ParenthesizedExpression SequenceExpression YieldExpression ' +
    'AwaitExpression ImportExpression ImportAttribute ExpressionStatement ' +
    'BlockStatement EmptyStatement DebuggerStatement ReturnStatement ' +
    'LabeledStatement BreakStatement ContinueStatement IfStatement ' +
    'SwitchStatement SwitchCase ThrowStatement TryStatement CatchClause ' +
    'WhileStatement DoWhileStatement ForStatement ForInStatement ' +
    'ForOfStatement VariableDeclaration VariableDeclarator ObjectPattern ' +
    'ArrayPattern RestElement AssignmentPattern ImportDeclaration ' +
    'ImportSpecifier ImportDefaultSpecifier ImportNamespaceSpecifier ' +
    'ExportNamedDeclaration ExportDefaultDeclaration ExportAllDeclaration ' +
    'ExportSpecifier Decorator ' +
    'JSXElement JSXFragment JSXOpeningElement JSXClosingElement ' +
    'JSXOpeningFragment JSXClosingFragment JSXIdentifier JSXMemberExpression ' +
    'JSXAttribute JSXExpressionContainer JSXEmptyExpression JSXText ' +
    'JSXIfExpression JSXForExpression'
  ).split(' '),
);

const UNSUPPORTED: Readonly<Record<string, string>> = {
  JSXStyleElement:
    '`<style>` n’est pas pris en charge : utiliser @craft-ts/style',
  JSXSwitchExpression:
    '`@switch` n’est pas pris en charge : utiliser matchNode',
  JSXTryExpression:
    '`@try` n’est pas pris en charge : utiliser asyncStateNode ou catchNode',
  JSXCodeBlock: '`@{ … }` n’est pas pris en charge',
  JSXSpreadAttribute:
    'un spread d’attributs n’est pas pris en charge : écrire les attributs',
  JSXSpreadChild: 'un spread d’enfants n’est pas pris en charge',
  JSXNamespacedName: 'un nom à espace de noms (`a:b`) n’est pas pris en charge',
};

const MARKUP: ReadonlySet<string> = new Set([
  'JSXElement',
  'JSXFragment',
  'JSXIfExpression',
  'JSXForExpression',
]);

const FUNCTIONS: ReadonlySet<string> = new Set([
  'FunctionExpression',
  'FunctionDeclaration',
  'ArrowFunctionExpression',
]);

/** Expressions dont on sait, à la seule lecture, qu'elles ne sont pas des props. */
const SELF_EVIDENT_CHILDREN: ReadonlySet<string> = new Set([
  'Literal',
  'TemplateLiteral',
  'ArrayExpression',
  'FunctionExpression',
  'ArrowFunctionExpression',
]);

/** Vrai si l'expression lit avec `yield` en dehors d'une fonction imbriquée. */
function yields(node: Node): boolean {
  return (
    node.type === 'YieldExpression' ||
    (!FUNCTIONS.has(node.type) && childNodes(node).some(yields))
  );
}

function hasMarkup(node: Node): boolean {
  return MARKUP.has(node.type) || childNodes(node).some(hasMarkup);
}

/** Un `yield` écrit dans la préparation, hors balisage et fonctions imbriquées. */
function yieldsOutsideMarkup(node: Node): boolean {
  return (
    node.type === 'YieldExpression' ||
    (!FUNCTIONS.has(node.type) &&
      !MARKUP.has(node.type) &&
      childNodes(node).some(yieldsOutsideMarkup))
  );
}

/** Un `yield` écrit dans le balisage, hors fonctions imbriquées. */
function yieldsInMarkup(node: Node): boolean {
  if (MARKUP.has(node.type)) return yields(node);
  return !FUNCTIONS.has(node.type) && childNodes(node).some(yieldsInMarkup);
}

/** Règle des blancs de JSX ; les espaces insécables sont gardées. */
function textValue(value: string): string {
  const lines = value.split(/\r\n|\n|\r/);
  return lines
    .map((line, index) => {
      let out = line;
      if (index > 0) out = out.replace(/^[ \t]+/, '');
      if (index < lines.length - 1) out = out.replace(/[ \t]+$/, '');
      return out;
    })
    .filter((line) => line !== '')
    .join(' ');
}

const gen = (text: string): Part => ({ text });

function join(pieces: readonly Part[][], separator: string): Part[] {
  return pieces.flatMap((piece, index) =>
    index === 0 ? piece : [gen(separator), ...piece],
  );
}

export function compile(source: string, filename: string): CompileResult {
  const fail = (reason: string, at: { start: number; end: number }): never => {
    throw new TsrxCompileError(reason, source, filename, at.start, at.end);
  };

  const program = parse(source, filename);
  const needed = new Set<string>();
  const neededTypes = new Set<string>();
  const imported = new Set<string>();
  /** Noms liés par les portées qui entourent le nœud en cours. */
  const scopes: string[][] = [];

  const bound = (name: string): boolean =>
    scopes.some((names) => names.includes(name));

  const scoped = <T>(node: Node, run: () => T): T => {
    scopes.push(declaredNames(node));
    try {
      return run();
    } finally {
      scopes.pop();
    }
  };

  const at = (text: string, range: { start: number; end: number }): Part => ({
    text,
    from: range.start,
    to: range.end,
    verbatim: text === source.slice(range.start, range.end),
  });
  const copy = (start: number, end: number): Part => ({
    text: source.slice(start, end),
    from: start,
    to: end,
    verbatim: true,
  });
  /** Un mot-clé TSRX (`@if`, `key`, `@empty`) à partir d'une position. */
  const keyword = (word: string, from: number, fallback: Node): Node => {
    const start = source.indexOf(word, from);
    return start < 0
      ? fallback
      : { type: 'Keyword', start, end: start + word.length };
  };

  /** Un nom que le compilateur écrit ne doit désigner que celui du paquet. */
  const use = (helper: string, at: Node): string => {
    if (bound(helper)) captured(helper, at);
    needed.add(helper);
    return helper;
  };

  const captured = (name: string, at: Node): never =>
    fail(
      `le nom \`${name}\` est déjà lié dans ce fichier et masquerait celui que le compilateur écrit : renommer la variable`,
      at,
    );

  /** Copie de la source, le balisage imbriqué étant traduit. */
  function code(node: Node): Part[] {
    const parts: Part[] = [];
    let cursor = node.start;
    const walk = (current: Node): void => {
      if (MARKUP.has(current.type)) {
        parts.push(copy(cursor, current.start), ...markup(current));
        cursor = current.end;
        return;
      }
      const factory = grammarOnlyFactory(current);
      if (factory) {
        parts.push(copy(cursor, factory.node.start), ...arrow(factory));
        cursor = factory.node.end;
        return;
      }
      scoped(current, () => childNodes(current).forEach(walk));
    };
    walk(node);
    parts.push(copy(cursor, node.end));
    return parts;
  }

  interface Factory {
    readonly node: Node;
    readonly body: Node;
  }

  /**
   * La fabrique d'un composant écrite `function*` pour la seule grammaire :
   * `yield*` n'est admis dans le balisage que dans un générateur. Une fois les
   * lectures enveloppées, il n'en reste aucune, et la fabrique redevient la
   * fonction fléchée qu'écrit l'hyperscript, avec le même type.
   */
  function grammarOnlyFactory(node: Node): Factory | undefined {
    if (node.type !== 'CallExpression') return undefined;
    const callee = child(node, 'callee');
    if (!callee || prop(callee, 'name') !== 'craftComponent') return undefined;
    if (!needed.has('craftComponent') || bound('craftComponent'))
      return undefined;
    const factory = list(node, 'arguments')[1];
    const body = factory ? child(factory, 'body') : undefined;
    if (
      factory?.type !== 'FunctionExpression' ||
      prop(factory, 'generator') !== true ||
      prop(factory, 'async') === true ||
      child(factory, 'id') ||
      child(factory, 'returnType') ||
      child(factory, 'typeParameters') ||
      !body ||
      yieldsOutsideMarkup(body) ||
      !yieldsInMarkup(body)
    )
      return undefined;
    return { node: factory, body };
  }

  function arrow({ node, body }: Factory): Part[] {
    return scoped(node, () => [
      gen('('),
      ...join(list(node, 'params').map(code), ', '),
      gen(') => '),
      ...(renderedOnly(body) ?? code(body)),
    ]);
  }

  /**
   * Un corps qui ne fait que rendre devient l'expression de la flèche, comme on
   * l'écrit en hyperscript. Les commentaires autour du `return` sont gardés.
   */
  function renderedOnly(body: Node): Part[] | undefined {
    const [statement, ...rest] = list(body, 'body');
    if (rest.length > 0 || statement?.type !== 'ReturnStatement')
      return undefined;
    const argument = child(statement, 'argument');
    if (!argument || !MARKUP.has(argument.type)) return undefined;
    const comments = (start: number, end: number): Part[] =>
      source.slice(start, end).trim() ? [copy(start, end)] : [];
    return [
      ...comments(body.start + 1, statement.start),
      ...markup(argument),
      ...comments(statement.end, body.end - 1),
    ];
  }

  /** Une valeur de balisage : rendue réactive si elle lit avec `yield*`. */
  function value(expression: Node, braces: Node): Part[] {
    if (!yields(expression)) {
      const inner = code(expression);
      return expression.type === 'SequenceExpression'
        ? [gen('('), ...inner, gen(')')]
        : inner;
    }
    if (hasMarkup(expression))
      fail(
        'du balisage dans une expression avec `yield*` n’est pas pris en charge : utiliser @if ou @for, ou ifNode ou forNode',
        expression,
      );
    const open = { start: braces.start, end: braces.start + 1 };
    const close = { start: braces.end - 1, end: braces.end };
    return [
      at('function* () { return ', open),
      ...code(expression),
      at('; }', close),
    ];
  }

  function expressionOf(container: Node): Node | undefined {
    const expression = child(container, 'expression');
    if (!expression || expression.type === 'JSXEmptyExpression')
      return undefined;
    if (expression.type === 'AwaitExpression')
      fail('`await` n’est pas pris en charge dans le balisage', expression);
    return expression;
  }

  interface Child {
    readonly parts: Part[];
    readonly start: number;
    /** L'expression écrite telle quelle, sans enveloppe réactive. */
    readonly bare?: Node;
  }

  function childOf(node: Node): Child | undefined {
    if (node.type === 'JSXText') {
      const raw = prop(node, 'value');
      const text = typeof raw === 'string' ? textValue(raw) : '';
      if (!text) return undefined;
      const written = source.slice(node.start, node.end);
      const lead = written.length - written.trimStart().length;
      const trail = written.length - written.trimEnd().length;
      const range = written.trim()
        ? { start: node.start + lead, end: node.end - trail }
        : node;
      return { parts: [at(JSON.stringify(text), range)], start: range.start };
    }
    if (node.type === 'JSXExpressionContainer') {
      const expression = expressionOf(node);
      if (!expression) return undefined;
      return {
        parts: value(expression, node),
        start: expression.start,
        ...(yields(expression) ? {} : { bare: expression }),
      };
    }
    if (MARKUP.has(node.type))
      return { parts: markup(node), start: node.start };
    return fail(UNSUPPORTED[node.type] ?? `${node.type} inattendu`, node);
  }

  function childrenOf(node: Node): Child[] {
    return list(node, 'children').flatMap((item) => childOf(item) ?? []);
  }

  function arrayOf(items: readonly Child[], range: Node): Part[] {
    if (items.length === 0) return [gen('[]')];
    if (items.length === 1) return items[0].parts;
    return [
      at('[', { start: items[0].start, end: items[0].start + 1 }),
      ...join(
        items.map((item) => item.parts),
        ', ',
      ),
      at(']', { start: range.end - 1, end: range.end }),
    ];
  }

  function markup(node: Node): Part[] {
    switch (node.type) {
      case 'JSXElement':
        return element(node);
      case 'JSXFragment': {
        const items = childrenOf(node);
        return [
          gen('['),
          ...join(
            items.map((item) => item.parts),
            ', ',
          ),
          gen(']'),
        ];
      }
      case 'JSXIfExpression':
        return conditional(node, keyword('@if', node.start, node));
      case 'JSXForExpression':
        return repeat(node);
      default:
        return fail(UNSUPPORTED[node.type] ?? `${node.type} inattendu`, node);
    }
  }

  /** `(x)` d'une branche : déclarations `const`, puis le balisage rendu. */
  function branch(
    block: Node,
    parameters: readonly Part[],
    names: readonly string[] = [],
  ): Part[] {
    const arrowHead = [...parameters, gen(' => ')];
    if (block.type !== 'BlockStatement')
      return [...arrowHead, ...markup(block)];
    return scoped(block, () => {
      const setup: Node[] = [];
      const output: Node[] = [];
      for (const statement of list(block, 'body')) {
        if (MARKUP.has(statement.type)) {
          output.push(statement);
          continue;
        }
        if (
          statement.type !== 'VariableDeclaration' ||
          prop(statement, 'kind') !== 'const'
        )
          fail(
            'un bloc de balisage n’accepte que des `const` puis des éléments (texte : `<>texte</>`)',
            statement,
          );
        if (output.length > 0)
          fail('les `const` d’un bloc précèdent le balisage', statement);
        if (yields(statement))
          fail(
            '`yield*` est impossible dans le corps d’une branche : lire dans le balisage',
            statement,
          );
        const redeclared = list(statement, 'declarations')
          .flatMap((declaration) => patternNames(child(declaration, 'id')))
          .find((name) => names.includes(name));
        if (redeclared)
          fail(
            `\`${redeclared}\` est déjà un paramètre de la boucle : choisir un autre nom`,
            statement,
          );
        setup.push(statement);
      }
      const rendered =
        output.length === 1
          ? markup(output[0])
          : [gen('['), ...join(output.map(markup), ', '), gen(']')];
      if (setup.length === 0) return [...arrowHead, ...rendered];
      return [
        ...arrowHead,
        gen('{ '),
        // La fin de ligne de la source n'est pas copiée : chaque `const` se ferme.
        ...setup.flatMap((statement) => [
          ...code(statement),
          gen(source[statement.end - 1] === ';' ? ' ' : '; '),
        ]),
        gen('return '),
        ...rendered,
        gen('; }'),
      ];
    });
  }

  function conditional(node: Node, word: Node): Part[] {
    const test = child(node, 'test');
    const consequent = child(node, 'consequent');
    if (!test || !consequent) return fail('`@if` incomplet', node);

    let name: Node | undefined;
    let condition = test;
    if (test.type === 'SequenceExpression') {
      const [first, second, ...rest] = list(test, 'expressions');
      const label = first ? prop(first, 'value') : undefined;
      if (typeof label !== 'string' || !label || !second || rest.length > 0)
        return fail(
          "un `@if` nommé s’écrit `@if ('nom', condition)`, le nom étant une chaîne littérale",
          test,
        );
      name = first;
      condition = second;
    }
    const reference =
      condition.type === 'Identifier' || condition.type === 'MemberExpression';
    if (!name && (yields(condition) || !reference))
      return fail(
        "cette condition de `@if` n’a pas de nom : écrire `@if ('nom', condition)`",
        condition,
      );

    const parenthesis = {
      type: 'Braces',
      start: source.lastIndexOf('(', condition.start),
      end: source.indexOf(')', condition.end) + 1,
    };
    const alternate = child(node, 'alternate');
    const otherwise = alternate
      ? alternate.type === 'IfStatement' || alternate.type === 'JSXIfExpression'
        ? [
            gen(', () => '),
            ...conditional(
              alternate,
              keyword(
                'if',
                source.lastIndexOf('else', alternate.start),
                alternate,
              ),
            ),
          ]
        : [gen(', '), ...branch(alternate, [gen('()')])]
      : [];

    return [
      at(use('ifNode', word), word),
      gen('('),
      ...(name ? [...code(name), gen(', ')] : []),
      ...value(condition, parenthesis),
      gen(', '),
      ...branch(consequent, [gen('()')]),
      ...otherwise,
      gen(')'),
    ];
  }

  function repeat(node: Node): Part[] {
    const left = child(node, 'left');
    const right = child(node, 'right');
    const body = child(node, 'body');
    const key = child(node, 'key');
    const index = child(node, 'index');
    const empty = child(node, 'empty');
    const declarator = left ? list(left, 'declarations')[0] : undefined;
    const item = declarator ? child(declarator, 'id') : undefined;
    if (!left || !right || !body || !item || prop(left, 'kind') !== 'const')
      return fail('`@for` s’écrit `@for (const item of source; key …)`', node);
    if (prop(node, 'await') === true)
      return fail('`@for await` n’est pas pris en charge', node);
    if (!key) return fail('`@for` exige une clé stable : `; key …`', node);
    if (yields(key))
      return fail('la clé d’un `@for` ne peut pas lire avec `yield*`', key);

    const word = keyword('@for', node.start, node);
    const forNode = use('forNode', word);
    const source_ = value(right, {
      type: 'Braces',
      start: right.start,
      end: right.end,
    });

    scopes.push([...patternNames(item), ...(index ? patternNames(index) : [])]);
    try {
      const reads = (current: Node, name: string): boolean =>
        (current.type === 'Identifier' && prop(current, 'name') === name) ||
        childNodes(current).some((next) => reads(next, name));
      const keyUsesIndex =
        !!index && patternNames(index).some((name) => reads(key, name));
      const keyParts = code(key);
      const trackBody =
        key.type === 'ObjectExpression' || key.type === 'SequenceExpression'
          ? [gen('('), ...keyParts, gen(')')]
          : keyParts;
      const names = [item, ...(index ? [index] : [])];
      const emptyParts = empty
        ? [
            gen(', '),
            at('empty', keyword('@empty', body.end, empty)),
            gen(': '),
            ...branch(empty, [gen('()')]),
          ]
        : [];
      return [
        at(forNode, word),
        gen('('),
        ...source_,
        gen(', { '),
        at('track', keyword('key', right.end, key)),
        gen(': ('),
        ...code(item),
        ...(keyUsesIndex && index ? [gen(', '), ...code(index)] : []),
        gen(') => '),
        ...trackBody,
        ...emptyParts,
        gen(' }, '),
        ...forBody(body, names),
        gen(')'),
      ];
    } finally {
      scopes.pop();
    }
  }

  function forBody(body: Node, names: readonly Node[]): Part[] {
    return branch(
      body,
      [gen('('), ...join(names.map(code), ', '), gen(')')],
      names.flatMap(patternNames),
    );
  }

  function element(node: Node): Part[] {
    const opening = child(node, 'openingElement');
    const tag = opening ? child(opening, 'name') : undefined;
    if (!opening || !tag) return fail('élément sans nom', node);
    if (tag.type !== 'JSXIdentifier' && tag.type !== 'JSXMemberExpression')
      return fail(
        UNSUPPORTED[tag.type] ??
          'un nom de balise dynamique n’est pas pris en charge',
        tag,
      );
    const tagText = source.slice(tag.start, tag.end);
    const root = tagText.split('.')[0];
    const intrinsic = tag.type === 'JSXIdentifier' && /^[a-z]/.test(tagText);
    if (tagText === 'style') return fail(UNSUPPORTED['JSXStyleElement'], tag);

    let component = !intrinsic;
    if (intrinsic) {
      if (ELEMENTS.has(tagText)) {
        if (bound(tagText))
          return fail(
            `le nom \`${tagText}\` est déjà lié dans ce fichier et masquerait la balise <${tagText}> : renommer la variable`,
            tag,
          );
        needed.add(tagText);
      } else if (bound(tagText) || imported.has(tagText)) component = true;
      else
        return fail(
          `<${tagText}> n’est ni un élément de l’hyperscript ni un composant en portée`,
          tag,
        );
    } else if (!/\./.test(tagText) && !bound(root) && !imported.has(root)) {
      return fail(`le composant \`${root}\` n’est pas en portée`, tag);
    }

    const typeArguments = child(opening, 'typeArguments');
    if (typeArguments && !component)
      return fail(
        `<${tagText}> n’accepte pas d’arguments de type`,
        typeArguments,
      );

    let nodeName: Part[] | undefined;
    const properties: Part[][] = [];
    const pipes: Part[] = [];
    const seen = new Set<string>();
    for (const attribute of list(opening, 'attributes')) {
      if (attribute.type !== 'JSXAttribute')
        return fail(
          UNSUPPORTED[attribute.type] ?? `${attribute.type} inattendu`,
          attribute,
        );
      const nameNode = child(attribute, 'name');
      if (!nameNode || nameNode.type !== 'JSXIdentifier')
        return fail(UNSUPPORTED['JSXNamespacedName'], attribute);
      const name = source.slice(nameNode.start, nameNode.end);
      const raw = child(attribute, 'value');
      const expression =
        raw?.type === 'JSXExpressionContainer' ? expressionOf(raw) : undefined;
      if (raw && !expression && raw.type !== 'Literal')
        return fail(
          `valeur d’attribut non prise en charge pour \`${name}\``,
          raw,
        );

      if (name === 'use') {
        if (!expression || yields(expression))
          return fail(
            '`use` attend `use={directive}`, sans `yield*`',
            attribute,
          );
        // `value` garde les parenthèses : `(a, b)` reste un seul argument.
        pipes.push(
          at('.pipe(', nameNode),
          ...value(expression, attribute),
          gen(')'),
        );
        continue;
      }
      const event = !component && /^on[A-Z]/.test(name);
      const propertyName = event ? name.slice(2).toLowerCase() : name;
      if (seen.has(propertyName))
        return fail(`attribut \`${propertyName}\` écrit deux fois`, nameNode);
      seen.add(propertyName);
      if (name === 'node') {
        const label = raw?.type === 'Literal' ? prop(raw, 'value') : undefined;
        if (!raw || typeof label !== 'string' || !label)
          return fail(
            '`node` attend une chaîne littérale : `node="nom"`',
            attribute,
          );
        if (component || tagText === 'heading')
          return fail(`<${tagText}> n’accepte pas de nom \`node\``, attribute);
        nodeName = [at(JSON.stringify(label), raw)];
        continue;
      }
      if (name === 'key' || name === 'ref' || name === 'children')
        return fail(
          `l’attribut \`${name}\` n’est pas pris en charge`,
          nameNode,
        );
      if (name === 'kind' && !component)
        return fail(
          'l’attribut `kind` serait lu par l’hyperscript comme un nœud enfant',
          nameNode,
        );

      const written = /^[A-Za-z_$][\w$]*$/.test(propertyName)
        ? propertyName
        : JSON.stringify(propertyName);
      let assigned: Part[];
      if (!raw) assigned = [at('true', nameNode)];
      else if (expression) {
        if (event && yields(expression))
          return fail(
            `\`${name}\` attend une fonction : \`${name}={function* () { … }}\``,
            expression,
          );
        assigned = value(expression, raw);
      } else {
        const literal = prop(raw, 'value');
        const writtenLiteral = source.slice(raw.start, raw.end);
        assigned = /[\\&\r\n]/.test(writtenLiteral)
          ? [at(JSON.stringify(literal), raw)]
          : [copy(raw.start, raw.end)];
      }
      properties.push([at(written, nameNode), gen(': '), ...assigned]);
    }

    const items = childrenOf(node);
    const head = typeArguments?.end ?? tag.end;
    const open = at('(', { start: head, end: head + 1 });
    const close = at(')', { start: node.end - 1, end: node.end });
    const callee = code(tag);
    const props =
      properties.length > 0
        ? [at('{ ', tag), ...join(properties, ', '), gen(' }')]
        : undefined;

    if (component) {
      if (items.length > 0)
        return fail(
          `les enfants d’un composant ne sont pas pris en charge : les passer par une propriété de <${tagText}>`,
          node,
        );
      // Sur un composant, les directives s'appliquent avant l'appel.
      const generics = typeArguments ? code(typeArguments) : [];
      return [...callee, ...pipes, ...generics, open, ...(props ?? []), close];
    }

    const [only] = items;
    const children: Part[] | undefined =
      items.length === 0 ? undefined : arrayOf(items, node);
    const args: Part[][] = [];
    if (nodeName) {
      args.push(nodeName);
      if (props) args.push(props);
      else args.push([gen(children ? 'null' : '{}')]);
      if (children) args.push(children);
    } else {
      if (props) args.push(props);
      if (children) {
        if (!props && items.length === 1 && only.bare) {
          if (only.bare.type === 'ObjectExpression')
            return fail('un objet n’est pas un enfant', only.bare);
          if (!SELF_EVIDENT_CHILDREN.has(only.bare.type)) {
            // Sans propriétés, l'hyperscript prendrait un objet pour des
            // propriétés : le type l'interdit, sans rien ajouter à l'exécution.
            if (declaresType(program, 'CraftNodeChildren'))
              captured('CraftNodeChildren', only.bare);
            neededTypes.add('CraftNodeChildren');
            args.push([
              gen('('),
              ...children,
              gen(') satisfies CraftNodeChildren'),
            ]);
          } else args.push(children);
        } else args.push(children);
      }
    }
    return [...callee, open, ...join(args, ', '), close, ...pipes];
  }

  refuseUnsupported(program, fail);
  for (const statement of list(program, 'body')) {
    if (statement.type !== 'ImportDeclaration') continue;
    for (const specifier of list(statement, 'specifiers')) {
      const local = child(specifier, 'local');
      const name = local ? prop(local, 'name') : undefined;
      if (typeof name !== 'string') continue;
      imported.add(name);
      if (isComponentImport(statement, specifier)) needed.add(name);
    }
  }
  const alreadyImported = new Set(needed);

  const whole: Node = { type: 'Program', start: 0, end: source.length };
  const parts: Part[] = [];
  let cursor = 0;
  scoped(program, () => {
    for (const statement of list(program, 'body')) {
      parts.push(copy(cursor, statement.start), ...code(statement));
      cursor = statement.end;
    }
  });
  parts.push(copy(cursor, whole.end));

  const header: Part[] = [];
  const added = [...needed].filter((name) => !alreadyImported.has(name)).sort();
  if (added.length > 0)
    header.push(
      gen(`import { ${added.join(', ')} } from '@craft-ts/component';\n`),
    );
  if (neededTypes.size > 0 && !imported.has('CraftNodeChildren'))
    header.push(
      gen("import type { CraftNodeChildren } from '@craft-ts/component';\n"),
    );

  const all = [...header, ...parts];
  const printed = print(all);
  return {
    code: printed.code,
    positions: printed.positions,
    map: sourceMap(all, source, filename),
  };
}

function refuseUnsupported(
  node: Node,
  fail: (reason: string, at: Node) => never,
): void {
  const reason = UNSUPPORTED[node.type];
  if (reason) fail(reason, node);
  if (prop(node, 'lazy') === true)
    fail('la déstructuration paresseuse `&` n’est pas prise en charge', node);
  if (!node.type.startsWith('TS') && !KNOWN_NODES.has(node.type))
    fail(`syntaxe non prise en charge (${node.type})`, node);
  // La feuille d'un <style> n'est pas de l'ESTree : l'élément est déjà refusé.
  childNodes(node).forEach((next) => refuseUnsupported(next, fail));
}

function parse(source: string, filename: string): Node {
  let program: unknown;
  try {
    program = parseModule(source, filename);
  } catch (error) {
    const pos =
      typeof error === 'object' && error !== null
        ? prop(error, 'pos')
        : undefined;
    if (!(error instanceof Error) || typeof pos !== 'number') throw error;
    throw new TsrxCompileError(
      error.message.replace(/ \(\d+:\d+\)$/, ''),
      source,
      filename,
      pos,
      pos + 1,
    );
  }
  if (!isNode(program)) throw new Error(`${filename} : arbre illisible`);
  return program;
}
