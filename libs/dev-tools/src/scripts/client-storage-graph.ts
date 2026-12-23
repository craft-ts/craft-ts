import { relative } from 'node:path';
import {
  Node,
  SyntaxKind,
  type CallExpression,
  type SourceFile,
} from './graph-ast.js';
import { clientStorageAccess } from './client-storage-access.js';
import { descendantsOfKind } from './descendants-of-kind.js';
import type {
  DependencyGraphContribution,
  DependencyGraphNode,
  DependencyGraphEdge,
} from './dependency-graph.js';

type Operation = NonNullable<ReturnType<typeof clientStorageAccess>>;
type FunctionNode = NonNullable<ReturnType<typeof asFunction>>;
type Located = { readonly node: Node; readonly frame: Frame };
type Frame = {
  readonly fn: FunctionNode;
  readonly parent?: Frame;
  readonly args: ReadonlyMap<Node, Located>;
};
type Read = {
  readonly identity: string;
  readonly call: CallExpression;
  readonly frame: Frame;
};

declare module './dependency-graph.js' {
  interface DependencyGraphNodeRegistry {
    'client-storage-entry': {
      backend: string;
      scope: readonly string[];
      key: string;
    };
    'client-storage-writer': Record<string, unknown>;
  }
}

const identityOf = ({ backend, scope, key }: Operation) =>
  JSON.stringify([backend, ...scope, key]);

function asFunction(node: Node | undefined) {
  return Node.isFunctionDeclaration(node) ||
    Node.isFunctionExpression(node) ||
    Node.isArrowFunction(node) ||
    Node.isMethodDeclaration(node)
    ? node
    : undefined;
}

function ownerOf(node: Node): FunctionNode | undefined {
  for (let parent = node.getParent(); parent; parent = parent.getParent()) {
    if (Node.isFunctionLikeDeclaration(parent)) return asFunction(parent);
  }
  return undefined;
}

function declarationOf(node: Node): Node | undefined {
  if (!Node.isIdentifier(node) && !Node.isPropertyAccessExpression(node))
    return undefined;
  const symbol = node.getSymbol();
  const declarations = (
    symbol?.getAliasedSymbol() ?? symbol
  )?.getDeclarations();
  return (
    declarations?.find((declaration) => asFunction(declaration)?.getBody()) ??
    declarations?.[0]
  );
}

function initializerOf(node: Node | undefined): Node | undefined {
  if (
    !Node.isVariableDeclaration(node) ||
    node.getVariableStatement()?.getDeclarationKind() !== 'const'
  )
    return undefined;
  return node.getInitializer();
}

function resolve(
  value: Located,
  stopAt?: (node: Node) => boolean,
  seen = new Set<Node>(),
): Located {
  const { node, frame } = value;
  if (seen.has(node) || seen.size >= 24 || stopAt?.(node)) return value;
  seen.add(node);
  const next =
    Node.isParenthesizedExpression(node) ||
    Node.isAwaitExpression(node) ||
    Node.isYieldExpression(node) ||
    Node.isAsExpression(node) ||
    Node.isNonNullExpression(node)
      ? node.getExpression()
      : undefined;
  if (next) return resolve({ node: next, frame }, stopAt, seen);
  if (!Node.isIdentifier(node)) return value;
  const declaration = declarationOf(node);
  if (!declaration) return value;
  for (
    let current: Frame | undefined = frame;
    current;
    current = current.parent
  ) {
    const argument = current.args.get(declaration);
    if (argument) return resolve(argument, stopAt, seen);
  }
  const initializer = initializerOf(declaration);
  if (!initializer) return value;
  // Initializers in a caller (or at module scope) keep that lexical scope.
  const owner = ownerOf(declaration);
  let lexical = frame;
  while (lexical.parent && lexical.fn !== owner) lexical = lexical.parent;
  return resolve({ node: initializer, frame: lexical }, stopAt, seen);
}

function staticString(value: Located): string | undefined {
  const resolved = resolve(value);
  const node = resolved.node;
  if (Node.isStringLiteral(node) || Node.isNoSubstitutionTemplateLiteral(node))
    return node.getLiteralValue();
  return undefined;
}

function labelOf(fn: FunctionNode): string {
  if (Node.isFunctionDeclaration(fn) || Node.isMethodDeclaration(fn))
    return fn.getName() ?? 'anonymous operation';
  const parent = fn.getParent();
  if (Node.isVariableDeclaration(parent) || Node.isPropertyAssignment(parent))
    return parent.getName();
  return 'anonymous operation';
}

