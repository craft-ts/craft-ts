// Étape F0 : comptage de la reprise fine. Lecture seule des sources de la démo.
// Usage : node compter.mjs                 -> mesures/f0.json
//         node compter.mjs --echantillon   -> tmp/reprise-fine/echantillon.json (sans les classes)
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';
import ts from 'typescript';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const APP = path.join(ROOT, 'apps/demo/src/app');
const GRAINE = 20261227;
const SEUILS = { liaisons: 0.6, gestionnaires: 0.5, routes: 0.5 };
const MODE_ECHANTILLON = process.argv.includes('--echantillon');

// ---------------------------------------------------------------- programme
const config = ts.getParsedCommandLineOfConfigFile(
  path.join(ROOT, 'apps/demo/tsconfig.app.json'),
  {},
  { ...ts.sys, onUnRecoverableConfigFileDiagnostic() {} },
);
const appFiles = ts.sys
  .readDirectory(APP, ['.ts'], ['**/*.spec.ts', '**/*.test.ts'])
  .sort();
const program = ts.createProgram({
  rootNames: [...new Set([...config.fileNames, ...appFiles])],
  options: { ...config.options, noEmit: true },
});
const checker = program.getTypeChecker();
const appSet = new Set(appFiles);
const rel = (file) => path.relative(APP, file).split(path.sep).join('/');
const libOf = (file) =>
  /\/libs\/([^/]+)\//.exec(file.split(path.sep).join('/'))?.[1];

// ------------------------------------------------------------- utilitaires
const isFn = (n) => !!n && ts.isFunctionLike(n) && !!n.body;
const enclosingFn = (n) => {
  for (let p = n.parent; p; p = p.parent) if (ts.isFunctionLike(p)) return p;
  return undefined;
};
const unwrap = (e) => {
  while (
    e &&
    (ts.isParenthesizedExpression(e) ||
      ts.isAsExpression(e) ||
      ts.isSatisfiesExpression(e) ||
      ts.isNonNullExpression(e) ||
      ts.isTypeAssertionExpression(e))
  )
    e = e.expression;
  return e;
};
const rootIdentifier = (e) => {
  e = unwrap(e);
  while (e && (ts.isPropertyAccessExpression(e) || ts.isCallExpression(e)))
    e = unwrap(e.expression);
  return e && ts.isIdentifier(e) ? e : undefined;
};
const resolveSymbol = (symbol) =>
  symbol && symbol.flags & ts.SymbolFlags.Alias
    ? checker.getAliasedSymbol(symbol)
    : symbol;
const symbolOf = (id) =>
  resolveSymbol(
    ts.isShorthandPropertyAssignment(id.parent) && id.parent.name === id
      ? checker.getShorthandAssignmentValueSymbol(id.parent)
      : checker.getSymbolAtLocation(id),
  );
const declOf = (symbol) =>
  symbol?.valueDeclaration ?? symbol?.declarations?.[0];
/** Nom de la fonction de bibliothèque appelée (`forNode`, `matchNode`...). */
function libCallee(call, libs = ['component', 'core']) {
  // `matchNode.exhaustive(...)` compte, `craftRoutes(...).withParent()` non
  let id = unwrap(call.expression);
  while (ts.isPropertyAccessExpression(id)) id = unwrap(id.expression);
  if (!ts.isIdentifier(id)) return undefined;
  const symbol = symbolOf(id);
  const declaration = declOf(symbol);
  if (!declaration) return undefined;
  return libs.includes(libOf(declaration.getSourceFile().fileName))
    ? symbol.name
    : undefined;
}
const isPipeCall = (n) =>
  ts.isCallExpression(n) &&
  ts.isPropertyAccessExpression(n.expression) &&
  n.expression.name.text === 'pipe';

function position(node) {
  const file = node.getSourceFile();
  const { line, character } = file.getLineAndCharacterOfPosition(
    node.getStart(),
  );
  return {
    fichier: rel(file.fileName),
    ligne: line + 1,
    colonne: character + 1,
  };
}
const where = (node) => {
  const p = position(node);
  return `${p.fichier}:${p.ligne}:${p.colonne}`;
};

// ------------------------------------------------------------------- types
const unionMembers = (type) => (type.isUnion() ? type.types : [type]);
const isAnyish = (type) =>
  !!(type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown));
function isCallableType(type) {
  return unionMembers(type).some(
    (t) =>
      t.getCallSignatures().length > 0 ||
      ['Generator', 'AsyncGenerator'].includes(t.getSymbol()?.name),
  );
}
function nodeKinds(type) {
  const kinds = new Set();
  for (const member of unionMembers(type)) {
    const property = member.getProperty('kind');
    if (!property) continue;
    for (const t of unionMembers(checker.getTypeOfSymbol(property)))
      if (t.isStringLiteral()) kinds.add(t.value);
  }
  return kinds;
}

/** Aligné sur `assertSerializable` (craft-transfer-snapshot.ts). */
function serialisable(type, seen = new Set()) {
  const F = ts.TypeFlags;
  if (type.flags & (F.Any | F.Unknown | F.TypeParameter)) return 'indetermine';
  if (
    type.flags &
    (F.StringLike |
      F.NumberLike |
      F.BooleanLike |
      F.Null |
      F.Undefined |
      F.Void |
      F.Never)
  )
    return 'oui';
  if (type.flags & (F.BigIntLike | F.ESSymbolLike)) return 'non';
  const worst = (results) =>
    results.includes('non')
      ? 'non'
      : results.includes('indetermine')
        ? 'indetermine'
        : 'oui';
  if (type.isUnion())
    return worst(type.types.map((t) => serialisable(t, seen)));
  if (type.isIntersection()) {
    // primitive « marquée » (string & { __brand })
    if (
      type.types.some(
        (t) => t.flags & (F.StringLike | F.NumberLike | F.BooleanLike),
      )
    )
      return 'oui';
  }
  if (seen.has(type)) return 'oui';
  seen.add(type);
  if (type.getCallSignatures().length || type.getConstructSignatures().length)
    return 'non';
  if (checker.isArrayType(type) || checker.isTupleType(type))
    return worst(
      checker.getTypeArguments(type).map((t) => serialisable(t, seen)),
    );
  const symbol = type.getSymbol();
  if (symbol) {
    if (symbol.flags & ts.SymbolFlags.Class) return 'non';
    const lib = (symbol.declarations ?? []).some((d) =>
      program.isSourceFileDefaultLibrary(d.getSourceFile()),
    );
    // Date, Map, File, éléments du DOM : interfaces de la bibliothèque standard
    if (lib) return 'non';
  }
  const results = checker
    .getPropertiesOfType(type)
    .map((p) => serialisable(checker.getTypeOfSymbol(p), seen));
  for (const info of checker.getIndexInfosOfType(type))
    results.push(serialisable(info.type, seen));
  return worst(results);
}

