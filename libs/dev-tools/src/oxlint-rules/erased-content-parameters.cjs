'use strict';

const { hyperscriptOf } = require('./hyperscript-walk.cjs');

const COMPONENT_MODULE = '@craft-ts/component';

/** The types that accept any content, and so remember nothing of it. */
const CONTENT_TYPES = new Set(['CraftNodeChildren', 'CraftNodeChild']);

/**
 * The parameters of a function that hold content under an annotation that
 * forgets it, and that the function places among the children of an element.
 *
 * Craft nodes carry in their type the services, loading states and exceptions
 * of what they contain. The annotation of a parameter replaces the type of the
 * argument, so everything the content needs is lost at the call.
 */
function erasedContentOf(functionNode, context) {
  const program = (context.sourceCode ?? context.getSourceCode()).ast;
  const types = typesOf(program);
  const contents = functionNode.params.flatMap((parameter) =>
    contentsOfParameter(parameter, types, context),
  );
  if (contents.length === 0) return [];

  const placed = placedChildren(functionNode, context);
  return contents.filter((content) =>
    placed.some((child) => refersTo(child, content)),
  );
}

/** What a file declares about types: its content imports, aliases, interfaces. */
function typesOf(program) {
  const contentNames = new Set();
  const declarations = new Map();
  for (const statement of program.body) {
    if (
      statement.type === 'ImportDeclaration' &&
      statement.source.value === COMPONENT_MODULE
    ) {
      for (const specifier of statement.specifiers) {
        if (
          specifier.type === 'ImportSpecifier' &&
          CONTENT_TYPES.has(specifier.imported.name)
        ) {
          contentNames.add(specifier.local.name);
        }
      }
    }
    const declaration =
      statement.type === 'ExportNamedDeclaration'
        ? statement.declaration
        : statement;
    if (declaration?.type === 'TSTypeAliasDeclaration') {
      declarations.set(declaration.id.name, declaration.typeAnnotation);
    } else if (declaration?.type === 'TSInterfaceDeclaration') {
      declarations.set(declaration.id.name, declaration.body);
    }
  }
  return { contentNames, declarations };
}

function contentsOfParameter(parameter, types, context) {
  const target =
    parameter.type === 'TSParameterProperty' ? parameter.parameter : parameter;
  const pattern =
    target.type === 'AssignmentPattern'
      ? target.left
      : target.type === 'RestElement'
        ? target.argument
        : target;
  const type = (target.typeAnnotation ?? pattern.typeAnnotation)
    ?.typeAnnotation;
  if (!type) return [];
  const sourceCode = context.sourceCode ?? context.getSourceCode();

  if (pattern.type === 'Identifier' && erases(type, types)) {
    return [
      {
        node: pattern,
        parameter: pattern.name,
        annotation: sourceCode.getText(type),
        local: pattern.name,
      },
    ];
  }

  return membersOf(type, types).flatMap((member) => {
    const memberType = member.typeAnnotation?.typeAnnotation;
    const name = keyName(member);
    if (!name || !memberType || !erases(memberType, types)) return [];
    const found = {
      node: member,
      parameter: name,
      annotation: sourceCode.getText(memberType),
    };
    if (pattern.type === 'Identifier') {
      return [{ ...found, object: pattern.name }];
    }
    if (pattern.type !== 'ObjectPattern') return [];
    const property = pattern.properties.find(
      (entry) => entry.type === 'Property' && keyName(entry) === name,
    );
    const value =
      property?.value.type === 'AssignmentPattern'
        ? property.value.left
        : property?.value;
    return value?.type === 'Identifier'
      ? [{ ...found, local: value.name }]
      : [];
  });
}

function membersOf(type, types, seen = new Set()) {
  if (type.type === 'TSTypeLiteral') {
    return type.members.filter(
      (member) => member.type === 'TSPropertySignature',
    );
  }
  if (type.type === 'TSInterfaceBody') {
    return type.body.filter((member) => member.type === 'TSPropertySignature');
  }
  if (type.type === 'TSIntersectionType') {
    return type.types.flatMap((part) => membersOf(part, types, seen));
  }
  const name = referenceName(type);
  if (name === 'Readonly' && typeArguments(type).length === 1) {
    return membersOf(typeArguments(type)[0], types, seen);
  }
  if (!name || seen.has(name) || !types.declarations.has(name)) return [];
  seen.add(name);
  return membersOf(types.declarations.get(name), types, seen);
}

