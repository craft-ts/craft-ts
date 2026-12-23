/**
 * One static emission site per `source$` and per `sourceGroup$` member.
 *
 * A source emitted from several places hides why each emission happens: the
 * call only shows the payload. A `sourceGroup$` names every emission site
 * (`localPatches$.boxMoved(patches)`) while listeners keep reading one
 * stream. The rule counts call sites in the code, not emissions at runtime: a
 * single `boxMoved(...)` call may run on every pointer move.
 *
 * Tracked, within one file: `source$(...)` and
 * `sourceGroup$<T>()('name', ['member', ...])` (also behind `yield*`) assigned
 * to a variable or a class property, simple aliases (`const alias$ = a$`,
 * `const moved = group$.boxMoved`), and `.emit(...)`, `['emit'](...)`,
 * `.member(...)`, `['member'](...)` calls on them. Sources passed across
 * functions or files are not followed. Test files may drive a source as often
 * as they need and are skipped.
 */

const CORE_MODULE = '@craft-ts/core';

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require a single static emission site per source$ and per sourceGroup$ member.',
    },
    schema: [],
    messages: {
      sourceEmittedTwice:
        "'{{source}}' is emitted from {{count}} places. Turn it into a sourceGroup$ with one named member per emission site, so each call says why it emits.",
      memberEmittedTwice:
        "'{{source}}' is called from {{count}} places. Give each emission site its own sourceGroup$ member.",
    },
  },
  create(context) {
    if (/\.(spec|test)\.[cm]?[jt]sx?$/.test(context.filename ?? '')) return {};
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const sourceNames = new Set();
    const groupNames = new Set();
    /** binding key -> { kind: 'source' | 'group', label, members? } */
    const declarations = new Map();
    /** binding key -> emission target ({ key, member? }) for aliases */
    const aliases = new Map();
    /** target id -> { label, kind, sites } */
    const emissions = new Map();

    const unwrap = (node) => {
      let current = node;
      while (
        current &&
        (current.type === 'ChainExpression' ||
          current.type === 'TSAsExpression' ||
          current.type === 'TSNonNullExpression' ||
          current.type === 'TSSatisfiesExpression' ||
          (current.type === 'YieldExpression' && current.delegate))
      )
        current =
          current.type === 'YieldExpression'
            ? current.argument
            : current.expression;
      return current;
    };

    const propertyName = (member) => {
      if (!member.computed) return member.property.name;
      const property = member.property;
      if (property.type === 'Literal' && typeof property.value === 'string')
        return property.value;
      if (
        property.type === 'TemplateLiteral' &&
        property.expressions.length === 0
      )
        return property.quasis[0].value.cooked;
      return undefined;
    };

    function resolveVariable(identifier) {
      let scope = sourceCode.getScope(identifier);
      while (scope) {
        const variable = scope.set.get(identifier.name);
        if (variable) return variable;
        scope = scope.upper;
      }
      return undefined;
    }

    function enclosingClass(node) {
      for (let current = node.parent; current; current = current.parent)
        if (current.type === 'ClassBody') return current;
      return undefined;
    }

    const classKeys = new WeakMap();
    function classPropertyKey(classBody, name) {
      let keys = classKeys.get(classBody);
      if (!keys) classKeys.set(classBody, (keys = new Map()));
      if (!keys.has(name)) keys.set(name, { classProperty: name });
      return keys.get(name);
    }

    /** The binding key of `a$` or `this.a$`, when it is one. */
    function bindingKey(node) {
      const target = unwrap(node);
      if (target?.type === 'Identifier') return resolveVariable(target);
      if (
        target?.type === 'MemberExpression' &&
        unwrap(target.object)?.type === 'ThisExpression'
      ) {
        const name = propertyName(target);
        const classBody = enclosingClass(target);
        if (name && classBody) return classPropertyKey(classBody, name);
      }
      return undefined;
    }

    /** What `node` designates: a whole source/group, or one group member. */
    function emissionTarget(node) {
      const target = unwrap(node);
      const key = bindingKey(target);
      if (key) {
        if (declarations.has(key)) return { key };
        if (aliases.has(key)) return aliases.get(key);
      }
      if (target?.type === 'MemberExpression') {
        const owner = emissionTarget(target.object);
        const member = propertyName(target);
        if (
          owner &&
          owner.member === undefined &&
          member &&
          declarations.get(owner.key).kind === 'group' &&
          declarations.get(owner.key).members.has(member)
        )
          return { key: owner.key, member };
      }
      return undefined;
    }

    function isCoreCall(node, names) {
      const call = unwrap(node);
      return (
        call?.type === 'CallExpression' &&
        call.callee.type === 'Identifier' &&
        names.has(call.callee.name)
      );
    }

    /** `sourceGroup$<T>()('name', ['a', 'b'])` -> its members. */
    function groupMembers(node) {
      const call = unwrap(node);
      if (call?.type !== 'CallExpression') return undefined;
      const factory = unwrap(call.callee);
      if (
        !isCoreCall(factory, groupNames) ||
        factory.arguments.length !== 0 ||
        call.arguments.length < 2
      )
        return undefined;
      const list = unwrap(call.arguments[1]);
      if (list?.type !== 'ArrayExpression') return undefined;
      const members = new Set();
      for (const element of list.elements) {
        if (element?.type !== 'Literal' || typeof element.value !== 'string')
          return undefined;
        members.add(element.value);
      }
      return members;
    }

    function declare(key, init, label) {
      if (!key || !init) return;
      if (isCoreCall(init, sourceNames)) {
        declarations.set(key, { kind: 'source', label });
        return;
      }
      const members = groupMembers(init);
      if (members) {
        declarations.set(key, { kind: 'group', label, members });
        return;
      }
      const target = emissionTarget(init);
      if (target) aliases.set(key, target);
    }

    function record(target, node) {
      const declaration = declarations.get(target.key);
      const id = target.member === undefined ? target.key : `${target.member}`;
      let byKey = emissions.get(target.key);
      if (!byKey) emissions.set(target.key, (byKey = new Map()));
      let entry = byKey.get(id);
      if (!entry) {
        entry = {
          label:
            target.member === undefined
              ? declaration.label
              : `${declaration.label}.${target.member}`,
          member: target.member !== undefined,
          sites: [],
        };
        byKey.set(id, entry);
      }
      entry.sites.push(node);
    }

    return {
      ImportDeclaration(node) {
        if (node.source.value !== CORE_MODULE) return;
        for (const specifier of node.specifiers) {
          if (specifier.type !== 'ImportSpecifier') continue;
          const imported =
            specifier.imported.type === 'Identifier'
              ? specifier.imported.name
              : specifier.imported.value;
          if (imported === 'source$') sourceNames.add(specifier.local.name);
          if (imported === 'sourceGroup$') groupNames.add(specifier.local.name);
        }
      },
      VariableDeclarator(node) {
        if (node.id.type !== 'Identifier') return;
        const [variable] = sourceCode.getDeclaredVariables(node);
        declare(variable, node.init, node.id.name);
      },
      PropertyDefinition(node) {
        if (node.static || node.computed || !node.value) return;
        const name =
          node.key.type === 'Identifier' ? node.key.name : node.key.value;
        if (typeof name !== 'string') return;
        declare(
          classPropertyKey(node.parent, name),
          node.value,
          `this.${name}`,
        );
      },
      AssignmentExpression(node) {
        if (node.operator !== '=') return;
        const key = bindingKey(node.left);
        if (key && !declarations.has(key))
          declare(key, node.right, sourceCode.getText(node.left));
      },
      CallExpression(node) {
        const callee = unwrap(node.callee);
        if (
          callee?.type === 'MemberExpression' &&
          propertyName(callee) === 'emit'
        ) {
          const target = emissionTarget(callee.object);
          if (
            target &&
            target.member === undefined &&
            declarations.get(target.key).kind === 'source'
          ) {
            record(target, node);
            return;
          }
        }
        const target = emissionTarget(callee);
        if (target?.member !== undefined) record(target, node);
      },
      'Program:exit'() {
        for (const byKey of emissions.values())
          for (const entry of byKey.values()) {
            if (entry.sites.length < 2) continue;
            for (const node of entry.sites.slice(1))
              context.report({
                node,
                messageId: entry.member
                  ? 'memberEmittedTwice'
                  : 'sourceEmittedTwice',
                data: { source: entry.label, count: entry.sites.length },
              });
          }
      },
    };
  },
};