// ---------------------------------------------------------------- services
const SERVICE_FACTORIES = /^(craft[A-Z]\w*)$/;
function serviceDeclarationOf(declaration) {
  if (!declaration || !ts.isBindingElement(declaration)) return undefined;
  const variable = declaration.parent.parent;
  if (!ts.isVariableDeclaration(variable) || enclosingFn(variable))
    return undefined;
  const init = variable.initializer && unwrap(variable.initializer);
  if (!init || !ts.isCallExpression(init)) return undefined;
  const name = libCallee(init);
  return name && SERVICE_FACTORIES.test(name) ? variable : undefined;
}
const bindingKey = (element) =>
  (element.propertyName ?? element.name).getText();

const providerSites = new Map(); // VariableDeclaration du service -> appels provideX
function collectProviders() {
  for (const file of appFiles) {
    const visit = (n) => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
        const declaration = declOf(symbolOf(n.expression));
        const service = serviceDeclarationOf(declaration);
        if (service && /^provide/.test(bindingKey(declaration))) {
          if (!providerSites.has(service)) providerSites.set(service, []);
          providerSites.get(service).push(n);
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(program.getSourceFile(file));
  }
}

const serviceInfo = new Map();
function providedService(service) {
  if (serviceInfo.has(service)) return serviceInfo.get(service);
  const info = { classe: 'A', fourniParComposant: false, sites: [] };
  serviceInfo.set(service, info);
  for (const call of providerSites.get(service) ?? []) {
    let provider; // rappel de withProviders / withDynamicProviders englobant
    for (let p = call.parent; p; p = p.parent) {
      if (
        isFn(p) &&
        ts.isCallExpression(p.parent) &&
        ['withProviders', 'withDynamicProviders'].includes(libCallee(p.parent))
      ) {
        provider = p;
        break;
      }
    }
    if (provider) info.fourniParComposant = true;
    let classe = 'A';
    for (const argument of call.arguments) {
      for (const capture of rawCaptures(argument, argument)) {
        const fn = enclosingFn(capture.declaration);
        if (!fn) continue;
        if (provider && fn === provider) {
          const entry = classifyEntry(capture, fn);
          classe = worstClass(classe, entry.classe === 'B' ? 'B' : 'C');
        } else classe = 'C';
      }
    }
    info.sites.push(`${where(call)} ${classe}`);
    info.classe = worstClass(info.classe, classe);
  }
  return info;
}

// ---------------------------------------------------------------- captures
const ORDER = { A: 0, B: 1, indetermine: 2, C: 3 };
const worstClass = (a, b) => (ORDER[a] >= ORDER[b] ? a : b);
const CAUSES = [
  'ligne-de-liste',
  'etat-local',
  'fonction-locale',
  'entree-non-serialisable',
  'contenu-projete',
  'valeur-de-branche',
  'parametre-de-gabarit',
  'iteration-statique',
  'service-fourni-avec-capture',
  'reference-element',
  'autre',
];

function isReference(id) {
  const p = id.parent;
  if (ts.isPropertyAccessExpression(p) && p.name === id) return false;
  if (ts.isQualifiedName(p)) return false;
  if (ts.isShorthandPropertyAssignment(p)) return true;
  if (
    (ts.isPropertyAssignment(p) ||
      ts.isMethodDeclaration(p) ||
      ts.isPropertyDeclaration(p) ||
      ts.isGetAccessorDeclaration(p)) &&
    p.name === id
  )
    return false;
  if (ts.isBindingElement(p) && (p.propertyName === id || p.name === id))
    return false;
  if (
    (ts.isVariableDeclaration(p) ||
      ts.isParameter(p) ||
      ts.isFunctionDeclaration(p) ||
      ts.isFunctionExpression(p)) &&
    p.name === id
  )
    return false;
  if (ts.isLabeledStatement(p) || ts.isBreakOrContinueStatement(p))
    return false;
  if (ts.isMetaProperty(p)) return false;
  return true;
}

/** Références de `root` dont la déclaration est hors de `unit`. */
function rawCaptures(root, unit, keep = () => false) {
  const found = [];
  const visit = (n) => {
    if (ts.isTypeNode(n) && !ts.isExpressionWithTypeArguments(n)) return;
    if (ts.isIdentifier(n) && isReference(n) && n.text !== 'undefined') {
      const symbol = symbolOf(n);
      const declaration = declOf(symbol);
      const inside =
        declaration &&
        declaration.getSourceFile() === unit.getSourceFile() &&
        declaration.pos >= unit.pos &&
        declaration.end <= unit.end;
      if (!inside || keep(declaration))
        found.push({ id: n, name: n.text, symbol, declaration });
    }
    ts.forEachChild(n, visit);
  };
  visit(root);
  return found;
}

function roleOfFunction(fn) {
  const parent = fn.parent;
  if (ts.isCallExpression(parent)) {
    const name = libCallee(parent);
    if (name === 'craftComponent' && parent.arguments[1] === fn)
      return 'gabarit';
    if (name === 'withProviders' || name === 'withDynamicProviders')
      return 'providers';
    if (
      ts.isPropertyAccessExpression(parent.expression) &&
      parent.expression.name.text === 'map'
    )
      return 'map';
  }
  // argument (éventuellement rangé dans un littéral d'objet) d'une structure
  let child = fn;
  let p = parent;
  while (
    p &&
    (ts.isPropertyAssignment(p) ||
      ts.isObjectLiteralExpression(p) ||
      ts.isMethodDeclaration(p))
  ) {
    child = p;
    p = p.parent;
  }
  if (ts.isMethodDeclaration(fn)) {
    p = fn;
    while (
      p &&
      (ts.isMethodDeclaration(p) ||
        ts.isObjectLiteralExpression(p) ||
        ts.isPropertyAssignment(p))
    )
      p = p.parent;
  }
  if (p && ts.isCallExpression(p)) {
    const name = libCallee(p);
    if (name === 'forNode') return 'ligne';
    if (
      ['ifNode', 'matchNode', 'asyncStateNode', 'fieldErrorNode'].includes(name)
    )
      return 'branche';
  }
  if (!enclosingFn(fn)) return 'module';
  return 'autre';
}

/** Entrée (paramètre du gabarit ou de withProviders) lue par une capture. */
function classifyEntry(capture, fn) {
  const parameter = fn.parameters[0];
  const parameterType = checker.getTypeAtLocation(parameter);
  let names;
  const declaration = capture.declaration;
  if (ts.isBindingElement(declaration)) names = [bindingKey(declaration)];
  else {
    const p = capture.id.parent;
    if (ts.isPropertyAccessExpression(p) && p.expression === capture.id)
      names = [p.name.text];
    else names = checker.getPropertiesOfType(parameterType).map((s) => s.name);
  }
  const result = { classe: 'B', causes: [], detail: [], recursif: false };
  for (const name of names) {
    const property = parameterType.getProperty(name);
    if (!property) {
      result.classe = worstClass(result.classe, 'indetermine');
      result.detail.push(`${name}: entrée introuvable`);
      continue;
    }
    const outcome = classifyProperty(property, parameter);
    result.classe = worstClass(result.classe, outcome.classe);
    if (outcome.cause) result.causes.push(outcome.cause);
    result.detail.push(`${name}: ${outcome.texte}`);
  }
  return result;
}

function classifyProperty(property, location) {
  const declaration = property.declarations?.find(
    (d) => (ts.isPropertySignature(d) || ts.isPropertyDeclaration(d)) && d.type,
  );
  let typeNode = declaration?.type;
  if (typeNode && ts.isUnionTypeNode(typeNode)) {
    const rest = typeNode.types.filter(
      (t) => t.kind !== ts.SyntaxKind.UndefinedKeyword,
    );
    if (rest.length === 1) typeNode = rest[0];
  }
  const named =
    typeNode && ts.isTypeReferenceNode(typeNode)
      ? typeNode.typeName.getText()
      : undefined;
  let type = checker.getNonNullableType(
    checker.getTypeOfSymbolAtLocation(property, location),
  );
  const alias = named ?? type.aliasSymbol?.name;
  const texte = typeNode?.getText() ?? checker.typeToString(type);
  if (alias === 'ContentSlot' || alias === 'RequiredContent')
    return { classe: 'C', cause: 'contenu-projete', texte };
  if (alias === 'Output')
    return { classe: 'C', cause: 'entree-non-serialisable', texte };
  if (alias === 'Input') {
    const argument = named
      ? typeNode.typeArguments?.[0] &&
        checker.getTypeFromTypeNode(typeNode.typeArguments[0])
      : type.aliasTypeArguments?.[0];
    if (!argument) return { classe: 'indetermine', texte };
    type = argument;
  }
  const s = serialisable(type);
  if (s === 'oui') return { classe: 'B', texte };
  if (s === 'indetermine') return { classe: 'indetermine', texte };
  return { classe: 'C', cause: 'entree-non-serialisable', texte };
}

/** Type de l'élément lu par un paramètre de ligne (`() => Generator<_, T>` -> T). */
function lineElementSerialisable(declaration) {
  let type = checker.getTypeAtLocation(declaration.name);
  const signature = type.getCallSignatures()[0];
  if (signature) {
    const returned = signature.getReturnType();
    if (returned.getSymbol()?.name === 'Generator')
      type = checker.getTypeArguments(returned)[1];
  }
  return serialisable(type) === 'oui';
}

// Suivi des fonctions et constantes de module : héritage des services.
const moduleMemo = new Map();
function moduleDependency(declaration) {
  if (moduleMemo.has(declaration)) return moduleMemo.get(declaration);
  const result = { classe: 'A', services: new Set() };
  moduleMemo.set(declaration, result);
  const service = serviceDeclarationOf(declaration);
  if (service) {
    result.services.add(service);
    result.classe = providedService(service).classe;
    return result;
  }
  if (!appSet.has(declaration.getSourceFile().fileName)) return result;
  let body;
  if (ts.isFunctionDeclaration(declaration)) body = declaration.body;
  else if (ts.isVariableDeclaration(declaration) && declaration.initializer) {
    let init = unwrap(declaration.initializer);
    while (isPipeCall(init)) init = unwrap(init.expression.expression);
    // un composant ou une fabrique de service n'est pas traversé
    if (ts.isCallExpression(init) && /^craft/.test(libCallee(init) ?? ''))
      return result;
    body = declaration.initializer;
  } else if (ts.isBindingElement(declaration)) {
    body = declaration.parent.parent.initializer;
  }
  if (!body) return result;
  for (const capture of rawCaptures(body, declaration)) {
    if (!capture.declaration || enclosingFn(capture.declaration)) continue;
    const next = moduleDependency(capture.declaration);
    result.classe = worstClass(result.classe, next.classe);
    for (const s of next.services) result.services.add(s);
  }
  return result;
}

function analyse(roots, unit, keep) {
  const captures = new Map();
  const causes = new Set();
  const services = new Set();
  let classe = 'A';
  let levable = false;
  let lineSerialisable = true;
  const note = (name, sorte, detail, level) => {
    captures.set(`${name}|${sorte}|${detail}`, { nom: name, sorte, detail });
    classe = worstClass(classe, level);
  };
  const localLevables = [];
  const handle = (capture, visited) => {
    const { declaration, name } = capture;
    if (!declaration) {
      if (name === 'arguments' || name === 'globalThis') return;
      note(name, 'introuvable', 'symbole sans déclaration', 'indetermine');
      return;
    }
    const fn = ts.isSourceFile(declaration)
      ? undefined
      : enclosingFn(declaration);
    if (!fn) {
      const dependency = moduleDependency(declaration);
      for (const s of dependency.services) services.add(s);
      if (dependency.classe === 'C') {
        causes.add('service-fourni-avec-capture');
        note(name, 'service', 'configuré par une entrée non sérialisable', 'C');
      } else if (dependency.classe === 'B')
        note(name, 'service', 'configuré par une entrée sérialisable', 'B');
      else if (dependency.services.size) note(name, 'service', 'module', 'A');
      else note(name, 'module', 'module', 'A');
      return;
    }
    const role = roleOfFunction(fn);
    let parameter = declaration;
    while (ts.isBindingElement(parameter)) parameter = parameter.parent.parent;
    if (ts.isParameter(parameter) && parameter.parent === fn) {
      if (role === 'gabarit' || role === 'providers') {
        const entry = classifyEntry(capture, fn);
        for (const c of entry.causes) causes.add(c);
        note(name, 'entree', entry.detail.join(', '), entry.classe);
      } else {
        const cause =
          {
            ligne: 'ligne-de-liste',
            branche: 'valeur-de-branche',
            module: 'parametre-de-gabarit',
            map: 'iteration-statique',
          }[role] ?? 'autre';
        causes.add(cause);
        if (cause === 'ligne-de-liste')
          lineSerialisable &&= lineElementSerialisable(declaration);
        note(name, 'parametre', cause, 'C');
      }
      return;
    }
    // variable ou fonction locale : toujours C
    const init =
      ts.isVariableDeclaration(declaration) && declaration.initializer
        ? unwrap(declaration.initializer)
        : undefined;
    const isFunction =
      ts.isFunctionDeclaration(declaration) ||
      (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init)));
    const typeName = checker.getTypeAtLocation(capture.id).getSymbol()?.name;
    let cause = isFunction ? 'fonction-locale' : 'etat-local';
    if (/^(HTML|SVG)\w*Element$|^CraftRef$/.test(typeName ?? ''))
      cause = 'reference-element';
    else if (role === 'ligne') {
      cause = 'ligne-de-liste';
      lineSerialisable = false;
    }
    causes.add(cause);
    note(name, 'locale', cause, 'C');
    // suivre la locale pour donner la cause réelle
    if (visited.has(declaration)) return;
    visited.add(declaration);
    const body = isFunction
      ? (declaration.body ?? init.body)
      : declaration.initializer;
    let container = declaration;
    while (ts.isBindingElement(container)) container = container.parent.parent;
    const source = body ?? container.initializer;
    if (!source) return;
    let hasYield = false;
    const findYield = (n) => {
      if (ts.isYieldExpression(n)) hasYield = true;
      ts.forEachChild(n, findYield);
    };
    findYield(source);
    const inner = rawCaptures(source, container);
    let simple = true;
    for (const next of inner) {
      if (next.declaration && enclosingFn(next.declaration)) {
        const before = classe;
        handle(next, visited);
        const p = next.declaration;
        const f = enclosingFn(p);
        const isEntry =
          ts.isParameter(p) || ts.isBindingElement(p)
            ? ['gabarit', 'providers'].includes(roleOfFunction(f)) &&
              classifyEntry(next, f).classe === 'B'
            : false;
        if (!isEntry) simple = false;
        classe = worstClass(before, classe);
      } else if (next.declaration) {
        const dependency = moduleDependency(next.declaration);
        for (const s of dependency.services) services.add(s);
        if (dependency.classe === 'C') simple = false;
      } else simple = false;
    }
    const constant =
      ts.isFunctionDeclaration(declaration) ||
      !!(ts.getCombinedNodeFlags(container) & ts.NodeFlags.Const);
    localLevables.push(constant && !hasYield && simple);
  };
  for (const root of roots)
    for (const capture of rawCaptures(root, unit, keep))
      handle(capture, new Set());
  const ordered = CAUSES.filter((c) => causes.has(c));
  levable =
    localLevables.length > 0 &&
    localLevables.every(Boolean) &&
    ordered.every((c) => c === 'etat-local' || c === 'fonction-locale');
  return {
    classe,
    captures: [...captures.values()].sort((a, b) =>
      `${a.nom}${a.detail}` < `${b.nom}${b.detail}` ? -1 : 1,
    ),
    causes: ordered,
    causePrincipale: ordered[0] ?? null,
    levable,
    services,
    lineSerialisable:
      ordered.length === 1 &&
      ordered[0] === 'ligne-de-liste' &&
      lineSerialisable,
  };
}

