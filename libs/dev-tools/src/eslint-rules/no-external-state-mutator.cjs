/**
 * State insertion mutators are runtime-private capabilities. Keep them in the
 * insertion (or in callbacks that invoke them) instead of storing the
 * capability in a service/module variable where it can outlive its owner.
 */

const {
  craftCalleeName,
  insertionArgumentsOf,
  isFunctionNode,
  isInlineInsertion,
  resolveBinding,
} = require('./craft-insertion-utils.cjs');
const { unwrap } = require('./craft-service-exposure-utils.cjs');

const MUTATOR_NAMES = new Set([
  'set',
  'update',
  'patch',
  'reload',
  'cancelLoading',
  'reset',
]);

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Prevent state insertion setters and mutators from escaping into external variables.',
      url: 'https://craft-ts.github.io/craft/guide/routing/eslint-rules',
    },
    schema: [],
    messages: {
      leak: 'Do not store a state insertion mutator in an external variable or property: keep `{{name}}` inside the insertion and expose a named method that calls it instead.',
      contextLeak:
        'Do not store a state insertion context outside the insertion: it contains private setters and mutators; expose a named method instead.',
    },
  },

  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const checked = new Set();

    return {
      CallExpression(node) {
        const name = craftNameAtCall(node, sourceCode);
        if (name !== 'state' && name !== 'insertStatePipe') return;

        for (const argument of stateInsertionArguments(node, name)) {
          const fn = isFunctionNode(argument)
            ? argument
            : argument.type === 'Identifier'
              ? resolveLocalFunction(argument, sourceCode)
              : undefined;
          if (!fn || checked.has(fn)) continue;
          checked.add(fn);
          inspectInsertion(fn, context, sourceCode);
        }
      },
    };
  },
};

