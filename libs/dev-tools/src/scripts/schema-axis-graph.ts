/**
 * State axes, and whether data derived from an application schema reaches them.
 *
 * A `data-*` axis says a view has variants. `schemaCases(schema, { bind })` in
 * a spec says which field of a schema drives them. An axis nobody binds is a
 * hole nothing reports: its variants are never fed by data.
 *
 * A written `bind` is not enough, so every part of it is read through the type
 * checker:
 *
 * - the path exists in the schema, and is a closed set of literals;
 * - every point of the axis is one of those literals;
 * - the field and the schema are declared by the application, not by the spec —
 *   a spec that redeclares the contract no longer tests it;
 * - the derived cases reach `contentCases`, in a test that is not skipped;
 * - some template sets the attribute from a value, so data can reach it.
 *
 * Not established: that the value a template writes into the attribute is the
 * bound field. Two fields with the same literals are indistinguishable here.
 *
 * Opt-in: `collectors: [collectSchemaAxisBindings]` on the graph, and
 * `severity: { 'state-axis-schema-bound': 'error' }` on the architecture check.
 */
import { readdirSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import {
  Node,
  SyntaxKind,
  type CallExpression,
  type ObjectLiteralExpression,
  type SourceFile,
  type Symbol as MorphSymbol,
  type Type,
} from 'ts-morph';
import { descendantsOfKind } from './descendants-of-kind.ts';
import type {
  DependencyGraph,
  DependencyGraphCollector,
  DependencyGraphNode,
} from './dependency-graph.ts';

const AXIS_FACTORIES = new Set(['defineStateAxis', 'defineAxis']);
const AXIS_MODULE = /style\/(src\/)?lib\/axes\/define(\.d)?\.ts$/;
const CASES_MODULE = /style-testing\/(src\/)?lib\/schema-cases(\.d)?\.ts$/;
const SPEC_FILE = /\.(spec|test)\.[cm]?tsx?$/;
const IGNORED_DIRECTORIES = new Set(['node_modules', 'dist', '.git', 'tmp']);
const SKIPPED_TEST = /^x(it|test|describe)\b|\.(skip|skipIf|runIf|todo)\b/;
const SCAN_NODE = 'schema-axis-scan';

export interface StateAxisBinding {
  readonly path: string;
  /** `file:line` of the `schemaCases` call. */
  readonly spec: string;
  /** Literals of the field that no axis point styles. Informative. */
  readonly unstyledLiterals: readonly string[];
}

interface Axis {
  readonly node: CallExpression;
  readonly name: string;
  readonly label: string;
  readonly attribute: string | undefined;
  readonly points: readonly string[] | undefined;
  readonly boundBy: StateAxisBinding[];
  readonly rejected: string[];
}

/** The declaration a name stands for, through import aliases. */
const declarationsOf = (node: Node): readonly Node[] => {
  const symbol = node.getSymbol();
  const target = symbol?.getAliasedSymbol() ?? symbol;
  return target?.getDeclarations() ?? [];
};

const nameNodeOf = (expression: Node): Node =>
  Node.isPropertyAccessExpression(expression)
    ? expression.getNameNode()
    : expression;

/** `true` when the call resolves to `name` in a module matching `module`. */
const callsInto = (
  call: CallExpression,
  names: ReadonlySet<string>,
  module: RegExp,
): boolean => {
  const callee = nameNodeOf(call.getExpression());
  const declarations = declarationsOf(callee);
  // Unresolved: counted on the name, so a broken type setup cannot hide one.
  if (declarations.length === 0) return names.has(callee.getText());
  return declarations.some(
    (declaration) =>
      module.test(declaration.getSourceFile().getFilePath()) &&
      names.has(
        (declaration as { getName?: () => string | undefined }).getName?.() ??
          '',
      ),
  );
};

const specFilesUnder = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return IGNORED_DIRECTORIES.has(entry.name) ? [] : specFilesUnder(path);
    }
    return SPEC_FILE.test(entry.name) ? [path] : [];
  });