// ----------------------------------------------------------------- unités
function eventNames() {
  const file = program
    .getSourceFiles()
    .find((f) =>
      f.fileName.endsWith('libs/component/src/lib/render/host-properties.ts'),
    );
  if (!file) throw new Error('host-properties.ts introuvable');
  const names = new Set();
  const lists = new Map();
  const visit = (n) => {
    if (ts.isVariableDeclaration(n) && n.initializer)
      lists.set(n.name.getText(), n.initializer);
    ts.forEachChild(n, visit);
  };
  visit(file);
  const collect = (n) => {
    if (ts.isStringLiteral(n)) names.add(n.text);
    else if (ts.isIdentifier(n) && lists.has(n.text))
      collect(lists.get(n.text));
    else ts.forEachChild(n, collect);
  };
  collect(lists.get('ELEMENT_EVENT_NAMES'));
  return names;
}
const EVENTS = eventNames();
if (!EVENTS.has('click') || !EVENTS.has('focusin'))
  throw new Error('liste des événements non lue');

const units = new Map();
const horsComptage = [];
const zonesAveugles = [];
const lineParameters = (node) => {
  const lists = [];
  for (let p = node.parent; p; p = p.parent)
    if (isFn(p) && roleOfFunction(p) === 'ligne') lists.push(p);
  return lists;
};
const componentOf = (node) => {
  for (let p = node; p; p = p.parent) {
    if (ts.isCallExpression(p) && libCallee(p) === 'craftComponent')
      return p.arguments[0]?.text ?? null;
    if (ts.isCallExpression(p) && isPipeCall(p)) {
      let base = p;
      while (isPipeCall(base)) base = unwrap(base.expression.expression);
      if (ts.isCallExpression(base) && libCallee(base) === 'craftComponent')
        return base.arguments[0]?.text ?? null;
    }
    if (ts.isVariableDeclaration(p) && !enclosingFn(p)) return p.name.getText();
    if (ts.isFunctionDeclaration(p) && !enclosingFn(p))
      return p.name?.text ?? null;
  }
  return null;
};