function inspectInsertion(insertion, context, sourceCode) {
  const flow = { bindings: new Map(), members: new Map() };
  for (const parameter of insertion.params)
    bind(parameter, { kind: 'context', name: 'context' }, flow, false);
  visit(insertion.body, flow);

  function visit(node, current) {
    if (!node) return true;
    if (isFunctionNode(node)) {
      // A function body is not executed when it is declared. Check potential
      // leaks within it, but never let its writes change the enclosing flow.
      if (!isInlineInsertion(node)) visit(node.body, fork(current));
      return true;
    }
    if (node.type === 'IfStatement' || node.type === 'ConditionalExpression') {
      visit(node.test, current);
      if (node.test.type === 'Literal')
        return visit(
          node.test.value ? node.consequent : node.alternate,
          current,
        );
      const left = fork(current);
      const right = fork(current);
      const leftContinues = visit(node.consequent, left);
      const rightContinues = visit(node.alternate, right);
      if (leftContinues && rightContinues) merge(current, left, right);
      else Object.assign(current, leftContinues ? left : right);
      return leftContinues || rightContinues;
    }
    if (node.type === 'LogicalExpression') {
      visit(node.left, current);
      const runsRight = runsRightOfLogical(node);
      if (runsRight !== undefined)
        return !runsRight || visit(node.right, current);
      const right = fork(current);
      if (visit(node.right, right)) merge(current, current, right);
      return true;
    }
    if (node.type === 'BlockStatement') {
      return node.body.every((statement) => visit(statement, current));
    }
    if (
      [
        'ForStatement',
        'ForInStatement',
        'ForOfStatement',
        'WhileStatement',
      ].includes(node.type)
    ) {
      visit(node.init ?? node.right, current);
      visit(node.test, current);
      const body = fork(current);
      visit(node.body, body);
      visit(node.update, body);
      merge(current, current, body);
      return true;
    }
    for (const key of sourceCode.visitorKeys[node.type] ?? []) {
      const child = node[key];
      if (Array.isArray(child)) child.forEach((item) => visit(item, current));
      else visit(child, current);
    }
    if (node.type === 'VariableDeclarator') {
      bind(node.id, valueOf(node.init, current), current, false);
    } else if (node.type === 'AssignmentExpression') {
      const value = valueOf(node.right, current);
      if (node.operator === '=') bind(node.left, value, current, true);
      else if (['&&=', '||=', '??='].includes(node.operator)) {
        const assigned = fork(current);
        bind(node.left, value, assigned, true);
        merge(current, current, assigned);
      }
    } else if (node.type === 'CallExpression') {
      inspectCall(node, current);
    }
    return node.type !== 'ReturnStatement' && node.type !== 'ThrowStatement';
  }

  function bind(pattern, value, current, assignment) {
    const node = unwrap(pattern);
    if (!node) return;
    if (node.type === 'AssignmentPattern' || node.type === 'RestElement') {
      bind(node.left ?? node.argument, value, current, assignment);
      return;
    }
    if (node.type === 'ObjectPattern') {
      for (const property of node.properties) {
        if (property.type === 'RestElement') {
          bind(property.argument, value, current, assignment);
        } else {
          const key = propertyName(property.key, property.computed);
          bind(
            property.value,
            member(value, key, current),
            current,
            assignment,
          );
        }
      }
      return;
    }
    if (node.type === 'ArrayPattern') {
      node.elements.forEach((element, index) =>
        bind(
          element,
          member(value, String(index), current),
          current,
          assignment,
        ),
      );
      return;
    }
    if (node.type === 'Identifier') {
      const binding = bindingOf(node, sourceCode);
      if (assignment && !isBindingInsideInsertion(binding, insertion))
        report(node, value, current);
      current.bindings.set(binding, value);
    } else if (node.type === 'MemberExpression') {
      const container = valueOf(node.object, current);
      const key = propertyName(node.property, node.computed);
      if (container?.kind === 'container') {
        if (!isInsideInsertion(container.node, insertion))
          report(node, value, current);
        if (key !== undefined) writeMember(container, key, value, current);
      } else if (assignment && isExternalTarget(node, insertion, sourceCode)) {
        report(node, value, current);
      }
    }
  }

  function report(target, value, current, directContext = true) {
    const leaked = capability(value, current);
    if (!leaked) return false;
    if (directContext && value.kind === 'context') {
      context.report({ node: target, messageId: 'contextLeak' });
    } else {
      reportLeak(target, context, leaked.name);
    }
    return true;
  }

  function inspectCall(node, current) {
    const name = craftNameAtCall(node, sourceCode);
    if (name === 'craftMethod' || name === 'craftExpose') {
      const argument = node.arguments[1];
      report(argument, valueOf(argument, current), current, false);
    }
    if (
      isObjectAssign(node) &&
      !bindingOf(node.callee.object, sourceCode).defs?.length
    ) {
      const [target, ...sources] = node.arguments;
      const container = valueOf(target, current);
      const external =
        container?.kind === 'container'
          ? !isInsideInsertion(container.node, insertion)
          : isExternalTarget(target, insertion, sourceCode);
      for (const source of sources) {
        const value = valueOf(source, current);
        if (external && report(target, value, current)) break;
        if (container?.kind === 'container' && value?.kind === 'container') {
          for (const [key, entry] of current.members.get(value.node) ?? [])
            writeMember(container, key, entry, current);
        }
      }
    }
    const callee = unwrap(node.callee);
    if (callee?.type !== 'MemberExpression') return;
    const method = propertyName(callee.property, callee.computed);
    if (!['push', 'unshift', 'splice', 'pop', 'shift'].includes(method)) return;
    const array = valueOf(callee.object, current);
    if (array?.node?.type !== 'ArrayExpression') return;
    const fields = current.members.get(array.node);
    if (fields?.has(method)) return; // The method was replaced in this flow.
    const added = node.arguments.slice(method === 'splice' ? 2 : 0);
    if (!isInsideInsertion(array.node, insertion)) {
      const declaration = array.node.parent;
      if (
        declaration?.type === 'VariableDeclarator' &&
        declaration.id.type === 'Identifier' &&
        hasMethodWriteOutside(
          bindingOf(declaration.id, sourceCode),
          method,
          insertion,
          sourceCode,
        )
      )
        return;
      if (method === 'pop' || method === 'shift') return;
      const leaked = added.find((argument) =>
        capability(valueOf(argument, current), current),
      );
      if (leaked) report(leaked, valueOf(leaked, current), current);
      return;
    }
    // Track writes to known local arrays without assuming unknown calls or
    // indices store, remove, or return a capability.
    if (
      method === 'splice' ||
      added.some((argument) => argument.type === 'SpreadElement')
    )
      return;
    const entries = new Map(fields);
    const indices = [...entries.keys()].filter(isArrayIndex).map(Number);
    const end = indices.reduce((next, index) => Math.max(next, index + 1), 0);
    if (method === 'pop') entries.delete(String(end - 1));
    if (method === 'unshift' || method === 'shift') {
      const offset = method === 'shift' ? -1 : added.length;
      for (const index of indices) entries.delete(String(index));
      for (const index of indices) {
        if (index + offset >= 0)
          entries.set(String(index + offset), fields.get(String(index)));
      }
    }
    if (method === 'push' || method === 'unshift') {
      const offset = method === 'push' ? end : 0;
      added.forEach((argument, index) =>
        entries.set(String(offset + index), valueOf(argument, current)),
      );
    }
    current.members.set(array.node, entries);
  }

  function valueOf(node, current, seen = new Set()) {
    const value = unwrap(node);
    if (!value || seen.has(value)) return undefined;
    seen = new Set(seen).add(value);
    const read = (child) => valueOf(child, current, seen);
    switch (value.type) {
      case 'Identifier': {
        const binding = bindingOf(value, sourceCode);
        if (current.bindings.has(binding)) return current.bindings.get(binding);
        const definition = binding?.defs?.[0];
        if (
          definition?.type === 'Variable' &&
          binding.references.every(
            (reference) => !reference.isWrite() || reference.init,
          )
        )
          return read(definition.node.init);
        if (definition?.type === 'FunctionName') return read(definition.node);
        return undefined;
      }
      case 'MemberExpression':
        return member(
          read(value.object),
          propertyName(value.property, value.computed),
          current,
        );
      case 'ConditionalExpression':
        return value.test.type === 'Literal'
          ? read(value.test.value ? value.consequent : value.alternate)
          : preferred(read(value.consequent), read(value.alternate), current);
      case 'LogicalExpression': {
        const runsRight = runsRightOfLogical(value);
        if (runsRight !== undefined)
          return read(runsRight ? value.right : value.left);
        return value.operator === '&&'
          ? read(value.right)
          : preferred(read(value.left), read(value.right), current);
      }
      case 'SequenceExpression':
        return read(value.expressions.at(-1));
      case 'SpreadElement':
        return read(value.argument);
      case 'ArrayExpression':
      case 'ObjectExpression': {
        if (!current.members.has(value)) {
          const fields = new Map();
          if (value.type === 'ArrayExpression') {
            value.elements.forEach((element, index) =>
              fields.set(String(index), read(element)),
            );
          } else {
            for (const property of value.properties) {
              if (property.type === 'SpreadElement') {
                const spread = read(property);
                if (spread?.kind === 'container') {
                  for (const [key, entry] of current.members.get(spread.node) ??
                    [])
                    fields.set(key, entry);
                } else if (spread) fields.set(property, spread);
              } else {
                fields.set(
                  propertyName(property.key, property.computed) ?? property,
                  read(property.value),
                );
              }
            }
          }
          current.members.set(value, fields);
        }
        return { kind: 'container', node: value };
      }
      default:
        if (isBindCall(value)) {
          const bound = capability(read(bindTarget(value)), current);
          if (bound) return mutator(bound.name);
        }
        if (isFunctionNode(value)) {
          const returned =
            value.body?.type === 'BlockStatement'
              ? value.body.body
                  .filter((statement) => statement.type === 'ReturnStatement')
                  .map((statement) => statement.argument)
              : [value.body];
          const leaked = returned
            .map((result) => capability(read(result), current))
            .find(Boolean);
          if (leaked) return mutator(leaked.name);
        }
        return undefined;
    }
  }
}