const collectAxes = (sourceFiles: readonly SourceFile[]): Axis[] =>
  sourceFiles.flatMap((sourceFile) =>
    descendantsOfKind(sourceFile, SyntaxKind.CallExpression)
      .filter((call) => callsInto(call, AXIS_FACTORIES, AXIS_MODULE))
      .map((call): Axis => {
        const [prefix] = call.getArguments();
        const attribute = Node.isStringLiteral(prefix)
          ? `data-${prefix.getLiteralValue()}`
          : undefined;
        const points = call
          .getReturnType()
          .getProperties()
          .map((property) => property.getName());
        const parent = call.getParent();
        const name =
          parent && Node.isVariableDeclaration(parent)
            ? parent.getName()
            : (attribute ?? 'anonymous');
        return {
          node: call,
          name,
          label: name,
          attribute,
          points: points.length > 0 ? points : undefined,
          boundBy: [],
          rejected: [],
        };
      }),
  );

/** Attributes some template writes from a value rather than a constant. */
const dynamicAttributes = (
  sourceFiles: readonly SourceFile[],
): ReadonlySet<string> => {
  const found = new Set<string>();
  for (const sourceFile of sourceFiles) {
    sourceFile.forEachDescendant((node) => {
      if (
        !Node.isPropertyAssignment(node) &&
        !Node.isMethodDeclaration(node) &&
        !Node.isShorthandPropertyAssignment(node)
      ) {
        return;
      }
      const nameNode = node.getNameNode();
      const name = Node.isStringLiteral(nameNode)
        ? nameNode.getLiteralValue()
        : nameNode.getText();
      if (!name.startsWith('data-')) return;
      const value = Node.isPropertyAssignment(node)
        ? node.getInitializer()
        : undefined;
      if (
        value &&
        (Node.isStringLiteral(value) ||
          Node.isNoSubstitutionTemplateLiteral(value))
      ) {
        return;
      }
      found.add(name);
    });
  }
  return found;
};

const isSkipped = (node: Node): boolean =>
  node
    .getAncestors()
    .some(
      (ancestor) =>
        Node.isCallExpression(ancestor) &&
        SKIPPED_TEST.test(ancestor.getExpression().getText()),
    );

const referencesTo = (name: Node): Node[] => {
  const symbol = name.getSymbol();
  return descendantsOfKind(name.getSourceFile(), SyntaxKind.Identifier).filter(
    (identifier) => identifier !== name && identifier.getSymbol() === symbol,
  );
};

/**
 * Whether the cases of a `schemaCases` result end up in `contentCases`.
 *
 * Only the direct routes are followed. A filtered or rebuilt list may drop the
 * very cases the axis needs, so it does not count.
 */
const reachesContentCases = (node: Node, seen = new Set<Node>()): boolean => {
  if (seen.has(node)) return false;
  seen.add(node);
  const parent = node.getParent();
  if (!parent) return false;
  if (
    Node.isParenthesizedExpression(parent) ||
    Node.isAsExpression(parent) ||
    Node.isNonNullExpression(parent) ||
    Node.isSatisfiesExpression(parent)
  ) {
    return reachesContentCases(parent, seen);
  }
  if (Node.isPropertyAccessExpression(parent)) {
    return (
      parent.getExpression() === node &&
      parent.getName() === 'cases' &&
      reachesContentCases(parent, seen)
    );
  }
  if (Node.isCallExpression(parent)) {
    if (!parent.getArguments().includes(node)) return false;
    const callee = nameNodeOf(parent.getExpression()).getText();
    if (callee === 'contentCases') return !isSkipped(parent);
    return callee === 'toContentCases' && reachesContentCases(parent, seen);
  }
  if (Node.isVariableDeclaration(parent) && parent.getInitializer() === node) {
    const name = parent.getNameNode();
    const bound = Node.isIdentifier(name)
      ? [name]
      : Node.isObjectBindingPattern(name)
        ? name
            .getElements()
            .filter(
              (element) =>
                (element.getPropertyNameNode()?.getText() ??
                  element.getName()) === 'cases',
            )
            .map((element) => element.getNameNode())
        : [];
    return bound.some((identifier) =>
      referencesTo(identifier).some((reference) =>
        reachesContentCases(reference, seen),
      ),
    );
  }
  return false;
};