function addUnit(genre, pos, node, roots, extra = {}) {
  const at = position(node);
  const id = `${at.fichier}:${at.ligne}:${at.colonne}:${pos}${extra.cle ? `:${extra.cle}` : ''}`;
  if (units.has(id)) return;
  const result = analyse(roots ?? [node], extra.unit ?? node, extra.keep);
  if (extra.indetermine) {
    result.classe = worstClass(result.classe, 'indetermine');
    result.captures.push({
      nom: '(valeur)',
      sorte: 'type',
      detail: extra.indetermine,
    });
  }
  const lines = lineParameters(node);
  units.set(id, {
    id,
    genre,
    position: pos,
    ...at,
    composant: componentOf(node),
    classe: result.classe,
    captures: result.captures,
    causes: result.causes,
    causePrincipale: result.causePrincipale,
    levable: result.levable,
    dansLigne: lines.length > 0,
    ...(extra.sourceStatique !== undefined
      ? { sourceStatique: extra.sourceStatique }
      : {}),
    extrait: (node.parent && ts.isPropertyAssignment(node.parent)
      ? node.parent
      : node
    )
      .getText()
      .replace(/\s+/g, ' ')
      .slice(0, 240),
    fourniParComposant: [...result.services].some(
      (s) => providedService(s).fourniParComposant,
    ),
    ligneSerialisable: result.lineSerialisable,
  });
}

const blind = (node, raison) =>
  zonesAveugles.push({
    id: where(node),
    raison,
    extrait: node.getText().replace(/\s+/g, ' ').slice(0, 120),
  });

/** Enfants d'un élément, ou valeurs rendues par un rappel de rendu. */
function childLeaves(expression) {
  const e = unwrap(expression);
  if (ts.isArrayLiteralExpression(e)) {
    e.elements.forEach(childLeaves);
    return;
  }
  if (ts.isSpreadElement(e)) {
    const inner = unwrap(e.expression);
    if (ts.isArrayLiteralExpression(inner) || ts.isConditionalExpression(inner))
      return childLeaves(inner);
    const type = checker.getTypeAtLocation(inner);
    const element = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
    if (!element || isAnyish(element))
      return blind(e, 'enfants étalés de type inconnu');
    if (isCallableType(element))
      return addUnit('liaison', 'texte', inner, [inner]);
    return;
  }
  if (ts.isConditionalExpression(e)) {
    childLeaves(e.whenTrue);
    childLeaves(e.whenFalse);
    return;
  }
  if (ts.isBinaryExpression(e)) {
    const op = e.operatorToken.kind;
    if (
      op === ts.SyntaxKind.AmpersandAmpersandToken ||
      op === ts.SyntaxKind.BarBarToken ||
      op === ts.SyntaxKind.QuestionQuestionToken
    ) {
      if (op !== ts.SyntaxKind.AmpersandAmpersandToken) childLeaves(e.left);
      childLeaves(e.right);
      return;
    }
  }
  if (ts.isStringLiteralLike(e) || ts.isNumericLiteral(e)) return;
  const type = checker.getTypeAtLocation(e);
  if (isCallableType(type)) return addUnit('liaison', 'texte', e, [e]);
  if (ts.isCallExpression(e) && nodeKinds(type).size) return;
  if (isAnyish(type))
    return addUnit('liaison', 'texte', e, [e], {
      indetermine: 'enfant de type any ou unknown',
    });
  if (type.flags & ts.TypeFlags.Never) return blind(e, 'enfant de type never');
  const element = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
  if (element && !(type.flags & ts.TypeFlags.StringLike)) {
    if (isCallableType(element)) return addUnit('liaison', 'texte', e, [e]);
    if (isAnyish(element)) return blind(e, 'tableau d’enfants de type inconnu');
  }
}