function mutator(name) {
  return { kind: 'mutator', name };
}

function member(value, key, flow) {
  if (value?.kind === 'context' && MUTATOR_NAMES.has(key)) return mutator(key);
  if (value?.kind === 'container')
    return flow.members.get(value.node)?.get(key);
  return undefined;
}

function capability(value, flow, seen = new Set()) {
  if (!value || value.kind !== 'container') return value;
  if (seen.has(value.node)) return undefined;
  seen.add(value.node);
  for (const entry of flow.members.get(value.node)?.values() ?? []) {
    const leaked = capability(entry, flow, seen);
    if (leaked) return leaked;
  }
  return undefined;
}

function writeMember(container, key, value, flow) {
  flow.members.set(
    container.node,
    new Map(flow.members.get(container.node)).set(key, value),
  );
}

function isArrayIndex(key) {
  return (
    typeof key === 'string' &&
    /^(0|[1-9]\d*)$/.test(key) &&
    Number(key) < 2 ** 32 - 1
  );
}

function runsRightOfLogical(node) {
  const left = unwrap(node.left);
  if (left?.type !== 'Literal') return undefined;
  if (node.operator === '??') return left.value == null;
  return node.operator === '&&' ? Boolean(left.value) : !left.value;
}

function hasMethodWriteOutside(
  binding,
  method,
  insertion,
  sourceCode,
  seen = new Set(),
) {
  if (seen.has(binding)) return false;
  seen.add(binding);
  return binding.references?.some(({ identifier }) => {
    if (isInsideInsertion(identifier, insertion)) return false;
    const parent = identifier.parent;
    if (
      parent.type === 'VariableDeclarator' &&
      parent.init === identifier &&
      parent.id.type === 'Identifier'
    ) {
      return hasMethodWriteOutside(
        bindingOf(parent.id, sourceCode),
        method,
        insertion,
        sourceCode,
        seen,
      );
    }
    if (parent.type !== 'MemberExpression' || parent.object !== identifier)
      return false;
    if (propertyName(parent.property, parent.computed) !== method) return false;
    const assignment = parent.parent;
    return (
      assignment.type === 'AssignmentExpression' && assignment.left === parent
    );
  });
}

