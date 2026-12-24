import ts from 'typescript';
import { resolve, relative } from 'node:path';
import { writeFileSync } from 'node:fs';
const [, , label, configPath, prefix, ...rootFiles] = process.argv;
const cfg = ts.getParsedCommandLineOfConfigFile(
  resolve(configPath),
  {},
  {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (d) => {
      throw new Error(ts.flattenDiagnosticMessageText(d.messageText, '\n'));
    },
  },
);
const program = ts.createProgram({
  rootNames: cfg.fileNames,
  options: { ...cfg.options, noEmit: true },
});
const checker = program.getTypeChecker();
const base = resolve(prefix);
const files = program
  .getSourceFiles()
  .filter(
    (f) =>
      f.fileName.startsWith(base) && !/\.spec\.ts$|\.d\.ts$/.test(f.fileName),
  );
const K = ts.SyntaxKind;
const strip = (e) => {
  while (
    e &&
    (ts.isParenthesizedExpression(e) ||
      ts.isAsExpression(e) ||
      ts.isSatisfiesExpression(e) ||
      ts.isNonNullExpression(e))
  )
    e = e.expression;
  return e;
};
const deref = (id) => {
  let s = ts.isShorthandPropertyAssignment(id.parent)
    ? checker.getShorthandAssignmentValueSymbol(id.parent)
    : checker.getSymbolAtLocation(id);
  if (s && s.flags & ts.SymbolFlags.Alias) s = checker.getAliasedSymbol(s);
  return s;
};
const decl = (id) => deref(id)?.declarations?.[0];
const where = (d) => d?.getSourceFile().fileName ?? '';
const lib = (d) => /\/libs\/|@craft-ts\//.test(where(d));
/** craftComponent(...) derrière une expression, avec ses `.pipe` */
function definition(e) {
  e = strip(e);
  const pipes = [];
  while (
    e &&
    ts.isCallExpression(e) &&
    ts.isPropertyAccessExpression(e.expression) &&
    e.expression.name.text === 'pipe'
  ) {
    pipes.push(...e.arguments);
    e = strip(e.expression.expression);
  }
  if (
    e &&
    ts.isCallExpression(e) &&
    ts.isIdentifier(e.expression) &&
    ['craftComponent', 'sealComponent', 'lazyComponent'].includes(
      e.expression.text,
    )
  )
    return { call: e, pipes };
}
const CONTROL = new Set(['ifNode', 'matchNode', 'forNode']);
const REFUSED = new Set([
  'asyncStateNode',
  'pendingNode',
  'catchNode',
  'deferNode',
  'fieldErrorNode',
  'renderContent',
  'renderTemplate',
  'content',
  'portalNode',
  'headingSection',
  'craftTemplate',
  'scheduleFor',
  'catchTag',
  'fieldControl',
  'noFeedback',
]);
const SAFE_LIB = new Set([
  'fixed',
  'pluck',
  'derive',
  'safeUrl',
  'safeResourceUrl',
  'eventAction',
  'track',
  'cx',
]);
const tagsFile = (d) =>
  lib(d) && /component\/src\/lib\/(elements|vnode|tags|svg|dom)/.test(where(d));
const comps = [];
for (const f of files)
  (function walk(n) {
    if (
      ts.isCallExpression(n) &&
      ts.isIdentifier(n.expression) &&
      n.expression.text === 'craftComponent'
    )
      comps.push({ call: n, file: f });
    ts.forEachChild(n, walk);
  })(f);
const parents = new Map(); // déclaration → appels comme enfant
for (const f of files)
  (function walk(n) {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
      const d = decl(n.expression);
      if (d) parents.set(d, (parents.get(d) ?? 0) + 1);
    }
    ts.forEachChild(n, walk);
  })(f);