function returnsOf(fn) {
  if (!fn.body) return [];
  if (!ts.isBlock(fn.body)) return [fn.body];
  const out = [];
  const visit = (n) => {
    if (ts.isFunctionLike(n)) return;
    if (ts.isReturnStatement(n) && n.expression) out.push(n.expression);
    ts.forEachChild(n, visit);
  };
  ts.forEachChild(fn.body, visit);
  return out;
}

function containsCallable(expression) {
  const e = unwrap(expression);
  if (ts.isArrayLiteralExpression(e)) return e.elements.some(containsCallable);
  if (ts.isObjectLiteralExpression(e))
    return e.properties.some((p) =>
      ts.isPropertyAssignment(p)
        ? containsCallable(p.initializer)
        : ts.isShorthandPropertyAssignment(p)
          ? isCallableType(checker.getTypeAtLocation(p.name))
          : ts.isSpreadAssignment(p)
            ? containsCallable(p.expression)
            : true,
    );
  if (ts.isConditionalExpression(e))
    return containsCallable(e.whenTrue) || containsCallable(e.whenFalse);
  if (ts.isSpreadElement(e)) return containsCallable(e.expression);
  const walk = (type, depth) => {
    if (type.flags & (ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike))
      return false;
    if (type.isUnion()) return type.types.some((t) => walk(t, depth));
    if (isCallableType(type)) return true;
    if (depth > 3 || !(type.flags & ts.TypeFlags.Object)) return false;
    const element = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
    if (element) return walk(element, depth + 1);
    return checker
      .getPropertiesOfType(type)
      .some((p) => walk(checker.getTypeOfSymbol(p), depth + 1));
  };
  return walk(checker.getTypeAtLocation(e), 0);
}

const isEventKey = (key) => EVENTS.has(key) || /^on[A-Z]/.test(key);

/** Propriétés d'un objet de propriétés, étalements compris. */
function properties(expression, visit) {
  const e = unwrap(expression);
  if (ts.isObjectLiteralExpression(e)) {
    for (const property of e.properties) {
      if (ts.isSpreadAssignment(property)) {
        properties(property.expression, visit);
        continue;
      }
      const name = property.name;
      const key =
        ts.isIdentifier(name) || ts.isStringLiteralLike(name)
          ? name.text
          : undefined;
      if (key === undefined) {
        blind(property, 'clé de propriété calculée');
        continue;
      }
      if (ts.isPropertyAssignment(property))
        visit(key, property.initializer, property.initializer);
      else if (ts.isShorthandPropertyAssignment(property))
        visit(key, property.name, property);
      else visit(key, property, property);
    }
    return;
  }
  if (ts.isConditionalExpression(e)) {
    properties(e.whenTrue, visit);
    properties(e.whenFalse, visit);
    return;
  }
  const type = checker.getTypeAtLocation(e);
  if (isAnyish(type)) return blind(e, 'propriétés étalées de type inconnu');
  for (const symbol of checker.getPropertiesOfType(type)) {
    const propertyType = checker.getTypeOfSymbolAtLocation(symbol, e);
    visit(symbol.name, e, e, propertyType);
  }
}

const valueType = (value, known) =>
  known ??
  (ts.isMethodDeclaration(value)
    ? undefined
    : checker.getTypeAtLocation(value));
const isCallableValue = (value, known) =>
  ts.isMethodDeclaration(value) || isCallableType(valueType(value, known));

function elementProperty(key, value, node, known) {
  const extra = known ? { cle: key } : {};
  if (key === 'attrs' && !known) return properties(value, elementProperty);
  if (['directives', 'labelledBy', 'asyncTiming', 'key'].includes(key)) return;
  if (key === 'class' || key === 'style') {
    const has = known ? isCallableType(known) : containsCallable(value);
    if (has)
      addUnit(
        'liaison',
        key === 'class' ? 'classe' : 'style',
        node,
        [value],
        extra,
      );
    return;
  }
  const type = valueType(value, known);
  if (type && isAnyish(type)) {
    addUnit(
      isEventKey(key) ? 'gestionnaire' : 'liaison',
      isEventKey(key) ? `evenement:${key}` : 'attribut',
      node,
      [value],
      { ...extra, indetermine: `propriété ${key} de type any ou unknown` },
    );
    return;
  }
  if (!isCallableValue(value, known)) return;
  if (isEventKey(key))
    addUnit('gestionnaire', `evenement:${key}`, node, [value], extra);
  else addUnit('liaison', 'attribut', node, [value], extra);
}

function isPropsArgument(argument) {
  const e = unwrap(argument);
  if (ts.isObjectLiteralExpression(e)) return true;
  if (ts.isArrayLiteralExpression(e) || ts.isSpreadElement(e)) return false;
  const type = checker.getTypeAtLocation(e);
  return (
    !!(type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) &&
    !isCallableType(type) &&
    !nodeKinds(type).size &&
    !checker.getIndexTypeOfType(type, ts.IndexKind.Number)
  );
}

function elementCall(call) {
  const args = [...call.arguments];
  if (libCallee(call) === 'h') args.shift();
  let seenProps = false;
  for (const argument of args) {
    if (!seenProps && isPropsArgument(argument)) {
      seenProps = true;
      properties(argument, elementProperty);
    } else childLeaves(argument);
  }
}

function declaredInputs(call) {
  const id = rootIdentifier(call.expression);
  let declaration = id && declOf(symbolOf(id));
  if (!declaration || !ts.isVariableDeclaration(declaration)) return undefined;
  let init = declaration.initializer && unwrap(declaration.initializer);
  while (init && isPipeCall(init)) init = unwrap(init.expression.expression);
  if (
    !init ||
    !ts.isCallExpression(init) ||
    libCallee(init) !== 'craftComponent'
  )
    return undefined;
  const parameter = init.arguments[1]?.parameters?.[0];
  if (!parameter) return new Set();
  return new Set(
    checker
      .getPropertiesOfType(checker.getTypeAtLocation(parameter))
      .map((s) => s.name),
  );
}

const externalComponents = new Map(); // fichier -> noms
function componentCall(call) {
  const id = rootIdentifier(call.expression);
  const declaration = id && declOf(symbolOf(id));
  const file = rel(call.getSourceFile().fileName);
  if (declaration && !appSet.has(declaration.getSourceFile().fileName)) {
    if (!externalComponents.has(file)) externalComponents.set(file, new Set());
    externalComponents.get(file).add(id.text);
  }
  if (!call.arguments[0]) return;
  const inputs = declaredInputs(call);
  properties(call.arguments[0], (key, value, node, known) => {
    if (!isCallableValue(value, known)) return;
    const extra = known ? { cle: key } : {};
    if (inputs?.has(key))
      return addUnit('passage', `passage:${key}`, node, [value], extra);
    if (key === 'class' || key === 'style')
      return addUnit(
        'liaison',
        key === 'class' ? 'classe' : 'style',
        node,
        [value],
        extra,
      );
    if (/^(data|aria)-/.test(key))
      return addUnit('liaison', 'attribut', node, [value], extra);
    // composant externe : entrées non lisibles ici, `press` etc. sont des entrées
    if (inputs && isEventKey(key))
      return addUnit('gestionnaire', `evenement:${key}`, node, [value], extra);
    addUnit('passage', `passage:${key}`, node, [value], extra);
  });
}

