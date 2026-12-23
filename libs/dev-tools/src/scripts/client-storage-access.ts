import { Node, SyntaxKind, type CallExpression } from './graph-ast.js';

export type ClientStorageAccess = {
  readonly backend: string;
  readonly scope: readonly string[];
  readonly key: string;
} & (
  | { readonly mode: 'read' }
  | { readonly mode: 'write'; readonly value: Node }
);

function importedName(node: Node, module: string): string | undefined {
  if (Node.isIdentifier(node)) {
    for (const declaration of node.getSymbol()?.getDeclarations() ?? []) {
      if (
        Node.isImportSpecifier(declaration) &&
        declaration.getImportDeclaration().getModuleSpecifierValue() === module
      ) {
        return declaration.getName();
      }
    }
  }
  if (Node.isPropertyAccessExpression(node)) {
    const receiver = node.getExpression();
    if (!Node.isIdentifier(receiver)) return undefined;
    for (const declaration of receiver.getSymbol()?.getDeclarations() ?? []) {
      if (
        Node.isNamespaceImport(declaration) &&
        declaration
          .getFirstAncestorByKindOrThrow(SyntaxKind.ImportDeclaration)
          .getModuleSpecifierValue() === module
      ) {
        return node.getName();
      }
    }
  }
  return undefined;
}

function browserGlobal(node: Node, name: string): boolean {
  if (!Node.isIdentifier(node) || node.getText() !== name) return false;
  const symbol = node.getSymbol();
  if (!symbol) return false;
  const declarations = symbol.getDeclarations();
  return name === 'globalThis'
    ? declarations.length === 0
    : declarations.length > 0 &&
        declarations.every((declaration) =>
          /^lib\.(dom|webworker)(\.|$)/.test(
            declaration.getSourceFile().getBaseName(),
          ),
        );
}

function browserMember(node: Node, name: string): boolean {
  if (browserGlobal(node, name)) return true;
  if (!Node.isPropertyAccessExpression(node) || node.getName() !== name)
    return false;
  const owner = node.getExpression();
  return browserGlobal(owner, 'window') || browserGlobal(owner, 'globalThis');
}

/** Recognize storage by receiver provenance, never by method or variable name alone. */
export function clientStorageAccess(
  call: CallExpression,
  resolve: (node: Node, stopAt?: (node: Node) => boolean) => Node,
  staticString: (node: Node) => string | undefined,
): ClientStorageAccess | undefined {
  const callee = call.getExpression();
  if (!Node.isPropertyAccessExpression(callee)) return undefined;
  const method = callee.getName();
  if (!['getItem', 'setItem', 'get', 'set', 'match', 'put'].includes(method))
    return undefined;
  const receiver = resolve(
    callee.getExpression(),
    (node) => importedName(node, '@craft-ts/core') !== undefined,
  );
  const args = call.getArguments();
  const arg = (index: number) =>
    args[index] ? staticString(args[index]) : undefined;
  const operation = (
    backend: string,
    scope: readonly string[],
    key: string | undefined,
    mode: 'read' | 'write',
    value?: Node,
  ): ClientStorageAccess | undefined => {
    if (key === undefined) return undefined;
    if (mode === 'read') return { backend, scope, key, mode };
    return value ? { backend, scope, key, mode, value } : undefined;
  };

  const injected = Node.isCallExpression(receiver);
  const core = importedName(
    injected ? receiver.getExpression() : receiver,
    '@craft-ts/core',
  );
  const webStorage =
    core === (injected ? 'LocalStorageService' : 'LocalStorage') ||
    browserMember(receiver, 'localStorage')
      ? 'localStorage'
      : core === (injected ? 'SessionStorageService' : 'SessionStorage') ||
          browserMember(receiver, 'sessionStorage')
        ? 'sessionStorage'
        : undefined;
  if (webStorage && (method === 'getItem' || method === 'setItem')) {
    return operation(
      webStorage,
      [],
      arg(0),
      method === 'getItem' ? 'read' : 'write',
      args[1],
    );
  }
  // Cookie options can select a different path/domain; don't equate those keys.
  if (
    core === (injected ? 'CookiesService' : 'Cookies') &&
    (method === 'get' || (method === 'set' && args.length === 2))
  ) {
    return operation(
      'cookies',
      [],
      arg(0),
      method === 'get' ? 'read' : 'write',
      args[1],
    );
  }
  if (!injected) return undefined;
  const open = receiver.getExpression();
  const location = receiver.getArguments()[0];
  const name = location && staticString(location);
  if (name === undefined) return undefined;
  if (
    Node.isPropertyAccessExpression(open) &&
    open.getName() === 'open' &&
    browserMember(resolve(open.getExpression()), 'caches') &&
    ((method === 'match' && args.length === 1) || method === 'put')
  ) {
    return operation(
      'CacheStorage',
      [name],
      arg(0),
      method === 'match' ? 'read' : 'write',
      args[1],
    );
  }
  // These idb helpers each open a transaction. An explicit transaction's reads
  // and writes share its isolation and are deliberately not matched here.
  if (
    importedName(open, 'idb') === 'openDB' &&
    (method === 'get' || method === 'put')
  ) {
    const store = arg(0);
    if (store === undefined) return undefined;
    return operation(
      'IndexedDB',
      [name, store],
      arg(method === 'get' ? 1 : 2),
      method === 'get' ? 'read' : 'write',
      args[1],
    );
  }
  return undefined;
}
