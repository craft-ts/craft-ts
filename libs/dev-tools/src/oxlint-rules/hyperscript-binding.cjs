'use strict';

/**
 * Which export of `@craft-ts/component` an identifier is bound to.
 *
 * An element is only an element when it comes from the package: a parameter
 * named `label` or a domain function named `select` is not one. A project may
 * publish the helpers again from a file of its own (`export * from
 * '@craft-ts/component'`), so relative and `tsconfig` path imports are followed
 * until the package, or the file of the package that declares the name. A
 * re-export published by a dependency of the project is not followed.
 */
const { existsSync, readFileSync, statSync } = require('node:fs');
const { dirname, isAbsolute, join, resolve } = require('node:path');
const { findVariable } = require('./craft-handle-utils.cjs');
const { propertyName } = require('./declarative-pattern-utils.cjs');

const PACKAGE = '@craft-ts/component';
const EXTENSIONS = ['.ts', '.tsx', '.d.ts', '.mts', '.js', '.mjs', '.cjs'];

const isPackage = (source) =>
  source === PACKAGE || source.startsWith(`${PACKAGE}/`);

// Resolutions of one linted file: most rules ask again for the same import.
const resolutions = new WeakMap();

const isFile = (path) => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

function asFile(base) {
  const withoutJs = base.replace(/\.[cm]?js$/, '');
  return [
    base,
    ...EXTENSIONS.map((extension) => withoutJs + extension),
    ...EXTENSIONS.map((extension) => join(base, `index${extension}`)),
  ].find(isFile);
}

/** A `tsconfig` is JSON with comments and trailing commas. */
function readJsonc(path) {
  try {
    const text = readFileSync(path, 'utf8');
    return JSON.parse(
      text.replace(
        /("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\/|,(?=\s*[}\]])/g,
        (match, string) => string ?? '',
      ),
    );
  } catch {
    return undefined;
  }
}

/** The `paths` a config declares or inherits, with the directory they start at. */
function pathsOf(config, seen = new Set()) {
  if (seen.has(config)) return undefined;
  seen.add(config);
  const json = readJsonc(config);
  if (!json) return undefined;
  const options = json.compilerOptions ?? {};
  if (options.paths) {
    return {
      paths: options.paths,
      base: resolve(dirname(config), options.baseUrl ?? '.'),
    };
  }
  for (const parent of [json.extends ?? []].flat().reverse()) {
    if (!parent.startsWith('.') && !isAbsolute(parent)) continue;
    const path = resolve(dirname(config), parent);
    const found = pathsOf(path.endsWith('.json') ? path : `${path}.json`, seen);
    if (found) return found;
  }
  return undefined;
}

function aliasTargets(from, source) {
  for (let directory = dirname(from); ; directory = dirname(directory)) {
    for (const name of [
      'tsconfig.app.json',
      'tsconfig.json',
      'tsconfig.base.json',
    ]) {
      const config = join(directory, name);
      const found = existsSync(config) ? pathsOf(config) : undefined;
      if (!found) continue;
      return Object.entries(found.paths).flatMap(([pattern, targets]) => {
        const [prefix, suffix] = pattern.split('*');
        const wildcard =
          suffix === undefined
            ? source === pattern && ''
            : source.startsWith(prefix) &&
              source.endsWith(suffix) &&
              source.slice(prefix.length, source.length - suffix.length);
        return wildcard === false
          ? []
          : targets.map((target) =>
              resolve(found.base, target.replace('*', wildcard)),
            );
      });
    }
    if (directory === dirname(directory)) return [];
  }
}

function resolveModule(from, source) {
  const bases = source.startsWith('.')
    ? [resolve(dirname(from), source)]
    : aliasTargets(from, source);
  for (const base of bases) {
    const file = asFile(base);
    if (file) return file;
  }
  return undefined;
}

function belongsToPackage(file) {
  for (let directory = dirname(file); ; directory = dirname(directory)) {
    const manifest = join(directory, 'package.json');
    if (existsSync(manifest)) return readJsonc(manifest)?.name === PACKAGE;
    if (directory === dirname(directory)) return false;
  }
}

/** `a, b as c` of an import or export clause, types left out. */
function specifiers(clause) {
  return clause
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part && !part.startsWith('type '))
    .map((part) => {
      const [name, alias] = part.split(/\s+as\s+/);
      return { name, alias: alias ?? name };
    });
}

/** The export of the package that `file` publishes as `name`. */
function publishedAs(file, name, seen) {
  const key = `${file}\0${name}`;
  if (seen.has(key)) return undefined;
  seen.add(key);

  let text;
  try {
    text = readFileSync(file, 'utf8').replace(
      /\/\*[\s\S]*?\*\/|(^|\s)\/\/[^\n]*/g,
      '$1',
    );
  } catch {
    return undefined;
  }

  const declaration = new RegExp(
    `\\bexport\\s+(?:declare\\s+)?(?:const|let|var|function\\*?)\\s+${name.replaceAll('$', '\\$')}(?![\\w$])`,
  );
  if (declaration.test(text)) {
    return belongsToPackage(file) ? name : undefined;
  }

  const follow = (source, imported) => {
    if (isPackage(source)) return imported;
    const target = resolveModule(file, source);
    return target && publishedAs(target, imported, seen);
  };

  const imports = new Map();
  for (const [, clause, source] of text.matchAll(
    /\bimport\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g,
  )) {
    for (const { name: imported, alias } of specifiers(clause)) {
      imports.set(alias, { imported, source });
    }
  }

  for (const [, clause, source] of text.matchAll(
    /\bexport\s*\{([^}]*)\}(?:\s*from\s*['"]([^'"]+)['"])?/g,
  )) {
    const found = specifiers(clause).find(({ alias }) => alias === name);
    if (!found) continue;
    if (source) return follow(source, found.name);
    const local = imports.get(found.name);
    return local && follow(local.source, local.imported);
  }

  for (const [, source] of text.matchAll(
    /\bexport\s*\*\s*from\s*['"]([^'"]+)['"]/g,
  )) {
    // `export * from` the package publishes every helper it has.
    const found = follow(source, name);
    if (found) return found;
  }
  return undefined;
}

/**
 * The name under which `@craft-ts/component` exports what `identifier` is
 * bound to, or `undefined` when it is bound to anything else.
 */
function componentExport(identifier, context) {
  if (identifier?.type !== 'Identifier') return undefined;
  const sourceCode = context.sourceCode ?? context.getSourceCode();
  const definition = findVariable(identifier, sourceCode)?.defs.find(
    ({ type }) => type === 'ImportBinding',
  );
  if (definition?.node.type !== 'ImportSpecifier') return undefined;
  const imported = propertyName(definition.node.imported);
  const source = definition.parent.source.value;
  if (isPackage(source)) return imported;
  const cache = resolutions.get(sourceCode) ?? new Map();
  resolutions.set(sourceCode, cache);
  const key = `${source}\0${imported}`;
  if (!cache.has(key)) {
    const from = context.filename ?? context.getFilename();
    const target = resolveModule(from, source);
    cache.set(key, target && publishedAs(target, imported, new Set()));
  }
  return cache.get(key);
}

module.exports = { componentExport };