/** The `Type` side of the schema an expression holds. */
const schemaValueType = (expression: Node): Type | undefined => {
  // A contract's `output` is typed as possibly absent.
  const type = expression.getType().getNonNullableType();
  const direct = type.getProperty('Type')?.getTypeAtLocation(expression);
  if (direct) return direct;
  // Widened to a Standard Schema: the output type is what is left.
  return type
    .getProperty('~standard')
    ?.getTypeAtLocation(expression)
    .getProperty('types')
    ?.getTypeAtLocation(expression)
    .getNonNullableType()
    .getProperty('output')
    ?.getTypeAtLocation(expression);
};

const literalOf = (type: Type): string | undefined => {
  if (type.isStringLiteral() || type.isNumberLiteral()) {
    return String(type.getLiteralValue());
  }
  return type.isBooleanLiteral() ? type.getText() : undefined;
};

interface Field {
  readonly literals: ReadonlySet<string>;
  readonly declarations: readonly Node[];
}

/** Walks `lines[].kind` through a type, keeping where the field is declared. */
const fieldAt = (root: Type, path: string, location: Node): Field | string => {
  const segments = path.replaceAll('[]', '.[]').split('.').filter(Boolean);
  if (segments.length === 0) return 'the root value is not a field';
  let types: Type[] = [root];
  let symbols: MorphSymbol[] = [];
  const members = (type: Type): Type[] => {
    const present = type.getNonNullableType();
    return present.isUnion() ? present.getUnionTypes() : [present];
  };
  for (const segment of segments) {
    if (segment === '[]') {
      types = types
        .flatMap(members)
        .flatMap((type) => type.getNumberIndexType() ?? []);
      if (types.length === 0) return `'${path}' is not in the schema`;
      continue;
    }
    symbols = types
      .flatMap(members)
      .flatMap((type) => type.getProperty(segment) ?? []);
    if (symbols.length === 0) return `'${path}' is not in the schema`;
    types = symbols.map((symbol) => symbol.getTypeAtLocation(location));
  }
  const literals = new Set<string>();
  for (const type of types.flatMap(members)) {
    if (type.isUndefined() || type.isNull()) continue;
    const literal = literalOf(type);
    if (literal === undefined) {
      return `'${path}' is not a closed set of literals (${type.getText()})`;
    }
    literals.add(literal);
  }
  return {
    literals,
    declarations: symbols.flatMap((symbol) => symbol.getDeclarations()),
  };
};

const rootIdentifier = (expression: Node): Node =>
  Node.isPropertyAccessExpression(expression) ||
  Node.isCallExpression(expression) ||
  Node.isNonNullExpression(expression) ||
  Node.isParenthesizedExpression(expression) ||
  Node.isAsExpression(expression) ||
  Node.isSatisfiesExpression(expression)
    ? rootIdentifier(expression.getExpression())
    : expression;

/**
 * Where the schema expression comes from. A local `const` that only names
 * another reference is followed; one that builds a value is its own owner.
 */
const ownersOf = (expression: Node, seen = new Set<Node>()): readonly Node[] =>
  declarationsOf(rootIdentifier(expression)).flatMap((declaration) => {
    const initializer = Node.isVariableDeclaration(declaration)
      ? declaration.getInitializer()
      : undefined;
    if (!initializer || seen.has(declaration) || !isReference(initializer)) {
      return [declaration];
    }
    seen.add(declaration);
    return ownersOf(initializer, seen);
  });