const STRUCTURES = new Set([
  'forNode',
  'ifNode',
  'matchNode',
  'asyncStateNode',
  'fieldErrorNode',
  'renderContent',
  'renderTemplate',
  'portalNode',
  'withDynamicProviders',
]);
function structureCall(call, name) {
  const args = [...call.arguments];
  let source = args[0];
  if (args.length > 1 && source && ts.isStringLiteralLike(source))
    source = args[1];
  const sourceStatique =
    ['forNode', 'ifNode', 'matchNode'].includes(name) && source
      ? !isCallableType(checker.getTypeAtLocation(source))
      : undefined;
  // les entrées du rappel de withDynamicProviders sont des captures de l'unité
  const keep =
    name === 'withDynamicProviders'
      ? (d) => ts.isParameter(d) && d.parent === call.arguments[0]
      : undefined;
  addUnit('liaison', 'structure', call, [call], { sourceStatique, keep });
  // valeurs rendues directement par les rappels de rendu
  if (
    ![
      'forNode',
      'ifNode',
      'matchNode',
      'asyncStateNode',
      'fieldErrorNode',
    ].includes(name)
  )
    return;
  const renderers = [];
  const gather = (e) => {
    if (ts.isArrowFunction(e) || ts.isFunctionExpression(e)) renderers.push(e);
    else if (ts.isObjectLiteralExpression(e))
      for (const p of e.properties) {
        if (p.name?.getText() === 'track') continue;
        if (ts.isPropertyAssignment(p)) gather(p.initializer);
        else if (ts.isMethodDeclaration(p)) renderers.push(p);
      }
  };
  args.slice(args.indexOf(source) + 1).forEach(gather);
  for (const fn of renderers) returnsOf(fn).forEach(childLeaves);
}

const HORS = new Set([
  'pendingNode',
  'catchNode',
  'catchTag',
  'deferNode',
  'scheduleFor',
  'track',
  'on$',
]);

function visit(node) {
  if (ts.isCallExpression(node) && !isPipeCall(node)) {
    const name = libCallee(node);
    if (name && HORS.has(name))
      horsComptage.push({ id: where(node), quoi: name });
    if (name && STRUCTURES.has(name)) structureCall(node, name);
    else if (name === 'CraftRouterLink' || name === 'CraftFieldDirective') {
      const argument = node.arguments[0];
      if (argument && isCallableType(checker.getTypeAtLocation(argument)))
        addUnit('liaison', 'directive', argument, [argument]);
      else if (name === 'CraftFieldDirective')
        blind(node, 'CraftFieldDirective à argument non appelable');
      else if (argument && containsCallable(argument))
        blind(node, 'CraftRouterLink avec appelable imbriqué');
    } else if (name === 'eventAction') {
      properties(node.arguments[0], (event, value) => {
        properties(value, (key, action, actionNode) => {
          if (key === 'action')
            addUnit('gestionnaire', `evenement:${event}`, actionNode, [action]);
        });
      });
    } else if (name === 'content' && isFn(node.arguments[0])) {
      returnsOf(node.arguments[0]).forEach(childLeaves);
    } else if (name === 'craftComponent' || name === 'craftTemplate') {
      const template = node.arguments[name === 'craftComponent' ? 1 : 0];
      if (isFn(template)) returnsOf(template).forEach(childLeaves);
    } else {
      const kinds = nodeKinds(checker.getTypeAtLocation(node));
      if (kinds.has('component')) componentCall(node);
      else if (
        ['element', 'heading', 'heading-section'].some((k) => kinds.has(k))
      ) {
        if (libCallee(node, ['component']) && ts.isIdentifier(node.expression))
          elementCall(node);
        else {
          // fonction auxiliaire : valeurs appelables sans position reconnue
          const look = (e) => {
            const x = unwrap(e);
            if (ts.isArrayLiteralExpression(x)) return x.elements.forEach(look);
            if (ts.isSpreadElement(x)) return;
            if (isCallableType(checker.getTypeAtLocation(x)))
              blind(x, 'appelable passé à une fonction auxiliaire');
          };
          node.arguments.forEach(look);
        }
      }
    }
  }
  // nœuds écrits à la main en littéral d'objet (`{ kind: 'element', ... }`)
  if (ts.isObjectLiteralExpression(node)) {
    const member = (name) =>
      node.properties.find((p) => p.name?.getText() === name)?.initializer;
    const kind = member('kind');
    if (
      kind &&
      ts.isStringLiteral(kind) &&
      ['element', 'heading', 'heading-section'].includes(kind.text)
    ) {
      if (member('props')) properties(member('props'), elementProperty);
      if (member('children')) childLeaves(member('children'));
    }
  }
  if (ts.isPropertyAssignment(node) && node.name.getText() === 'track')
    horsComptage.push({ id: where(node), quoi: 'track' });
  ts.forEachChild(node, visit);
}

collectProviders();
for (const file of appFiles) visit(program.getSourceFile(file));

const compare = (a, b) =>
  a.fichier < b.fichier
    ? -1
    : a.fichier > b.fichier
      ? 1
      : a.ligne - b.ligne || a.colonne - b.colonne || (a.id < b.id ? -1 : 1);
const all = [...units.values()].sort(compare);

// ------------------------------------------------------------------ routes
const source = (file) => program.getSourceFile(file);
const resolveModule = (specifier, from) => {
  const resolved = ts.resolveModuleName(
    specifier,
    from,
    program.getCompilerOptions(),
    ts.sys,
  ).resolvedModule?.resolvedFileName;
  return resolved && appSet.has(path.resolve(resolved))
    ? path.resolve(resolved)
    : undefined;
};
function dynamicImports(node) {
  const out = [];
  const walk = (n) => {
    if (ts.isTypeNode(n)) return;
    if (
      ts.isCallExpression(n) &&
      n.expression.kind === ts.SyntaxKind.ImportKeyword
    )
      out.push(n.arguments[0].text);
    ts.forEachChild(n, walk);
  };
  walk(node);
  return out;
}