/** A content type, `unknown` or `any`: alone, in a list or in a union. */
function erases(type, types, seen = new Set()) {
  switch (type.type) {
    case 'TSUnknownKeyword':
    case 'TSAnyKeyword':
      return true;
    case 'TSArrayType':
      return erases(type.elementType, types, seen);
    case 'TSTypeOperator':
      return erases(type.typeAnnotation, types, seen);
    case 'TSParenthesizedType':
      return erases(type.typeAnnotation, types, seen);
    case 'TSUnionType':
      return type.types.some((part) => erases(part, types, seen));
    case 'TSTypeReference': {
      const name = referenceName(type);
      if (!name) return false;
      if (types.contentNames.has(name)) return true;
      if (name === 'Array' || name === 'ReadonlyArray') {
        return typeArguments(type).some((part) => erases(part, types, seen));
      }
      if (seen.has(name) || !types.declarations.has(name)) return false;
      seen.add(name);
      return erases(types.declarations.get(name), types, seen);
    }
    default:
      return false;
  }
}

function referenceName(type) {
  return type.type === 'TSTypeReference' && type.typeName.type === 'Identifier'
    ? type.typeName.name
    : undefined;
}

function typeArguments(type) {
  return (type.typeArguments ?? type.typeParameters)?.params ?? [];
}

function keyName(node) {
  if (node.computed) return undefined;
  if (node.key?.type === 'Identifier') return node.key.name;
  return typeof node.key?.value === 'string' ? node.key.value : undefined;
}

/**
 * The expressions a function places among the children of an element it builds,
 * or beside an element in the list it returns.
 */
function placedChildren(functionNode, context) {
  const sourceCode = context.sourceCode ?? context.getSourceCode();
  const { parseHyperscriptCall } = hyperscriptOf(context);
  const placed = [];

  const collect = (node) => {
    const child = unwrap(node);
    if (!child) return;
    switch (child.type) {
      case 'ArrayExpression':
        child.elements.forEach(collect);
        break;
      case 'SpreadElement':
        collect(child.argument);
        break;
      case 'ConditionalExpression':
        collect(child.consequent);
        collect(child.alternate);
        break;
      case 'LogicalExpression':
        collect(child.left);
        collect(child.right);
        break;
      default:
        placed.push(child);
    }
  };
  const collectReturned = (node) => {
    const value = unwrap(node);
    if (value?.type !== 'ArrayExpression') return;
    if (value.elements.some((item) => parseHyperscriptCall(unwrap(item)))) {
      collect(value);
    }
  };

  if (functionNode.body && functionNode.body.type !== 'BlockStatement') {
    collectReturned(functionNode.body);
  }
  walk(functionNode.body, sourceCode, (node) => {
    if (node.type === 'ReturnStatement') collectReturned(node.argument);
    // `ifNode(open, () => body)`: the callback returns the child.
    if (
      node.type === 'ArrowFunctionExpression' &&
      node.body.type !== 'BlockStatement' &&
      node.parent?.type === 'CallExpression' &&
      isNodeCallback(node.parent)
    ) {
      collect(node.body);
    }
    const call = parseHyperscriptCall(node);
    if (call?.children) collect(call.children);
  });
  return placed;
}

const NODE_CALLBACKS = new Set(['ifNode', 'forNode', 'matchNode', 'content']);

function isNodeCallback(call) {
  return (
    call.callee.type === 'Identifier' && NODE_CALLBACKS.has(call.callee.name)
  );
}

function refersTo(node, content) {
  if (content.local) {
    return node.type === 'Identifier' && node.name === content.local;
  }
  return (
    node.type === 'MemberExpression' &&
    !node.computed &&
    node.object.type === 'Identifier' &&
    node.object.name === content.object &&
    node.property.name === content.parameter
  );
}

function unwrap(node) {
  let current = node;
  while (
    current &&
    (current.type === 'TSAsExpression' ||
      current.type === 'TSSatisfiesExpression' ||
      current.type === 'TSTypeAssertion' ||
      current.type === 'TSNonNullExpression' ||
      current.type === 'ParenthesizedExpression' ||
      current.type === 'ChainExpression')
  ) {
    current = current.expression;
  }
  return current;
}

function walk(node, sourceCode, visit) {
  if (!node || typeof node.type !== 'string') return;
  visit(node);
  for (const key of sourceCode.visitorKeys[node.type] ?? []) {
    const child = node[key];
    if (Array.isArray(child)) {
      child.forEach((item) => walk(item, sourceCode, visit));
    } else {
      walk(child, sourceCode, visit);
    }
  }
}

module.exports = { erasedContentOf };