/** A name, or a path through one: nothing is called and nothing is built. */
const isReference = (node: Node): boolean => {
  if (Node.isIdentifier(node)) return true;
  return (
    (Node.isPropertyAccessExpression(node) ||
      Node.isNonNullExpression(node) ||
      Node.isParenthesizedExpression(node) ||
      Node.isAsExpression(node) ||
      Node.isSatisfiesExpression(node)) &&
    isReference(node.getExpression())
  );
};

const propertyOf = (
  object: ObjectLiteralExpression,
  name: string,
): ObjectLiteralExpression | undefined => {
  const property = object.getProperty(name);
  const value =
    property && Node.isPropertyAssignment(property)
      ? property.getInitializer()
      : undefined;
  return value && Node.isObjectLiteralExpression(value) ? value : undefined;
};

/** The axis an expression designates: its `const`, followed through imports. */
const axisOf = (
  expression: Node,
  axes: ReadonlyMap<string, Axis>,
): Axis | undefined => {
  for (const declaration of declarationsOf(nameNodeOf(expression))) {
    if (!Node.isVariableDeclaration(declaration)) continue;
    const initializer = declaration.getInitializer();
    const axis =
      initializer && Node.isCallExpression(initializer)
        ? axes.get(callKey(initializer))
        : undefined;
    if (axis) return axis;
  }
  return undefined;
};

const callKey = (call: CallExpression): string =>
  `${call.getSourceFile().getFilePath()}:${call.getStart()}`;

const bindAxes = (
  specFiles: readonly SourceFile[],
  axes: ReadonlyMap<string, Axis>,
  applicationFiles: ReadonlySet<SourceFile>,
  dynamic: ReadonlySet<string>,
  rootDir: string,
): void => {
  const fromApplication = (node: Node): boolean =>
    applicationFiles.has(node.getSourceFile());
  for (const call of specFiles.flatMap((file) =>
    descendantsOfKind(file, SyntaxKind.CallExpression),
  )) {
    if (!callsInto(call, new Set(['schemaCases']), CASES_MODULE)) continue;
    const [schema, options] = call.getArguments();
    if (!schema || !options || !Node.isObjectLiteralExpression(options)) {
      continue;
    }
    const bind = propertyOf(options, 'bind');
    if (!bind) continue;
    const spec = `${relative(rootDir, call.getSourceFile().getFilePath())}:${call.getStartLineNumber()}`;
    for (const property of bind.getProperties()) {
      if (
        !Node.isPropertyAssignment(property) &&
        !Node.isShorthandPropertyAssignment(property)
      ) {
        continue;
      }
      const value = Node.isPropertyAssignment(property)
        ? property.getInitializer()
        : property.getNameNode();
      if (!value) continue;
      // A branch binding names no axis.
      const axis = axisOf(value, axes);
      if (!axis) continue;
      const nameNode = property.getNameNode();
      const path = Node.isStringLiteral(nameNode)
        ? nameNode.getLiteralValue()
        : nameNode.getText();
      const reject = (reason: string) =>
        axis.rejected.push(`${spec}: ${reason}`);

      if (isSkipped(call)) {
        reject('the test is skipped');
        continue;
      }
      const type = schemaValueType(schema);
      if (!type) {
        reject('the schema has no readable type');
        continue;
      }
      const field = fieldAt(type, path, schema);
      if (typeof field === 'string') {
        reject(field);
        continue;
      }
      const owners = ownersOf(schema);
      if (
        !owners.some(fromApplication) ||
        field.declarations.length === 0 ||
        !field.declarations.every(fromApplication)
      ) {
        reject(
          `'${path}' comes from a schema the application does not declare. Import the application's schema instead of redeclaring it`,
        );
        continue;
      }
      if (!axis.points) {
        reject('the points of the axis cannot be read statically');
        continue;
      }
      const unreached = axis.points.filter(
        (point) => !field.literals.has(point),
      );
      if (unreached.length > 0) {
        reject(
          `no literal of '${path}' reaches the point(s) ${unreached.join(', ')}`,
        );
        continue;
      }
      if (!reachesContentCases(call)) {
        reject('the derived cases never reach contentCases');
        continue;
      }
      if (!axis.attribute || !dynamic.has(axis.attribute)) {
        reject(
          `no template sets ${axis.attribute ?? 'the attribute'} from a value, so the data cannot reach the axis`,
        );
        continue;
      }
      axis.boundBy.push({
        path,
        spec,
        unstyledLiterals: [...field.literals].filter(
          (literal) => !axis.points?.includes(literal),
        ),
      });
    }
  }
};