const routeDeclarations = [];
function readRoutes(file, prefix, inheritedRoots) {
  let found = false;
  const walk = (n) => {
    if (ts.isCallExpression(n) && libCallee(n) === 'craftRoutes') {
      found = true;
      for (const element of n.arguments[1].elements)
        readRoute(element, file, prefix, inheritedRoots);
      return;
    }
    ts.forEachChild(n, walk);
  };
  walk(source(file));
  if (!found) throw new Error(`craftRoutes introuvable : ${rel(file)}`);
}
function readRoute(element, file, prefix, inheritedRoots) {
  let e = unwrap(element);
  while (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression))
    e = unwrap(e.expression.expression);
  let segment;
  let object;
  if (ts.isCallExpression(e) && libCallee(e) === 'craftRoute') {
    segment = e.arguments[0].text;
    object = e.arguments[1];
  } else if (ts.isObjectLiteralExpression(e)) {
    object = e;
    segment = object.properties.find((p) => p.name?.getText() === 'path')
      ?.initializer.text;
  }
  if (segment === undefined || !object)
    throw new Error(`forme de route non reconnue : ${where(element)}`);
  const full = [prefix, segment].filter(Boolean).join('/');
  const roots = new Set(inheritedRoots);
  const children = object.properties.find(
    (p) => p.name?.getText() === 'loadChildren',
  );
  const childImports = children ? dynamicImports(children) : [];
  for (const specifier of dynamicImports(element)) {
    if (childImports.includes(specifier)) continue;
    const target = resolveModule(specifier, file);
    if (target) roots.add(target);
  }
  const named = (n) => {
    if (ts.isTypeNode(n)) return;
    if (ts.isIdentifier(n) && isReference(n)) {
      const local = checker.getSymbolAtLocation(n);
      if (local && local.flags & ts.SymbolFlags.Alias) {
        const target = declOf(resolveSymbol(local))?.getSourceFile().fileName;
        if (target && appSet.has(target)) roots.add(target);
      }
    }
    ts.forEachChild(n, named);
  };
  named(element);
  if (children) {
    for (const specifier of childImports)
      readRoutes(resolveModule(specifier, file), full, roots);
  } else routeDeclarations.push({ chemin: full, racines: roots });
}
readRoutes(path.join(APP, 'app.routes.ts'), '', new Set());

const barriers = /(\.routes\.ts|\/app\.ts|\/app\.config\.ts)$/;
const importsMemo = new Map();
function importsOf(file) {
  if (importsMemo.has(file)) return importsMemo.get(file);
  const out = new Set();
  const sourceFile = source(file);
  for (const statement of sourceFile.statements) {
    if (
      !(
        ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)
      ) ||
      !statement.moduleSpecifier
    )
      continue;
    const clause = statement.importClause;
    if (statement.isTypeOnly || clause?.isTypeOnly) continue;
    const bindings = clause?.namedBindings ?? statement.exportClause;
    if (
      bindings &&
      !clause?.name &&
      (ts.isNamedImports(bindings) || ts.isNamedExports(bindings)) &&
      bindings.elements.length &&
      bindings.elements.every((el) => el.isTypeOnly)
    )
      continue;
    const target = resolveModule(statement.moduleSpecifier.text, file);
    if (target) out.add(target);
  }
  for (const specifier of dynamicImports(sourceFile)) {
    const target = resolveModule(specifier, file);
    if (target) out.add(target);
  }
  importsMemo.set(file, out);
  return out;
}
const barrierHits = new Set();
function closure(roots) {
  const seen = new Set();
  const queue = [...roots];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    for (const next of importsOf(file)) {
      if (barriers.test(next)) barrierHits.add(`${rel(file)} -> ${rel(next)}`);
      else queue.push(next);
    }
  }
  return new Set([...seen].map(rel).sort());
}

const routes = routeDeclarations.map((r) => ({
  chemin: r.chemin,
  fichiers: closure(r.racines),
}));
const inRoutes = new Set(routes.flatMap((r) => [...r.fichiers]));
const shellRoots = [
  'app.ts',
  'my-global-error-screen.ts',
  'my-route-load-error-screen.ts',
].map((f) => path.join(APP, f));
const shell = new Set([...closure(shellRoots)].filter((f) => !inRoutes.has(f)));
const groupOf = (file) =>
  inRoutes.has(file) ? 'routes' : shell.has(file) ? 'coquille' : 'horsRoute';

// Recoupement avec le type DemoRoutePath
const declaredPaths = [];
ts.forEachChild(source(path.join(APP, 'app.routes.ts')), (n) => {
  if (ts.isTypeAliasDeclaration(n) && n.name.text === 'DemoRoutePath')
    for (const t of n.type.types) declaredPaths.push(t.literal.text);
});
const found = new Set(routes.map((r) => r.chemin));
const recoupement = {
  declares: declaredPaths.length,
  trouves: routes.length,
  declaresNonTrouves: declaredPaths.filter((p) => !found.has(p)).sort(),
  trouvesNonDeclares: [...found]
    .filter((p) => !declaredPaths.includes(p))
    .sort(),
};

// ------------------------------------------------------------------ comptes
const extractible = (c) => c === 'A' || c === 'B';
function count(list, classOf = (u) => u.classe) {
  const out = { total: list.length, A: 0, B: 0, C: 0, indetermine: 0 };
  for (const u of list) out[classOf(u)] += 1;
  out.extractible = out.A + out.B;
  out.ratio = out.total
    ? Number((out.extractible / out.total).toFixed(4))
    : null;
  return out;
}
const liaisons = all.filter((u) => u.genre === 'liaison');
const gestionnaires = all.filter((u) => u.genre === 'gestionnaire');
const passages = all.filter((u) => u.genre === 'passage');

function verdict({
  classOf = (u) => u.classe,
  passagesCompris = false,
  coquille = false,
  sansVides = false,
} = {}) {
  const l = count(
    passagesCompris ? [...liaisons, ...passages] : liaisons,
    classOf,
  );
  const g = count(gestionnaires, classOf);
  const counted = all.filter((u) => passagesCompris || u.genre !== 'passage');
  let total = 0;
  let ok = 0;
  for (const route of routes) {
    const mine = counted.filter(
      (u) =>
        route.fichiers.has(u.fichier) || (coquille && shell.has(u.fichier)),
    );
    if (sansVides && !mine.length) continue;
    total += 1;
    if (mine.every((u) => extractible(classOf(u)))) ok += 1;
  }
  const abandons = [];
  if (l.extractible * 10 < l.total * 6) abandons.push('liaisons');
  if (g.extractible * 2 < g.total) abandons.push('gestionnaires');
  if (ok * 2 < total) abandons.push('routes');
  return {
    liaisons: { extractible: l.extractible, total: l.total, ratio: l.ratio },
    gestionnaires: {
      extractible: g.extractible,
      total: g.total,
      ratio: g.ratio,
    },
    routes: { extractibles: ok, total, ratio: Number((ok / total).toFixed(4)) },
    seuilsManques: abandons,
    decision: abandons.length ? 'abandon' : 'passe',
  };
}