function fork({ bindings, members }) {
  return { bindings: new Map(bindings), members: new Map(members) };
}

function preferred(left, right, flow) {
  return capability(left, flow) ? left : (right ?? left);
}

function merge(target, left, right) {
  const members = new Map(left.members);
  for (const [container, fields] of right.members) {
    const combined = new Map(members.get(container));
    for (const [key, entry] of fields)
      combined.set(key, preferred(combined.get(key), entry, left));
    members.set(container, combined);
  }
  const bindings = new Map(left.bindings);
  for (const [binding, value] of right.bindings)
    bindings.set(binding, preferred(bindings.get(binding), value, { members }));
  Object.assign(target, { bindings, members });
}

function isExternalTarget(node, insertion, sourceCode) {
  const root = rootIdentifier(node);
  return (
    root && !isBindingInsideInsertion(bindingOf(root, sourceCode), insertion)
  );
}

function isInsideInsertion(node, insertion) {
  for (let current = node; current; current = current.parent) {
    if (current === insertion) return true;
  }
  return false;
}

function reportLeak(node, context, name) {
  context.report({ node, messageId: 'leak', data: { name } });
}

function rootIdentifier(node) {
  let current = unwrap(node);
  while (current?.type === 'MemberExpression') current = unwrap(current.object);
  return current?.type === 'Identifier' ? current : undefined;
}

function propertyName(node, computed) {
  if (!node) return undefined;
  if (!computed && node.type === 'Identifier') return node.name;
  if (
    node.type === 'Literal' &&
    (typeof node.value === 'string' || typeof node.value === 'number')
  ) {
    return String(node.value);
  }
  return undefined;
}