/**
 * Adds one `state-axis` node per axis declared under the project directory,
 * with the bindings its specs establish.
 */
export const collectSchemaAxisBindings: DependencyGraphCollector = {
  name: 'schema-axis-bindings',
  collect({ project, rootDir, sourceFiles, graph }) {
    const projectDirectory = dirname(graph.tsConfigFilePath);
    const applicationFiles = new Set(
      sourceFiles.filter((file) => !SPEC_FILE.test(file.getBaseName())),
    );
    const own = [...applicationFiles].filter((file) => {
      const local = relative(projectDirectory, file.getFilePath());
      return local !== '..' && !local.startsWith(`..${sep}`);
    });
    const axes = collectAxes(own);
    const added: SourceFile[] = [];
    const specFiles = specFilesUnder(projectDirectory).map((path) => {
      const known = project.getSourceFile(path);
      if (known) return known;
      const file = project.addSourceFileAtPath(path);
      added.push(file);
      return file;
    });
    try {
      bindAxes(
        specFiles,
        new Map(axes.map((axis) => [callKey(axis.node), axis])),
        applicationFiles,
        dynamicAttributes([...applicationFiles]),
        rootDir,
      );
      const nodes: DependencyGraphNode[] = axes.map((axis) => {
        const filePath = axis.node.getSourceFile().getFilePath();
        return {
          id: `state-axis:${relative(rootDir, filePath)}#${axis.name}`,
          kind: 'state-axis',
          label: axis.label,
          filePath,
          line: axis.node.getStartLineNumber(),
          details: {
            attribute: axis.attribute,
            points: axis.points,
            boundBy: axis.boundBy,
            rejected: axis.rejected,
          },
        };
      });
      nodes.push({
        id: SCAN_NODE,
        kind: SCAN_NODE,
        label: 'schema axis scan',
        details: { specFiles: specFiles.length },
      });
      return { nodes };
    } finally {
      for (const file of added) project.removeSourceFile(file);
    }
  },
};

/**
 * Every state axis is fed by a field of an application schema.
 *
 * One finding per axis, waivable as `axis:<file>#<const>`: an axis that shows
 * interface state rather than data is a legitimate exception, with a reason.
 */
export function stateAxisSchemaBindingFindings(
  graph: DependencyGraph,
): { target: string; message: string }[] {
  // Without the collector the graph holds no axis at all, which would read as
  // every axis being bound.
  if (!graph.nodes.some((node) => node.kind === SCAN_NODE)) {
    return [
      {
        target: '*',
        message:
          'The graph was built without the schema axis scan, so no axis can be checked. Pass collectors: [collectSchemaAxisBindings] to the graph.',
      },
    ];
  }
  return graph.nodes.flatMap((node) => {
    if (node.kind !== 'state-axis') return [];
    const details = node.details ?? {};
    const boundBy = details['boundBy'] as readonly StateAxisBinding[];
    if (boundBy.length > 0) return [];
    const rejected = details['rejected'] as readonly string[];
    const target = node.id.replace(/^state-axis:/, 'axis:');
    const at = `${relative(graph.rootDir, node.filePath ?? graph.rootDir)}:${node.line}`;
    const why = rejected.length
      ? `Refused binding(s): ${rejected.join('; ')}.`
      : 'No schemaCases(schema, { bind }) in a spec of this project names it.';
    return [
      {
        target,
        message: `${at}: the axis '${node.label}' (${String(details['attribute'] ?? 'data-*')}) has no accepted schemaCases binding, so no derived data case covers its variants. ${why} This rule does not check that the template writes the bound field.`,
      },
    ];
  });
}
