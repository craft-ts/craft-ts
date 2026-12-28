import { child, childNodes, list, prop, type Node } from './ast.ts';

const COMPONENT_MODULE = '@craft-ts/component';

/** Noms liés par un motif (`x`, `{ a, b: c }`, `[d, ...e]`). */
export function patternNames(pattern: Node | undefined): string[] {
  if (!pattern) return [];
  if (pattern.type === 'Identifier') {
    const name = prop(pattern, 'name');
    return typeof name === 'string' ? [name] : [];
  }
  if (pattern.type === 'Property') return patternNames(child(pattern, 'value'));
  if (pattern.type === 'AssignmentPattern')
    return patternNames(child(pattern, 'left'));
  if (pattern.type === 'RestElement')
    return patternNames(child(pattern, 'argument'));
  return childNodes(pattern).flatMap(patternNames);
}

/** Vrai pour `import { div } from '@craft-ts/component'`, sans renommage. */
export function isComponentImport(declaration: Node, specifier: Node): boolean {
  const source = child(declaration, 'source');
  const imported = child(specifier, 'imported');
  const local = child(specifier, 'local');
  return (
    !!source &&
    prop(source, 'value') === COMPONENT_MODULE &&
    prop(declaration, 'importKind') !== 'type' &&
    prop(specifier, 'importKind') !== 'type' &&
    !!imported &&
    !!local &&
    prop(imported, 'name') === prop(local, 'name')
  );
}

/** Les noms que ce nœud déclare pour lui-même et ses descendants. */
export function declaredNames(node: Node): string[] {
  const statements = (container: Node): string[] =>
    list(container, 'body').flatMap(statementNames);
  switch (node.type) {
    case 'Program':
      return [...statements(node), ...hoistedNames(node)];
    case 'SwitchStatement':
      return list(node, 'cases').flatMap((branch) =>
        list(branch, 'consequent').flatMap(statementNames),
      );
    case 'ClassExpression':
      return patternNames(child(node, 'id'));
    case 'BlockStatement':
    case 'TSModuleBlock':
    case 'StaticBlock':
      return statements(node);
    case 'FunctionDeclaration':
    case 'FunctionExpression':
    case 'ArrowFunctionExpression':
      return [
        ...patternNames(child(node, 'id')),
        ...list(node, 'params').flatMap(patternNames),
        ...hoistedNames(node),
      ];
    case 'CatchClause':
      return patternNames(child(node, 'param'));
    case 'ForStatement':
    case 'ForOfStatement':
    case 'ForInStatement': {
      const init = child(node, 'init') ?? child(node, 'left');
      return init ? statementNames(init) : [];
    }
    case 'JSXForExpression': {
      const left = child(node, 'left');
      return [
        ...(left ? statementNames(left) : []),
        ...patternNames(child(node, 'index')),
      ];
    }
    default:
      return [];
  }
}

/** Les `var` remontent jusqu'à la fonction, quel que soit leur bloc. */
function hoistedNames(node: Node): string[] {
  return childNodes(node).flatMap((next) => {
    if (/Function(Declaration|Expression)$/.test(next.type)) return [];
    return [
      ...(next.type === 'VariableDeclaration' && prop(next, 'kind') === 'var'
        ? statementNames(next)
        : []),
      ...hoistedNames(next),
    ];
  });
}

/** Vrai si le fichier déclare ce nom de type ailleurs que depuis le paquet. */
export function declaresType(node: Node, name: string): boolean {
  if (node.type === 'ImportDeclaration') {
    const source = child(node, 'source');
    const fromPackage = !!source && prop(source, 'value') === COMPONENT_MODULE;
    return list(node, 'specifiers').some((specifier) => {
      const local = child(specifier, 'local');
      const imported = child(specifier, 'imported');
      return (
        !!local &&
        prop(local, 'name') === name &&
        !(fromPackage && !!imported && prop(imported, 'name') === name)
      );
    });
  }
  if (/^(TS(TypeAlias|Interface|Enum|TypeParameter)|Class)/.test(node.type)) {
    const id = child(node, 'id');
    const declared = id ? prop(id, 'name') : prop(node, 'name');
    const written =
      typeof declared === 'object' && declared !== null
        ? prop(declared, 'name')
        : declared;
    if (written === name) return true;
  }
  return childNodes(node).some((next) => declaresType(next, name));
}

function statementNames(statement: Node): string[] {
  switch (statement.type) {
    case 'VariableDeclaration':
      return list(statement, 'declarations').flatMap((declaration) =>
        patternNames(child(declaration, 'id')),
      );
    case 'FunctionDeclaration':
    case 'ClassDeclaration':
    case 'TSEnumDeclaration':
    case 'TSModuleDeclaration':
    case 'TSImportEqualsDeclaration':
      return patternNames(child(statement, 'id'));
    case 'ImportDeclaration':
      return list(statement, 'specifiers')
        .filter((specifier) => !isComponentImport(statement, specifier))
        .flatMap((specifier) => patternNames(child(specifier, 'local')));
    case 'ExportNamedDeclaration':
    case 'ExportDefaultDeclaration': {
      const declaration = child(statement, 'declaration');
      return declaration ? statementNames(declaration) : [];
    }
    default:
      return [];
  }
}