function commonOwner(left: Frame, right: Frame): FunctionNode | undefined {
  const ancestry = new Set<Frame>();
  for (let current: Frame | undefined = left; current; current = current.parent)
    ancestry.add(current);
  for (
    let current: Frame | undefined = right;
    current;
    current = current.parent
  ) {
    if (ancestry.has(current)) return current.fn;
  }
  return undefined;
}

/**
 * A storage-specific flow collector attached to the existing TypeScript graph.
 * It follows direct project calls and immutable bindings, not arbitrary
 * scheduler callbacks or runtime receivers. Each edge represents a write whose
 * payload depends on a read of that same entry, not simply a setItem site.
 */
export function collectClientStorageGraph(
  rootDir: string,
  sourceFiles: readonly SourceFile[],
): DependencyGraphContribution {
  const calls = new Map<FunctionNode, CallExpression[]>();
  const returns = new Map<FunctionNode, Node[]>();
  const localFiles = new Set(sourceFiles);
  const targets = new Map<CallExpression, FunctionNode>();
  const parents = new Map<FunctionNode, Set<FunctionNode>>();
  const seeds = new Set<FunctionNode>();
  // Only names relevant to known storage boundaries can seed the search.
  const relevantMembers = new Set([
    'getItem',
    'setItem',
    'get',
    'set',
    'match',
    'put',
  ]);
  for (const file of sourceFiles) {
    if (file.isInNodeModules()) continue;
    for (const call of descendantsOfKind(file, SyntaxKind.CallExpression)) {
      const owner = ownerOf(call);
      if (!owner) continue;
      add(calls, owner, call);
      const expression = call.getExpression();
      if (
        Node.isPropertyAccessExpression(expression) &&
        relevantMembers.has(expression.getName())
      )
        seeds.add(owner);
      const declaration = declarationOf(expression);
      const target =
        asFunction(declaration) ?? asFunction(initializerOf(declaration));
      if (target?.getBody() && localFiles.has(target.getSourceFile())) {
        targets.set(call, target);
        const callers = parents.get(target) ?? new Set<FunctionNode>();
        callers.add(owner);
        parents.set(target, callers);
      }
    }
    for (const statement of descendantsOfKind(
      file,
      SyntaxKind.ReturnStatement,
    )) {
      const owner = ownerOf(statement);
      const expression = statement.getExpression();
      if (owner && expression) add(returns, owner, expression);
    }
  }
  for (const fn of seeds)
    for (const caller of parents.get(fn) ?? []) seeds.add(caller);

  const ownerIds = new Map<FunctionNode, string>();
  const ordinals = new Map<string, number>();
  for (const owner of [...seeds].sort(
    (a, b) =>
      a
        .getSourceFile()
        .getFilePath()
        .localeCompare(b.getSourceFile().getFilePath()) ||
      a.getStart() - b.getStart(),
  )) {
    const baseId = JSON.stringify([pathOf(owner), labelOf(owner)]);
    const ordinal = (ordinals.get(baseId) ?? 0) + 1;
    ordinals.set(baseId, ordinal);
    ownerIds.set(owner, `client-storage-writer:${baseId}:${ordinal}`);
  }
  const nodes = new Map<string, DependencyGraphNode>();
  const edges = new Map<string, DependencyGraphEdge>();
  function pathOf(node: Node) {
    return relative(rootDir, node.getSourceFile().getFilePath()).replaceAll(
      '\\',
      '/',
    );
  }
  function record(
    access: Operation,
    read: Read,
    write: CallExpression,
    frame: Frame,
  ) {
    const owner = commonOwner(read.frame, frame);
    if (!owner) return;
    const filePath = owner.getSourceFile().getFilePath();
    const label = labelOf(owner);
    const ownerId = ownerIds.get(owner);
    if (!ownerId) return;
    const entryId = `client-storage-entry:${read.identity}`;
    nodes.set(ownerId, {
      id: ownerId,
      kind: 'client-storage-writer',
      label,
      filePath,
      line: owner.getStartLineNumber(),
    });
    nodes.set(entryId, {
      id: entryId,
      kind: 'client-storage-entry',
      label: access.key,
      details: {
        backend: access.backend,
        scope: access.scope,
        key: access.key,
      },
    });
    const edgeKey = JSON.stringify([ownerId, entryId]);
    if (!edges.has(edgeKey))
      edges.set(edgeKey, {
        from: ownerId,
        to: entryId,
        kind: 'writes',
        evidence: 'ast',
        details: {
          readAt: {
            filePath: read.call.getSourceFile().getFilePath(),
            line: read.call.getStartLineNumber(),
          },
        },
        proof: {
          filePath: write.getSourceFile().getFilePath(),
          line: write.getStartLineNumber(),
          pattern: 'client-storage-read-modify-write',
        },
      });
  }

  function childFrame(call: CallExpression, frame: Frame): Frame | undefined {
    const fn = targets.get(call);
    if (!fn) return undefined;
    let depth = 0;
    for (
      let current: Frame | undefined = frame;
      current;
      current = current.parent
    ) {
      if (current.fn === fn || ++depth >= 12) return undefined;
    }
    const args = new Map<Node, Located>();
    const supplied = call.getArguments();
    fn.getParameters().forEach((parameter, index) => {
      if (
        !parameter.isRestParameter() &&
        supplied[index] &&
        !Node.isSpreadElement(supplied[index])
      ) {
        args.set(parameter, { node: supplied[index], frame });
      }
    });
    return { fn, parent: frame, args };
  }
  function accessOf(call: CallExpression, frame: Frame) {
    return clientStorageAccess(
      call,
      (node, stopAt) => resolve({ node, frame }, stopAt).node,
      (node) => staticString({ node, frame }),
    );
  }

  // Bound analysis per root: unknown dynamic dispatch and recursive/deep helpers
  // do not constitute proof. Never enumerate all possible runtime invocations.
  for (const fn of seeds) {
    let budget = 1000;
    const top: Frame = { fn, args: new Map() };
    function readsOf(
      value: Located,
      seen: ReadonlySet<Node> = new Set(),
    ): Read[] {
      if (--budget < 0) return [];
      const { node, frame } = resolve(value);
      if (seen.has(node) || Node.isFunctionLikeDeclaration(node)) return [];
      const visited = new Set(seen).add(node);
      if (Node.isCallExpression(node)) {
        const access = accessOf(node, frame);
        if (access?.mode === 'read')
          return [{ identity: identityOf(access), call: node, frame }];
        const child = childFrame(node, frame);
        if (child) {
          const body = child.fn.getBody();
          const result =
            body && !Node.isBlock(body)
              ? [body]
              : (returns.get(child.fn) ?? []);
          return result.flatMap((expression) =>
            readsOf({ node: expression, frame: child }, visited),
          );
        }
        // Propagate through explicit arguments of transforms such as JSON.parse
        // and JSON.stringify, not through unknown callback bodies.
        const callee = node.getExpression();
        const inputs = Node.isPropertyAccessExpression(callee)
          ? [callee.getExpression(), ...node.getArguments()]
          : node.getArguments();
        return inputs.flatMap((argument) =>
          readsOf({ node: argument, frame }, visited),
        );
      }
      if (Node.isPropertyAssignment(node))
        return readsOf({ node: node.getInitializerOrThrow(), frame }, visited);
      if (Node.isShorthandPropertyAssignment(node)) {
        const symbol = node.getValueSymbol();
        const declaration = symbol?.getDeclarations()[0];
        const initializer = initializerOf(declaration);
        if (initializer) return readsOf({ node: initializer, frame }, visited);
        for (
          let current: Frame | undefined = frame;
          declaration && current;
          current = current.parent
        ) {
          const value = current.args.get(declaration);
          if (value) return readsOf(value, visited);
        }
        return [];
      }
      return node
        .forEachChildAsArray()
        .flatMap((child) => readsOf({ node: child, frame }, visited));
    }
    function scan(frame: Frame): void {
      for (const call of calls.get(frame.fn) ?? []) {
        if (--budget < 0) return;
        const access = accessOf(call, frame);
        if (access?.mode === 'write') {
          const id = identityOf(access);
          for (const read of readsOf({ node: access.value, frame })) {
            if (read.identity === id) record(access, read, call, frame);
          }
        }
        const child = childFrame(call, frame);
        if (child && seeds.has(child.fn)) scan(child);
      }
    }
    scan(top);
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

function add<Key, Value>(map: Map<Key, Value[]>, key: Key, value: Value) {
  const entries = map.get(key);
  if (entries) entries.push(value);
  else map.set(key, [value]);
}
