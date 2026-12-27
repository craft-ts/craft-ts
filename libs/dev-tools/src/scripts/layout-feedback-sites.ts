/**
 * The places of an app that show a loading feedback, read from its sources.
 *
 * A feedback that appears and disappears must not move the page: each site is
 * owed a browser test that measures it (`layout-proof.ts`). A site is
 *
 * - an `asyncStateNode(source, { loading, reloading, busy })` (or its
 *   `.observe` form) — one site per phase it answers with something, so a
 *   `noFeedback(reason)` handler produces nothing: it shows nothing to move;
 *
 * What is **not** a site, and why:
 *
 * - an element wearing `asyncPhase` / `observePhase`, or a `when(asyncPhase.*)`
 *   rule: the style axis only accepts paint (opacity, colour, transform…), so
 *   it cannot move anything. The compiler proves it, and the plugin refuses a
 *   layout property at registration.
 * - an `asyncStateNode` inside a container whose class declares
 *   `asyncSlot.overlay` or `asyncSlot.reserved(…)`: the renderer owns the
 *   element the feedback lives in and the container's CSS takes it out of the
 *   flow / clamps it to the reserved room, and `craftComponent` refuses a
 *   template without a slot. Stable by construction — a browser proof would
 *   only measure the library again.
 * - one in `asyncSlot.shift(reason)`: the shift is intended and the reason is
 *   the debt; there is nothing to prove.
 *
 * `asyncSlot.stack` stays a site: the slot is only half of it, the **content**
 * must join the same cell (`asyncSlot.cell`), which no type can check. A slot
 * the scanner cannot read (a class built elsewhere) is a site too: the proof
 * is the safe default.
 *
 * Ids are `layout-stable:<component>.<sources>#<phase>`: the component that
 * declares the feedback (its `craftComponent` name), the declared names of
 * the sources joined by `+` in alphabetical order, and the phase. Built on
 * names, like every other obligation of the catalog.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { isComponentDeclarationCallee } from './component-declarations.ts';

export type LayoutFeedbackSite = {
  readonly id: string;
  readonly file: string;
};

const PHASES = ['loading', 'reloading'] as const;

/** `asyncSlot.<strategy>` a style key declares, keyed by `<styles>.<key>`. */
export type SlotStrategies = ReadonlyMap<string, string>;
/** The strategies after which no browser proof is owed. */
const STABLE_BY_CONSTRUCTION = new Set(['overlay', 'reserved', 'shift']);
const SLOT_STRATEGIES = new Set(['overlay', 'stack', 'reserved', 'shift']);