const elementKinds = new Map();
function analyse(c) {
  const why = [];
  const no = (rule, text) => {
    if (!why.some((w) => w.text === text)) why.push({ rule, text });
  };
  const { call } = c;
  let top = call;
  const pipes = [];
  while (true) {
    const p = top.parent;
    if (
      ts.isParenthesizedExpression(p) ||
      ts.isAsExpression(p) ||
      ts.isSatisfiesExpression(p)
    ) {
      top = p;
      continue;
    }
    if (
      ts.isPropertyAccessExpression(p) &&
      p.name.text === 'pipe' &&
      ts.isCallExpression(p.parent) &&
      p.parent.expression === p
    ) {
      pipes.push(...p.parent.arguments);
      top = p.parent;
      continue;
    }
    if (
      ts.isCallExpression(p) &&
      ts.isIdentifier(p.expression) &&
      p.expression.text === 'sealComponent'
    ) {
      pipes.push(p.expression);
      top = p;
      continue;
    }
    break;
  }
  const v = top.parent;
  const name = ts.isStringLiteralLike(call.arguments[0])
    ? call.arguments[0].text
    : undefined;
  if (!name) no(1, 'nom non littéral');
  if (
    !(ts.isVariableDeclaration(v) && v.parent.parent.parent === c.file) &&
    !ts.isExportAssignment(v)
  )
    no(1, 'défini dans une fonction ou une expression');
  if (call.arguments.length > 2) no(1, 'troisième argument');
  for (const p of pipes) {
    const t = (ts.isCallExpression(p) ? p.expression : p).getText();
    no(
      2,
      /^with(Dynamic)?Providers$/.test(t)
        ? 'fournit des services'
        : `.pipe(${t}) sur la définition`,
    );
  }
  const calls = ts.isVariableDeclaration(v) ? (parents.get(v) ?? 0) : 0;
  if (!calls) no(3, 'aucun parent (route, racine, chargement différé)');
  let fn = strip(call.arguments[1]);
  if (fn && ts.isIdentifier(fn)) {
    const d = decl(fn);
    fn =
      d &&
      (ts.isFunctionDeclaration(d)
        ? d
        : ts.isVariableDeclaration(d)
          ? strip(d.initializer)
          : undefined);
  }
  if (
    !fn ||
    !(
      ts.isArrowFunction(fn) ||
      ts.isFunctionExpression(fn) ||
      ts.isFunctionDeclaration(fn)
    )
  ) {
    no(4, 'fonction du composant non visible');
    return done();
  }
  const seen = new Set();
  /** Valeur évaluée au montage : ni injection, ni lecture, ni appel inconnu. */
  function pure(e, r) {
    e = strip(e);
    if (
      !e ||
      ts.isArrowFunction(e) ||
      ts.isFunctionExpression(e) ||
      ts.isMethodDeclaration(e)
    )
      return; // évalué plus tard, par une liaison
    if (ts.isYieldExpression(e)) {
      no(r, yieldKind(e));
      return;
    }
    if (ts.isTaggedTemplateExpression(e)) {
      no(r, 'gabarit étiqueté');
      return;
    }
    if (ts.isCallExpression(e) || ts.isNewExpression(e)) {
      const callee = strip(e.expression);
      if (ts.isIdentifier(callee)) {
        const d = decl(callee),
          n = callee.text;
        if (SAFE_LIB.has(n) || (d && /typescript\/lib\/lib\./.test(where(d)))) {
          /* sûr */
        } else if (
          d &&
          (ts.isFunctionDeclaration(d) ||
            (ts.isVariableDeclaration(d) &&
              d.initializer &&
              (ts.isArrowFunction(strip(d.initializer)) ||
                ts.isFunctionExpression(strip(d.initializer))))) &&
          !/\.d\.ts$/.test(where(d)) &&
          !lib(d)
        ) {
          if (!seen.has(d)) {
            seen.add(d);
            const f = ts.isFunctionDeclaration(d) ? d : strip(d.initializer);
            if (f.body) scan(f.body, r);
          }
        } else no(r, `appel dont l'effet n'est pas prouvé : ${n}()`);
      } else if (ts.isPropertyAccessExpression(callee)) {
        const d = decl(callee.name);
        if (!(d && /typescript\/lib\/lib\./.test(where(d)))) {
          if (
            !(
              d &&
              !lib(d) &&
              !/\.d\.ts$/.test(where(d)) &&
              ts.isFunctionLike(d)
            )
          )
            no(r, `appel de méthode non prouvé : .${callee.name.text}()`);
        }
        pure(callee.expression, r);
      } else no(r, 'appel calculé');
      for (const a of e.arguments ?? []) {
        const f = strip(a);
        if (ts.isArrowFunction(f) || ts.isFunctionExpression(f))
          scan(f.body, r);
        else pure(a, r);
      }
      return;
    }
    ts.forEachChild(e, (x) => {
      if (!ts.isTypeNode(x)) pure(x, r);
    });
  }
  const scan = (body, r) =>
    (function w(n) {
      if (ts.isExpression(n)) {
        pure(n, r);
        return;
      }
      ts.forEachChild(n, w);
    })(body);
  function yieldKind(e) {
    let x = strip(e.expression),
      t = x;
    while (ts.isCallExpression(t) || ts.isPropertyAccessExpression(t))
      t = strip(t.expression);
    const params = fn.parameters[0]?.name.getText?.();
    if (ts.isIdentifier(t) && t.text === params)
      return 'lit une entrée dans son corps (yield*)';
    if (ts.isIdentifier(t)) {
      const d = decl(t);
      if (d && lib(d))
        return `crée un état ou un effet dans son corps : ${t.text}`;
      return 'lit un service dans son corps (yield*)';
    }
    return 'yield* dans son corps';
  }
  function body(f, r, child) {
    if (!ts.isBlock(f.body)) return child(f.body);
    let returned = 0;
    for (const s of f.body.statements) {
      if (ts.isVariableStatement(s)) {
        for (const d of s.declarationList.declarations)
          if (d.initializer) {
            if (templated(d.initializer)) child(d.initializer);
            else pure(d.initializer, r);
          }
      } else if (
        ts.isFunctionDeclaration(s) ||
        ts.isTypeAliasDeclaration(s) ||
        ts.isInterfaceDeclaration(s)
      ) {
        /* rien au montage */
      } else if (ts.isReturnStatement(s)) {
        returned++;
        if (s.expression) child(s.expression);
      } else if (ts.isExpressionStatement(s))
        (pure(s.expression, r), no(r, 'instruction à effet dans son corps'));
      else no(r, 'corps avec branchement ou boucle');
    }
    if (returned !== 1) no(r, 'corps sans retour unique');
  }
  const templated = (e) => {
    e = strip(e);
    while (
      e &&
      ts.isCallExpression(e) &&
      ts.isPropertyAccessExpression(e.expression) &&
      e.expression.name.text === 'pipe'
    )
      e = strip(e.expression.expression);
    if (!e || !ts.isCallExpression(e) || !ts.isIdentifier(e.expression))
      return false;
    const n = e.expression.text;
    const d = decl(e.expression);
    return (
      CONTROL.has(n) ||
      REFUSED.has(n) ||
      (d && lib(d) && isTag(e.expression)) ||
      !!compOf(d)
    );
  };
  const isTag = (id) => {
    const d = decl(id);
    return (
      !!d &&
      lib(d) &&
      !CONTROL.has(id.text) &&
      !REFUSED.has(id.text) &&
      !SAFE_LIB.has(id.text) &&
      /component\/src/.test(where(d))
    );
  };
  const compOf = (d) =>
    d && ts.isVariableDeclaration(d) && d.initializer
      ? definition(d.initializer)
      : undefined;
  function attrs(o) {
    for (const p of o.properties) {
      if (ts.isSpreadAssignment(p)) {
        no(5, 'propriétés étalées (...x)');
        continue;
      }
      if (p.name && ts.isComputedPropertyName(p.name)) {
        no(5, 'nom de propriété calculé');
        continue;
      }
      const k = p.name.getText().replace(/['"]/g, '');
      if (
        [
          'innerHTML',
          'asyncPhase',
          'observePhase',
          'attrs',
          'asyncSlot',
          'ref',
        ].includes(k)
      )
        no(5, `propriété ${k}`);
      if (ts.isPropertyAssignment(p)) pure(p.initializer, 5);
    }
  }
  function child(e, root = false) {
    e = strip(e);
    if (!e) return;
    if (ts.isArrayLiteralExpression(e)) {
      if (root && e.elements.length !== 1) no(5, 'plusieurs racines');
      e.elements.forEach((x) =>
        ts.isSpreadElement(x) ? no(5, 'enfants calculés') : child(x),
      );
      return;
    }
    if (
      ts.isStringLiteralLike(e) ||
      ts.isNumericLiteral(e) ||
      ts.isTemplateExpression(e) ||
      e.kind === K.NullKeyword ||
      (ts.isIdentifier(e) && e.text === 'undefined')
    )
      return pure(e, 5);
    if (ts.isArrowFunction(e) || ts.isFunctionExpression(e)) return; // texte réactif
    if (ts.isConditionalExpression(e)) {
      pure(e.condition, 5);
      child(e.whenTrue);
      child(e.whenFalse);
      return;
    }
    if (ts.isPropertyAccessExpression(e)) return pure(e, 5); // lecteur : texte, vérifié à l'exécution
    if (ts.isIdentifier(e)) {
      const d = decl(e);
      if (d && ts.isVariableDeclaration(d) && d.initializer) {
        if (d.getSourceFile() === c.file || !lib(d)) {
          if (!seen.has(d)) {
            seen.add(d);
            child(d.initializer);
          }
          return;
        }
      }
      no(5, 'enfant dont la forme est inconnue');
      return;
    }
    if (ts.isCallExpression(e)) {
      if (ts.isPropertyAccessExpression(e.expression)) {
        if (e.expression.name.text === 'pipe') {
          no(
            5,
            `.pipe(${e.arguments.map((a) => (ts.isCallExpression(a) ? a.expression : a).getText()).join(', ')}) sur un nœud`,
          );
          return;
        }
        if (
          e.expression.name.text === 'exhaustive' &&
          e.expression.expression.getText() === 'matchNode'
        )
          return control('matchNode', e.arguments);
        if (e.expression.name.text === 'map') {
          no(5, 'enfants calculés');
          return;
        }
        no(5, `appel de méthode comme enfant : .${e.expression.name.text}()`);
        return;
      }
      if (!ts.isIdentifier(e.expression)) {
        no(5, 'appel calculé');
        return;
      }
      const n = e.expression.text,
        d = decl(e.expression),
        a = e.arguments;
      if (REFUSED.has(n)) {
        no(5, n);
        return;
      }
      if (n === 'ifNode' || n === 'matchNode' || n === 'forNode')
        return control(n, a);
      if (n === 'heading') {
        no(
          5,
          'heading (niveau de titre hérité)',
        ); /* on continue pour lister le reste */
      }
      if (compOf(d)) {
        for (const x of a) {
          const o = strip(x);
          if (ts.isObjectLiteralExpression(o))
            for (const p of o.properties) {
              if (ts.isSpreadAssignment(p)) no(5, 'propriétés étalées (...x)');
              else if (ts.isPropertyAssignment(p)) {
                if (templated(p.initializer)) no(5, 'contenu projeté');
                else pure(p.initializer, 5);
              }
            }
          else pure(o, 5);
        }
        return;
      }
      if (d && isTag(e.expression)) {
        for (let i = 0; i < a.length; i++) {
          const x = strip(a[i]);
          if (ts.isObjectLiteralExpression(x)) attrs(x);
          else if (i === 0 && a.length > 1 && ts.isStringLiteralLike(x))
            continue;
          else child(x);
        }
        return;
      }
      if (d && !lib(d)) {
        const f = ts.isFunctionDeclaration(d)
          ? d
          : ts.isVariableDeclaration(d)
            ? strip(d.initializer)
            : undefined;
        if (
          f &&
          (ts.isFunctionDeclaration(f) ||
            ts.isArrowFunction(f) ||
            ts.isFunctionExpression(f)) &&
          f.body
        ) {
          a.forEach((x) => {
            if (!ts.isObjectLiteralExpression(strip(x))) pure(x, 5);
          });
          if (!seen.has(f)) {
            seen.add(f);
            body(f, 5, child);
          }
          return;
        }
      }
      no(5, `enfant fourni par un appel inconnu : ${n}()`);
      return;
    }
    no(5, 'enfant dont la forme est inconnue');
  }
  function control(n, a) {
    const cb = (x, root) => {
      x = strip(x);
      if (x && (ts.isArrowFunction(x) || ts.isFunctionExpression(x))) {
        if (x.asteriskToken) no(5, `branche génératrice de ${n}`);
        body(x, 5, (e) => child(e, root));
      } else if (x) no(5, `branche de ${n} non visible`);
    };
    if (n === 'matchNode') {
      const o = strip(a[a.length - 1]);
      if (o && ts.isObjectLiteralExpression(o))
        for (const p of o.properties) {
          if (ts.isPropertyAssignment(p)) {
            const v = strip(p.initializer);
            if (ts.isObjectLiteralExpression(v))
              v.properties.forEach((q) => cb(q.initializer, true));
            else cb(v, true);
          } else if (ts.isMethodDeclaration(p)) body(p, 5, child);
          else no(5, 'branches de matchNode étalées');
        }
      else no(5, 'branches de matchNode non visibles');
      return;
    }
    let i = ts.isStringLiteralLike(strip(a[0])) ? 1 : 0;
    const src = strip(a[i]);
    if (!ts.isArrowFunction(src) && !ts.isFunctionExpression(src)) pure(src, 5);
    if (n === 'ifNode') {
      cb(a[i + 1], true);
      if (a[i + 2]) {
        const o = strip(a[i + 2]);
        if (ts.isObjectLiteralExpression(o)) no(5, 'options de ifNode');
        else cb(o, true);
      }
      return;
    }
    for (const x of a.slice(i + 1)) {
      const o = strip(x);
      if (ts.isObjectLiteralExpression(o)) {
        for (const p of o.properties) {
          const k = p.name?.getText();
          if (k === 'track') continue;
          if (k === 'empty') cb(p.initializer, true);
          else no(5, `option ${k} de forNode`);
        }
      } else cb(o, true);
    }
  }
  body(fn, 4, (e) => child(e, true));
  return done();
  function done() {
    return {
      name: name ?? '?',
      file: relative(base, c.file.fileName),
      calls,
      why,
    };
  }
}
const out = comps.map(analyse);
const N = out.length,
  fused = out.filter((x) => !x.why.length),
  host = out.filter(
    (x) =>
      x.why.length &&
      !x.why.some(
        (w) => w.rule === 5 || w.text === 'fonction du composant non visible',
      ),
  );
const pct = (n) => `${n}/${N} (${Math.round((n / N) * 100)} %)`;
console.log(
  `== ${label}: fondables ${pct(fused.length)} ; hôtes compilés en plus ${pct(host.length)} ; avec parent ${out.filter((x) => x.calls).length}`,
);
const tally = (l) =>
  [...l.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map())].sort(
    (a, b) => b[1] - a[1],
  );
console.log('première raison :');
for (const [k, v] of tally(
  out.filter((x) => x.why.length).map((x) => x.why[0].text),
).slice(0, 25))
  console.log('  ', v, k);
console.log('raison présente :');
for (const [k, v] of tally(out.flatMap((x) => x.why.map((w) => w.text))).slice(
  0,
  40,
))
  console.log('  ', v, k);
console.log('seule raison :');
for (const [k, v] of tally(
  out.filter((x) => x.why.length === 1).map((x) => x.why[0].text),
).slice(0, 15))
  console.log('  ', v, k);
writeFileSync(
  `tmp/perf-lab/plancher/couverture-${label}.json`,
  JSON.stringify(out, null, 1),
);