const principal = verdict();
const routeList = routes.map((route) => {
  const mine = all.filter(
    (u) => u.genre !== 'passage' && route.fichiers.has(u.fichier),
  );
  const blocking = mine.filter((u) => !extractible(u.classe));
  const l = mine.filter((u) => u.genre === 'liaison');
  const g = mine.filter((u) => u.genre === 'gestionnaire');
  const externes = new Set();
  for (const file of route.fichiers) {
    for (const name of externalComponents.get(file) ?? []) externes.add(name);
    if (/CraftRouterOutlet\(/.test(source(path.join(APP, file)).text))
      externes.add('CraftRouterOutlet');
  }
  return {
    chemin: route.chemin,
    fichiers: [...route.fichiers],
    liaisons: {
      total: l.length,
      extractibles: l.filter((u) => extractible(u.classe)).length,
    },
    gestionnaires: {
      total: g.length,
      extractibles: g.filter((u) => extractible(u.classe)).length,
    },
    extractible: blocking.length === 0,
    vide: mine.length === 0,
    bloquants: blocking.map((u) => u.id),
    composantsExternes: [...externes].sort(),
  };
});

const causesC = CAUSES.map((cause) => {
  const of = (list) => list.filter((u) => u.causes.includes(cause));
  const main = (list) => list.filter((u) => u.causePrincipale === cause);
  return {
    cause,
    liaisons: of(liaisons).length,
    gestionnaires: of(gestionnaires).length,
    liaisonsPrincipale: main(liaisons).length,
    gestionnairesPrincipale: main(gestionnaires).length,
    levables: of([...liaisons, ...gestionnaires]).filter((u) => u.levable)
      .length,
  };
})
  .filter((c) => c.liaisons + c.gestionnaires > 0)
  .sort(
    (a, b) =>
      b.liaisons + b.gestionnaires - (a.liaisons + a.gestionnaires) ||
      (a.cause < b.cause ? -1 : 1),
  );

const parPosition = {};
for (const u of all) {
  const key =
    u.genre === 'gestionnaire'
      ? 'gestionnaire'
      : u.genre === 'passage'
        ? 'passage'
        : u.position;
  (parPosition[key] ??= []).push(u);
}
for (const key of Object.keys(parPosition))
  parPosition[key] = count(parPosition[key]);
const parFichier = {};
for (const file of [...new Set(all.map((u) => u.fichier))]) {
  const mine = all.filter((u) => u.fichier === file);
  parFichier[file] = {
    groupe: groupOf(file),
    liaisons: count(mine.filter((u) => u.genre === 'liaison')),
    gestionnaires: count(mine.filter((u) => u.genre === 'gestionnaire')),
    passages: count(mine.filter((u) => u.genre === 'passage')),
  };
}

// ------------------------------------------------------------- échantillon
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = mulberry32(GRAINE);
function draw(list, size) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  const chosen = new Set(copy.slice(0, size));
  return list.filter((x) => chosen.has(x));
}
const sampleL = draw(liaisons, 50);
const sampleG = draw(gestionnaires, 50);
const filesToCheck = draw(
  appFiles
    .map(rel)
    .filter((f) =>
      /craftComponent\(|craftTemplate\(/.test(source(path.join(APP, f)).text),
    ),
  5,
);

if (MODE_ECHANTILLON) {
  const strip = (u) => ({
    id: u.id,
    fichier: u.fichier,
    ligne: u.ligne,
    colonne: u.colonne,
    position: u.position,
    extrait: u.extrait,
  });
  const out = path.join(ROOT, 'tmp/reprise-fine/echantillon.json');
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(
    out,
    `${JSON.stringify({ graine: GRAINE, liaisons: sampleL.map(strip), gestionnaires: sampleG.map(strip), fichiersAControlerEnEntier: filesToCheck }, null, 2)}\n`,
  );
  console.log(`écrit : tmp/reprise-fine/echantillon.json`);
} else {
  const commit = execFileSync(
    'git',
    ['log', '-1', '--format=%H', '--', 'apps/demo/src/app'],
    { cwd: ROOT, encoding: 'utf8' },
  ).trim();
  const publicUnit = ({
    extrait,
    fourniParComposant,
    ligneSerialisable,
    ...u
  }) => u;
  const report = {
    version: 1,
    commit,
    typescript: ts.version,
    fichiersAnalyses: appFiles.length,
    seuils: SEUILS,
    totaux: {
      liaisons: count(liaisons),
      gestionnaires: count(gestionnaires),
      passages: count(passages),
    },
    parGroupe: Object.fromEntries(
      ['routes', 'coquille', 'horsRoute'].map((g) => [
        g,
        {
          liaisons: count(liaisons.filter((u) => groupOf(u.fichier) === g)),
          gestionnaires: count(
            gestionnaires.filter((u) => groupOf(u.fichier) === g),
          ),
        },
      ]),
    ),
    parPosition,
    parFichier,
    causesC,
    routes: {
      total: principal.routes.total,
      extractibles: principal.routes.extractibles,
      ratio: principal.routes.ratio,
      recoupement,
      coquille: [...shell].sort(),
      importsArretes: [...barrierHits].sort(),
      liste: routeList,
    },
    sensibilites: {
      serviceFourniEstC: verdict({
        classOf: (u) => (u.fourniParComposant ? 'C' : u.classe),
      }),
      ligneSerialisableEstB: verdict({
        classOf: (u) => (u.ligneSerialisable ? 'B' : u.classe),
      }),
      passagesCompris: verdict({ passagesCompris: true }),
      coquilleComprise: verdict({ coquille: true }),
      sansRoutesVides: verdict({ sansVides: true }),
    },
    services: [...providerSites.keys()]
      .filter((s) => serviceInfo.has(s))
      .map((s) => ({
        service: `${where(s)} ${s.name.elements.map((el) => el.name.getText()).join(',')}`,
        ...providedService(s),
      }))
      .sort((a, b) => (a.service < b.service ? -1 : 1)),
    unites: all.map(publicUnit),
    casNonExtractibles: all
      .filter((u) => !extractible(u.classe))
      .map((u) => ({
        id: u.id,
        raison: `${u.classe === 'C' ? u.causes.join('+') : 'indéterminé'} : ${u.captures
          .filter(
            (c) =>
              c.sorte !== 'module' &&
              !(c.sorte === 'service' && c.detail === 'module'),
          )
          .map((c) => `${c.nom} (${c.detail})`)
          .join(', ')}`,
      })),
    horsComptage: horsComptage.sort((a, b) =>
      a.id + a.quoi < b.id + b.quoi ? -1 : 1,
    ),
    zonesAveugles: zonesAveugles.sort((a, b) => (a.id < b.id ? -1 : 1)),
    echantillon: {
      graine: GRAINE,
      liaisons: sampleL.map((u) => u.id),
      gestionnaires: sampleG.map((u) => u.id),
      fichiersAControlerEnEntier: filesToCheck,
    },
    seuilsManques: principal.seuilsManques,
    avantControle: principal.decision,
  };
  const out = path.join(HERE, 'mesures/f0.json');
  mkdirSync(path.dirname(out), { recursive: true });
  // mis en forme par prettier, pour que le fichier passe `prettier --check`
  writeFileSync(
    out,
    await prettier.format(JSON.stringify(report), {
      ...(await prettier.resolveConfig(out)),
      filepath: out,
    }),
  );
  console.log(
    JSON.stringify(
      {
        totaux: report.totaux,
        parGroupe: report.parGroupe,
        causesC,
        routes: [principal.routes, recoupement],
        sensibilites: report.sensibilites,
        zonesAveugles: report.zonesAveugles.length,
        avantControle: report.avantControle,
      },
      null,
      1,
    ),
  );
}