/** `asyncSlot.reserved(…)` / `asyncSlot.overlay` anywhere under a node. */
function slotStrategyIn(node: ts.Node): string | undefined {
  let found: string | undefined;
  const visit = (child: ts.Node) => {
    if (
      !found &&
      ts.isPropertyAccessExpression(child) &&
      ts.isIdentifier(child.expression) &&
      child.expression.text === 'asyncSlot' &&
      SLOT_STRATEGIES.has(child.name.text)
    )
      found = child.name.text;
    if (!found) ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

/**
 * The slot strategy of every `craftStyles(name, { key: [... asyncSlot.x ...] })`
 * of a source text, as `<variable>.<key>`.
 */
export function slotStrategiesOfSource(
  text: string,
  fileName = 'styles.ts',
): Map<string, string> {
  const source = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    true,
  );
  const found = new Map<string, string>();
  const visit = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ts.isCallExpression(node.initializer) &&
      ts.isIdentifier(node.initializer.expression) &&
      node.initializer.expression.text === 'craftStyles'
    ) {
      const rules = node.initializer.arguments[1];
      if (rules && ts.isObjectLiteralExpression(rules))
        for (const rule of rules.properties) {
          const key = propertyName(rule);
          const strategy = ts.isPropertyAssignment(rule)
            ? slotStrategyIn(rule.initializer)
            : undefined;
          if (key && strategy) found.set(`${node.name.text}.${key}`, strategy);
        }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** `import { orderUi as ui }` → `ui` is `orderUi`; any other name is itself. */
function importedName(local: string, source: ts.SourceFile): string {
  let found = local;
  for (const statement of source.statements) {
    if (
      ts.isImportDeclaration(statement) &&
      statement.importClause?.namedBindings &&
      ts.isNamedImports(statement.importClause.namedBindings)
    )
      for (const element of statement.importClause.namedBindings.elements)
        if (element.name.text === local && element.propertyName)
          found = element.propertyName.text;
  }
  return found;
}

/** The strategy of the nearest container, within the component, that declares one. */
function slotStrategyAbove(
  node: ts.Node,
  source: ts.SourceFile,
  strategies: SlotStrategies,
): string | undefined {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (
      ts.isCallExpression(parent) &&
      ts.isIdentifier(parent.expression) &&
      isComponentDeclarationCallee(parent.expression.text)
    )
      return undefined;
    if (!ts.isCallExpression(parent)) continue;
    for (const argument of parent.arguments) {
      if (!ts.isObjectLiteralExpression(argument)) continue;
      const classProp = argument.properties.find(
        (prop) =>
          propertyName(prop) === 'class' && ts.isPropertyAssignment(prop),
      );
      if (!classProp || !ts.isPropertyAssignment(classProp)) continue;
      const refs: ts.PropertyAccessExpression[] = [];
      const collect = (child: ts.Node) => {
        if (
          ts.isPropertyAccessExpression(child) &&
          ts.isIdentifier(child.expression)
        )
          refs.push(child);
        else ts.forEachChild(child, collect);
      };
      collect(classProp.initializer);
      for (const ref of refs) {
        const owner = importedName(
          (ref.expression as ts.Identifier).text,
          source,
        );
        const strategy = strategies.get(`${owner}.${ref.name.text}`);
        if (strategy) return strategy;
      }
    }
  }
  return undefined;
}

/** Last segment of a dotted name: `loadingLabView.dailySales` → `dailySales`. */
export const layoutSourceName = (name: string): string =>
  name.slice(name.lastIndexOf('.') + 1);

/** The id of a site, from names alone: shared with the runtime proof. */
export function layoutStableId(
  component: string,
  sources: readonly string[],
  phase: string,
): string {
  const names = [...new Set(sources.map(layoutSourceName))].sort();
  return `layout-stable:${component}.${names.join('+')}#${phase}`;
}

/** Methods that hand back the entry of a mutation or process: still the same resource. */
const ENTRY_ACCESSORS = new Set(['select', 'selectOrCreate']);

/**
 * The declared name of what an expression reads: `View.deliveryQuote` and
 * `yield* View.dispatchOrder.selectOrCreate(id)` are `deliveryQuote` and
 * `dispatchOrder`, the names the runtime reports. A local alias
 * (`const quote = View.deliveryQuote`) is followed within its file.
 */
function resourceName(
  expression: ts.Expression,
  source: ts.SourceFile,
  depth = 0,
): string {
  if (
    ts.isParenthesizedExpression(expression) ||
    ts.isAwaitExpression(expression)
  )
    return resourceName(expression.expression, source, depth);
  if (ts.isYieldExpression(expression) && expression.expression)
    return resourceName(expression.expression, source, depth);
  if (
    ts.isCallExpression(expression) &&
    ts.isPropertyAccessExpression(expression.expression) &&
    ENTRY_ACCESSORS.has(expression.expression.name.text)
  )
    return resourceName(expression.expression.expression, source, depth);
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  if (ts.isIdentifier(expression)) {
    // `const { activityFeed } = View` names the resource after its property.
    const bound = bindingPropertyOf(expression.text, source);
    if (bound) return bound;
    const alias =
      depth < 3 ? initializerOf(expression.text, source) : undefined;
    return alias ? resourceName(alias, source, depth + 1) : expression.text;
  }
  return 'source';
}

/** `const { <property>: <name> } = …`: the property a destructured name reads. */
function bindingPropertyOf(
  name: string,
  source: ts.SourceFile,
): string | undefined {
  let found: string | undefined;
  const visit = (node: ts.Node) => {
    if (
      !found &&
      ts.isBindingElement(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === name &&
      ts.isObjectBindingPattern(node.parent)
    )
      found =
        node.propertyName && ts.isIdentifier(node.propertyName)
          ? node.propertyName.text
          : name;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The initializer of the file's `const <name> = …`, when there is one. */
function initializerOf(
  name: string,
  source: ts.SourceFile,
): ts.Expression | undefined {
  let found: ts.Expression | undefined;
  const visit = (node: ts.Node) => {
    if (
      !found &&
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === name
    )
      found = node.initializer;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function sourceNames(
  expression: ts.Expression,
  source: ts.SourceFile,
): string[] {
  if (ts.isParenthesizedExpression(expression))
    return sourceNames(expression.expression, source);
  if (ts.isArrayLiteralExpression(expression))
    return expression.elements.flatMap((element) =>
      sourceNames(element, source),
    );
  return [resourceName(expression, source)];
}

const isNoFeedback = (value: ts.Expression): boolean =>
  ts.isCallExpression(value) &&
  ts.isIdentifier(value.expression) &&
  value.expression.text === 'noFeedback';

function propertyName(prop: ts.ObjectLiteralElementLike): string | undefined {
  if (!prop.name) return undefined;
  if (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name))
    return prop.name.text;
  return undefined;
}

/** The phases an options object answers with something other than `noFeedback`. */
function shownPhases(options: ts.Expression | undefined): string[] {
  if (!options || !ts.isObjectLiteralExpression(options)) return [];
  const answers = new Map<string, boolean>();
  for (const prop of options.properties) {
    const name = propertyName(prop);
    if (!name) continue;
    const shows = ts.isPropertyAssignment(prop)
      ? !isNoFeedback(prop.initializer)
      : true;
    answers.set(name, shows);
  }
  const busy = answers.get('busy');
  return PHASES.filter((phase) => answers.get(phase) ?? busy ?? false);
}

function enclosingComponent(node: ts.Node, fallback: string): string {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (
      ts.isCallExpression(parent) &&
      ts.isIdentifier(parent.expression) &&
      isComponentDeclarationCallee(parent.expression.text)
    ) {
      const [name] = parent.arguments;
      if (name && ts.isStringLiteralLike(name)) return name.text;
    }
  }
  return fallback;
}

function calleeIsAsyncStateNode(callee: ts.Expression): boolean {
  if (ts.isIdentifier(callee)) return callee.text === 'asyncStateNode';
  return (
    ts.isPropertyAccessExpression(callee) &&
    ts.isIdentifier(callee.expression) &&
    callee.expression.text === 'asyncStateNode' &&
    callee.name.text === 'observe'
  );
}

/** The feedback sites of one source text. Exported for the unit tests. */
export function layoutFeedbackSitesOfSource(
  text: string,
  file: string,
  fileName = file,
  strategies: SlotStrategies = new Map(),
): LayoutFeedbackSite[] {
  const source = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    true,
  );
  const fallback = file.replace(/^.*\//, '').replace(/\.[^.]+$/, '');
  const sites: LayoutFeedbackSite[] = [];
  const add = (
    node: ts.Node,
    names: readonly string[],
    phases: readonly string[],
  ) => {
    const component = enclosingComponent(node, fallback);
    for (const phase of phases)
      sites.push({ id: layoutStableId(component, names, phase), file });
  };
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      calleeIsAsyncStateNode(node.expression) &&
      node.arguments[0]
    ) {
      const strategy = slotStrategyAbove(node, source, strategies);
      if (!strategy || !STABLE_BY_CONSTRUCTION.has(strategy))
        add(
          node,
          sourceNames(node.arguments[0], source),
          shownPhases(node.arguments[1]),
        );
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return sites;
}

const isSource = (name: string) =>
  name.endsWith('.ts') &&
  !name.endsWith('.d.ts') &&
  !/\.(spec|test|stories)\.ts$/.test(name);

/** Every feedback site of the `.ts` files under the roots, sorted by id. */
export function layoutFeedbackSites(
  rootDir: string,
  sourceRoots: readonly string[],
): LayoutFeedbackSite[] {
  const files: { path: string; text: string }[] = [];
  const visit = (directory: string) => {
    if (!existsSync(directory)) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') visit(path);
      } else if (isSource(entry.name)) {
        files.push({ path, text: readFileSync(path, 'utf8') });
      }
    }
  };
  for (const root of sourceRoots) visit(resolve(rootDir, root));
  // The styles are read first: a container's class says what its feedback costs.
  const strategies = new Map<string, string>();
  for (const { path, text } of files)
    if (text.includes('asyncSlot'))
      for (const [key, value] of slotStrategiesOfSource(text, path))
        strategies.set(key, value);
  const sites: LayoutFeedbackSite[] = [];
  for (const { path, text } of files) {
    if (!/asyncStateNode/.test(text)) continue;
    const relative = path.slice(resolve(rootDir).length + 1);
    sites.push(
      ...layoutFeedbackSitesOfSource(text, relative, path, strategies),
    );
  }
  return sites;
}
