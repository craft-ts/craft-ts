#!/usr/bin/env node
/**
 * Finds the type-position reads that a field rename breaks SILENTLY.
 *
 * A value-position read errors at every site. A type-position read — a
 * conditional or an Extract — resolves to `never` instead, and the capability
 * behind it just stops existing with no diagnostic anywhere. Five such sites
 * were found by accident during the wave-1 renames, each after the fact.
 *
 * This is the tool that should have existed first. Run it BEFORE a rename to
 * get the list, and after, to prove the list is empty.
 *
 * Usage: node tools/craft-migrate-errors/find-silent-sites.mjs <field> <root...>
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseSource, walk as walkNodes } from '../oxc.mjs';

const [field, ...roots] = process.argv.slice(2);
if (!field || roots.length === 0) {
  console.error('usage: find-silent-sites.mjs <field> <root...>');
  process.exit(2);
}

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist') continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* walk(path);
    else if (path.endsWith('.ts')) yield path;
  }
}

const findings = [];

for (const root of roots) {
  for (const path of walk(root)) {
    const text = readFileSync(path, 'utf8');
    if (!text.includes(field)) continue;

    const { program } = parseSource(path, text);
    const lineOf = (node) => text.slice(0, node.start).split('\n').length;
    const hasField = (type) =>
      type.type === 'TSTypeLiteral' &&
      type.members.some(
        (member) =>
          member.key?.type === 'Identifier' && member.key.name === field,
      );

    walkNodes(program, (node) => {
      // `X extends { field: … }` — a conditional type whose check reads it.
      if (node.type === 'TSConditionalType' && hasField(node.extendsType)) {
        // One finding per matching member, as the member loop always did.
        for (const member of node.extendsType.members) {
          if (member.key?.type === 'Identifier' && member.key.name === field) {
            findings.push({
              path,
              line: lineOf(node),
              kind: 'conditional',
              text: text
                .slice(node.start, node.end)
                .split('\n')[0]
                .slice(0, 90),
            });
          }
        }
      }

      // `Extract<X, { field: … }>` and friends.
      if (
        node.type === 'TSTypeReference' &&
        node.typeName.type === 'Identifier' &&
        ['Extract', 'Exclude', 'Omit', 'Pick'].includes(node.typeName.name)
      ) {
        for (const argument of node.typeArguments?.params ?? []) {
          if (argument.type !== 'TSTypeLiteral') continue;
          for (const member of argument.members) {
            if (
              member.key?.type === 'Identifier' &&
              member.key.name === field
            ) {
              findings.push({
                path,
                line: lineOf(node),
                kind: node.typeName.name,
                text: text
                  .slice(node.start, node.end)
                  .replace(/\s+/g, ' ')
                  .slice(0, 90),
              });
            }
          }
        }
      }
    });
  }
}

if (findings.length === 0) {
  console.log(
    `No type-position read of \`${field}\` found. Nothing can break silently.`,
  );
  process.exit(0);
}

console.log(
  `\n${findings.length} type-position read(s) of \`${field}\` — each one fails SILENTLY if renamed:\n`,
);
for (const finding of findings) {
  console.log(`  ${finding.path}:${finding.line}  [${finding.kind}]`);
  console.log(`      ${finding.text}`);
}
console.log('');
process.exit(1);
