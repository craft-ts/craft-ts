import ts from 'typescript';
import MagicString from 'magic-string';

export type TagPlanChild = string | number | TagPlan;
/** `p`: `[key, constant]` or `[key, slot, 1]`; `c`: text, slot index or element. */
export interface TagPlan {
  t: string;
  n?: string;
  p?: ([string, unknown] | [string, number, 1])[];
  c?: TagPlanChild[];
}
export interface TagReport {
  line: number;
  tag: string;
  reason?: string;
}

/** Special mounting semantics the compiled node does not reproduce. */
const REFUSED_TAGS = new Set(['dialog', 'select']);
const REFUSED_PROPS = new Set([
  'directives',
  'attrs',
  'asyncPhase',
  'observePhase',
  'asyncTiming',
  'labelledBy',
  'onClose',
  'innerHTML',
  'srcdoc',
  '__proto__',
]);
const DEFAULT_MODULES = /^@craft-ts\/component$/;
class Refused extends Error {}
const refuse = (m: string): never => {
  throw new Refused(m);
};
const unwrap = (n: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(n) ||
  ts.isAsExpression(n) ||
  ts.isNonNullExpression(n) ||
  ts.isSatisfiesExpression(n)
    ? unwrap(n.expression)
    : n;

type Constant = { value: string | number | boolean | null };
function constant(e: ts.Expression): Constant | undefined {
  const n = unwrap(e);
  if (ts.isStringLiteralLike(n)) return { value: n.text };
  if (ts.isNumericLiteral(n)) return { value: Number(n.text) };
  if (n.kind === ts.SyntaxKind.TrueKeyword) return { value: true };
  if (n.kind === ts.SyntaxKind.FalseKeyword) return { value: false };
  if (n.kind === ts.SyntaxKind.NullKeyword) return { value: null };
  return undefined;
}

export function compileTags(
  source: string,
  filename: string,
  options: {
    modules?: RegExp;
    tags?: ReadonlySet<string>;
    props?: (key: string) => boolean;
  } = {},
) {
  const ast = ts.createSourceFile(
    filename,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const imports = new Map<string, { exported: string; node: ts.Identifier }>();
  for (const s of ast.statements) {
    if (!ts.isImportDeclaration(s)) continue;
    if (
      !ts.isStringLiteral(s.moduleSpecifier) ||
      !(options.modules ?? DEFAULT_MODULES).test(s.moduleSpecifier.text) ||
      s.importClause?.isTypeOnly
    )
      continue;
    const named = s.importClause?.namedBindings;
    if (named && ts.isNamedImports(named))
      for (const i of named.elements)
        if (!i.isTypeOnly)
          imports.set(i.name.text, {
            exported: (i.propertyName ?? i.name).text,
            node: i.name,
          });
  }
  const host = {
    getSourceFile: (n: string) => (n === filename ? ast : undefined),
    getDefaultLibFileName: () => '',
    writeFile: () => undefined,
    getCurrentDirectory: () => '/',
    getDirectories: () => [],
    fileExists: (n: string) => n === filename,
    readFile: () => undefined,
    getCanonicalFileName: (n: string) => n,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
  } as unknown as ts.CompilerHost;
  const checker = ts
    .createProgram([filename], { noLib: true, noResolve: true }, host)
    .getTypeChecker();
  const out = new MagicString(source);
  const reports: TagReport[] = [];
  const plans: string[] = [];
  let compiled = 0;
  const free = (base: string) => {
    let n = base;
    while (source.includes(n)) n += '_';
    return n;
  };
  const fnName = free('__craftTag'),
    planName = free('__craftPlan');

  /** The native tag a call builds, when its callee is the imported helper. */
  function tagOf(n: ts.Node): string | undefined {
    if (!ts.isCallExpression(n) || !ts.isIdentifier(n.expression))
      return undefined;
    const i = imports.get(n.expression.text);
    if (!i || !TAG_HELPERS.has(i.exported)) return undefined;
    const symbol = checker.getSymbolAtLocation(n.expression);
    return symbol && symbol === checker.getSymbolAtLocation(i.node)
      ? i.exported
      : undefined;
  }

  /** Static shape of one tag call. Nothing is written until all of it is accepted. */
  function shape(
    call: ts.CallExpression,
    tag: string,
    slots: ts.Node[],
  ): TagPlan {
    if (REFUSED_TAGS.has(tag)) refuse(`tag ${tag}`);
    if (options.tags && !options.tags.has(tag)) refuse(`tag ${tag}`);
    if (call.typeArguments || call.questionDotToken) refuse('call form');
    const args = [...call.arguments];
    if (args.some(ts.isSpreadElement)) refuse('spread argument');
    const plan: TagPlan = { t: tag };
    if (args.length >= 2 && ts.isStringLiteralLike(args[0]))
      plan.n = (args.shift() as ts.StringLiteral).text;
    let props: ts.ObjectLiteralExpression | undefined;
    const first = args[0] && unwrap(args[0]);
    if (first && ts.isObjectLiteralExpression(first)) {
      props = first;
      args.shift();
    } else if (first && (args.length === 2 || plan.n !== undefined))
      refuse('properties are not an object literal');
    else if (
      first &&
      !(
        ts.isArrayLiteralExpression(first) ||
        ts.isFunctionLike(first) ||
        constant(first) ||
        tagOf(first)
      )
    )
      refuse('single argument may be properties or children');
    if (args.length > 1) refuse('argument count');
    const keys = new Set<string>();
    const p: NonNullable<TagPlan['p']> = [];
    for (const prop of props?.properties ?? []) {
      const name = prop.name;
      if (!name || !(ts.isIdentifier(name) || ts.isStringLiteral(name)))
        refuse('spread or computed property');
      const key = (name as ts.Identifier).text;
      if (keys.has(key)) refuse('duplicate property');
      keys.add(key);
      if (
        REFUSED_PROPS.has(key) ||
        key.startsWith('data-craft-') ||
        /^\d/.test(key)
      )
        refuse(`property ${key}`);
      if (options.props && !options.props(key)) refuse(`property ${key}`);
      if (ts.isPropertyAssignment(prop)) {
        const c = constant(prop.initializer);
        if (c) p.push([key, c.value]);
        else p.push([key, slots.push(prop.initializer) - 1, 1]);
      } else if (ts.isShorthandPropertyAssignment(prop))
        p.push([key, slots.push(prop) - 1, 1]);
      else if (ts.isMethodDeclaration(prop)) {
        if (usesReceiver(prop)) refuse('method using this');
        p.push([key, slots.push(prop) - 1, 1]);
      } else refuse('accessor property');
    }
    if (p.length) plan.p = p;
    const c: TagPlanChild[] = [];
    const child = (e: ts.Expression): void => {
      const n = unwrap(e);
      if (ts.isArrayLiteralExpression(n)) {
        for (const item of n.elements) {
          if (ts.isOmittedExpression(item)) refuse('hole in children');
          if (ts.isSpreadElement(item)) refuse('spread child');
          child(item);
        }
        return;
      }
      const k = constant(n);
      if (k) {
        if (k.value !== null && k.value !== false) c.push(String(k.value));
        return;
      }
      const nested = tagOf(n);
      if (nested) {
        const mark = slots.length;
        try {
          c.push(shape(n as ts.CallExpression, nested, slots));
          return;
        } catch (error) {
          if (!(error instanceof Refused)) throw error;
          slots.length = mark;
        }
      }
      c.push(slots.push(e) - 1);
    };
    if (args[0]) child(args[0]);
    if (c.length) plan.c = c;
    return plan;
  }
  function usesReceiver(n: ts.Node): boolean {
    let found = false;
    const visit = (x: ts.Node): void => {
      if (
        x.kind === ts.SyntaxKind.ThisKeyword ||
        x.kind === ts.SyntaxKind.SuperKeyword
      )
        found = true;
      if (!found) ts.forEachChild(x, visit);
    };
    visit(n);
    return found;
  }
  /** Keeps the slot expressions where they are; removes what the plan now says. */
  function write(
    call: ts.CallExpression,
    plan: TagPlan,
    slots: ts.Node[],
  ): void {
    const id = `${planName}${plans.length}`;
    plans.push(`const ${id} = ${JSON.stringify(plan)};`);
    out.appendLeft(call.getStart(ast), `${fnName}(${id}, [`);
    let cursor = call.getStart(ast);
    slots.forEach((slot, index) => {
      const separator = index ? ', ' : '';
      let start = slot.getStart(ast),
        prefix = '';
      if (ts.isMethodDeclaration(slot)) {
        const isAsync = slot.modifiers?.some(
          (m) => m.kind === ts.SyntaxKind.AsyncKeyword,
        );
        prefix = `${isAsync ? 'async ' : ''}function${slot.asteriskToken ? '*' : ''} `;
        start = source.indexOf('(', slot.name.end);
      }
      if (start > cursor) out.remove(cursor, start);
      out.appendLeft(start, separator + prefix);
      cursor = slot.end;
    });
    if (call.end > cursor) out.remove(cursor, call.end);
    out.appendRight(call.end, '])');
  }
  function walk(n: ts.Node): void {
    const tag = tagOf(n);
    if (tag) {
      const slots: ts.Node[] = [];
      const line = ast.getLineAndCharacterOfPosition(n.getStart(ast)).line + 1;
      try {
        const plan = shape(n as ts.CallExpression, tag, slots);
        write(n as ts.CallExpression, plan, slots);
        const count = (x: TagPlan): number =>
          1 +
          (x.c ?? []).reduce<number>(
            (s, y) => s + (typeof y === 'object' ? count(y) : 0),
            0,
          );
        compiled += count(plan);
        reports.push({ line, tag });
        slots.forEach((s) => (tagOf(s) ? walk(s) : ts.forEachChild(s, walk)));
        return;
      } catch (error) {
        if (!(error instanceof Refused)) throw error;
        reports.push({ line, tag, reason: error.message });
      }
    }
    ts.forEachChild(n, walk);
  }
  walk(ast);
  if (plans.length)
    // Before every statement: a plan is read by the first template that mounts.
    out.prependLeft(
      ast.statements[0].getStart(ast),
      `import { ɵcompiledTag as ${fnName} } from '@craft-ts/component/compiler-runtime';\n${plans.join('\n')}\n`,
    );
  return {
    code: out.toString(),
    map: out.generateMap({
      source: filename,
      hires: true,
      includeContent: true,
    }),
    reports,
    compiled,
    changed: plans.length > 0,
  };
}
export const TAG_HELPERS: ReadonlySet<string> = new Set(
  'a article aside button div footer form h1 h2 h3 h4 h5 h6 header i img input label li main nav ol option p pre section select small span strong textarea ul dialog fieldset legend table thead tbody tr th td caption details summary figure figcaption iframe area svg path circle ellipse g line polygon polyline rect defs use foreignObject'.split(
    ' ',
  ),
);