function bindingOf(identifier, sourceCode) {
  let scope = sourceCode.getScope(identifier);
  while (scope) {
    const variable = scope.set?.get(identifier.name);
    if (variable) return variable;
    scope = scope.upper;
  }
  return identifier;
}

function functionDefinition(binding) {
  const definition = binding?.defs?.[0];
  if (definition?.type === 'FunctionName') return definition.node;
  if (definition?.type === 'Variable' && isFunctionNode(definition.node.init)) {
    return definition.node.init;
  }
  return undefined;
}

function isBindingInsideInsertion(binding, insertion) {
  let current = binding?.scope?.block;
  while (current) {
    if (current === insertion) return true;
    current = current.parent;
  }
  return false;
}

function isObjectAssign(node) {
  return (
    node.callee?.type === 'MemberExpression' &&
    !node.callee.computed &&
    node.callee.object?.type === 'Identifier' &&
    node.callee.object.name === 'Object' &&
    node.callee.property?.type === 'Identifier' &&
    node.callee.property.name === 'assign'
  );
}

function isBindCall(node) {
  if (node.type !== 'CallExpression') return false;
  const callee = node.callee;
  if (callee.type !== 'MemberExpression' || callee.computed) return false;
  if (callee.property?.name === 'bind') return true;
  return (
    callee.property?.name === 'call' &&
    callee.object?.type === 'MemberExpression' &&
    !callee.object.computed &&
    callee.object.property?.name === 'bind'
  );
}

function bindTarget(node) {
  const callee = node.callee;
  if (callee.property?.name === 'bind') return callee.object;
  return node.arguments[0];
}

function stateInsertionArguments(node, name) {
  const direct = insertionArgumentsOf(node);
  if (direct.length > 0) return direct;
  if (name === 'insertStatePipe') return node.arguments;
  if (name === 'state') return node.arguments.slice(2);
  return [];
}

function craftNameAtCall(node, sourceCode) {
  const direct = craftCalleeName(node);
  const callee = node.callee;
  if (callee.type === 'Identifier') {
    const binding = resolveBinding(callee);
    if (binding.kind === 'unbound') return direct;
    if (binding.kind === 'import') {
      return binding.source.startsWith('@craft-ts/') ? direct : undefined;
    }
    return aliasCraftName(callee, sourceCode, new Set());
  }
  if (
    callee.type === 'MemberExpression' &&
    callee.object?.type === 'Identifier'
  ) {
    const binding = resolveBinding(callee.object);
    return binding.kind === 'import' &&
      binding.namespace &&
      binding.source.startsWith('@craft-ts/')
      ? direct
      : undefined;
  }
  return undefined;
}

function aliasCraftName(identifier, sourceCode, seen) {
  const binding = bindingOf(identifier, sourceCode);
  if (!binding || seen.has(binding)) return undefined;
  seen.add(binding);
  const definition = binding.defs?.[0];
  if (definition?.type !== 'Variable') return undefined;
  const init = unwrap(definition.node.init);
  if (!init) return undefined;
  if (init.type === 'Identifier') {
    const imported = resolveBinding(init);
    if (imported.kind === 'unbound') return init.name;
    if (
      imported.kind === 'import' &&
      imported.source.startsWith('@craft-ts/')
    ) {
      return imported.imported;
    }
    return aliasCraftName(init, sourceCode, seen);
  }
  if (
    init.type === 'MemberExpression' &&
    init.object?.type === 'Identifier' &&
    !init.computed
  ) {
    const imported = resolveBinding(init.object);
    return imported.kind === 'import' &&
      imported.namespace &&
      imported.source.startsWith('@craft-ts/')
      ? init.property.name
      : undefined;
  }
  return undefined;
}

function resolveLocalFunction(identifier, sourceCode) {
  const binding = bindingOf(identifier, sourceCode);
  return functionDefinition(binding);
}
