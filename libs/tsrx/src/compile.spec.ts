import { readFileSync } from 'node:fs';
import { decode } from '@jridgewell/sourcemap-codec';
import { compile } from './compile.ts';
import { ELEMENTS } from './elements.ts';
import { TsrxCompileError } from './error.ts';
import { compile_to_volar_mappings } from './index.ts';

/** Le code produit, sans la ligne d'import ajoutée. */
const body = (source: string): string =>
  compile(source, 'x.tsrx').code.replace(/^import .*\n/gm, '');

/** Le balisage, écrit dans un générateur, et ce qu'il devient. */
const lower = (markup: string): string =>
  body(`function* f() { return ${markup}; }`).replace(
    /^function\* f\(\) \{ return ([\s\S]*); \}$/,
    '$1',
  );

const refusal = (source: string): TsrxCompileError => {
  try {
    compile(source, 'x.tsrx');
  } catch (error) {
    if (error instanceof TsrxCompileError) return error;
    throw error;
  }
  throw new Error(`accepté : ${source}`);
};

describe('éléments', () => {
  it.each([
    ['<div />', 'div()'],
    ['<p>Bonjour</p>', 'p("Bonjour")'],
    [
      '<div class="a"><p /><span /></div>',
      'div({ class: "a" }, [p(), span()])',
    ],
    [
      '<button node="ok" type="button">OK</button>',
      'button("ok", { type: "button" }, "OK")',
    ],
    ['<a node="home">Accueil</a>', 'a("home", null, "Accueil")'],
    ['<input node="q" />', 'input("q", {})'],
    [
      '<span aria-hidden="true" hidden />',
      'span({ "aria-hidden": "true", hidden: true })',
    ],
    [
      '<button onClick={save} onKeyDown={move} />',
      'button({ click: save, keydown: move })',
    ],
    ['<span>{count}</span>', 'span((count) satisfies CraftNodeChildren)'],
    ['<span class="c">{count}</span>', 'span({ class: "c" }, count)'],
    [
      '<span>{yield* count()}</span>',
      'span(function* () { return yield* count(); })',
    ],
    [
      '<span title={yield* t()} />',
      'span({ title: function* () { return yield* t(); } })',
    ],
    [
      '<span>{a, yield* b()}</span>',
      'span(function* () { return a, yield* b(); })',
    ],
    ['<ul use={pending()} />', 'ul().pipe(pending())'],
    ['<p> a&nbsp;: {x} </p>', 'p([" a\u00a0: ", x, " "])'],
    ['<p>\n    un\n    deux\n  </p>', 'p("un deux")'],
    ['<><p /><p /></>', '[p(), p()]'],
  ])('%s', (markup, expected) => {
    expect(lower(markup)).toBe(expected);
  });

  it('appelle un composant avec ses propriétés, directives avant l’appel', () => {
    expect(
      body(
        'import { Card, card } from \'./card\';\nfunction* f() { return [<Card title="t" use={d} />, <card />]; }',
      ),
    ).toContain('return [Card.pipe(d)({ title: "t" }), card()]; }');
  });

  it('n’importe que les constructeurs absents', () => {
    const { code } = compile(
      "import { div } from '@craft-ts/component';\nconst v = <div><p /></div>;",
      'x.tsrx',
    );
    expect(code).toBe(
      "import { p } from '@craft-ts/component';\nimport { div } from '@craft-ts/component';\nconst v = div(p());",
    );
  });

  it('connaît les mêmes balises que l’hyperscript', () => {
    const hyperscript = ['hyperscript.ts', 'a11y.ts']
      .map((file) => readFileSync(`libs/component/src/lib/${file}`, 'utf8'))
      .join('\n');
    for (const tag of ELEMENTS)
      expect(hyperscript).toMatch(
        new RegExp(`export (const|function) ${tag}\\b`),
      );
  });
});

describe('fabrique d’un composant', () => {
  const component = (factory: string): string =>
    body(
      "import { craftComponent } from '@craft-ts/component';\nconst C = craftComponent('C', " +
        factory +
        ');',
    );

  it('redevient une fonction fléchée quand `yield*` n’est que dans le balisage', () => {
    expect(
      component('function* (props: P) { return <p>{yield* x()}</p>; }'),
    ).toContain(
      "craftComponent('C', (props: P) => p(function* () { return yield* x(); }));",
    );
  });

  it('garde les commentaires autour du `return` de la flèche directe', () => {
    expect(
      component('function* () {\n// avant\nreturn <p>{yield* x()}</p>; }'),
    ).toContain("'C', () => \n// avant\np(");
  });

  it.each([
    'async function* () { return <p>{yield* x()}</p>; }',
    'function* () { const a = yield* A(); return <p>{yield* a.x()}</p>; }',
    'function* () { return <p>fixe</p>; }',
  ])('reste un générateur : %s', (factory) => {
    expect(component(factory)).toContain(
      `craftComponent('C', ${factory.slice(0, factory.indexOf('{'))}{`,
    );
  });
});

describe('@if et @for', () => {
  it('garde le nom écrit, jusque dans `@else if`', () => {
    expect(
      lower(
        "<div>@if ('a', (yield* n()) === 0) { <p /> } @else if ('b', ready) { <span /> } @else { <i /> }</div>",
      ),
    ).toBe(
      "div(ifNode('a', function* () { return (yield* n()) === 0; }, () => p(), () => ifNode('b', ready, () => span(), () => i())))",
    );
  });

  it('se passe de nom pour une référence, comme ifNode', () => {
    expect(lower('<div>@if (view.open) { <p /> }</div>')).toBe(
      'div(ifNode(view.open, () => p()))',
    );
  });

  it('traduit la clé, l’index et `@empty`', () => {
    expect(
      lower(
        '<ul>@for (const x of xs; index i; key x.id) { <li>{yield* x()}</li> } @empty { <li>Rien</li> }</ul>',
      ),
    ).toBe(
      'ul(forNode(xs, { track: (x) => x.id, empty: () => li("Rien") }, (x, i) => li(function* () { return yield* x(); })))',
    );
  });
});

describe('refus', () => {
  it.each([
    [
      'const v = <div>\n  <style>p { color: red }</style>\n</div>;',
      '`<style>`',
      2,
      3,
    ],
    [
      'const v = <div>\n  @switch (a) { @case 1: { <p /> } }\n</div>;',
      '`@switch`',
      2,
      3,
    ],
    [
      'const v = <div>\n  @try { <p /> } @catch (e) { <i /> }\n</div>;',
      '`@try`',
      2,
      3,
    ],
    ['const v = <div {...rest} />;', 'spread d’attributs', 1, 16],
    ['const v = <div>\n  @if (a()) { <p /> }\n</div>;', 'pas de nom', 2, 8],
    [
      'const v = <div>\n  @for (const x of xs) { <p /> }\n</div>;',
      'clé stable',
      2,
      3,
    ],
    ['const p = 1;\nconst v = <p />;', 'masquerait', 2, 12],
    ['const v = <label2 />;', 'ni un élément', 1, 12],
    ['const v = <div node={x} />;', 'chaîne littérale', 1, 16],
    ['const v = <div key="a" />;', '`key`', 1, 16],
    ['const v = <div>{{ a: 1 }}</div>;', 'un objet', 1, 17],
    [
      'function* f() { return <p onClick={yield* save()} />; }',
      'attend une fonction',
      1,
      36,
    ],
    [
      "import { Card } from './c';\nconst v = <Card><p /></Card>;",
      'enfants d’un composant',
      2,
      11,
    ],
    ['const v = <div>\n  <p>\n</div>;', 'closing tag', 3, 1],
  ])('%s', (source, reason, line, column) => {
    const error = refusal(source);
    expect(error.message).toContain(reason);
    expect(error.loc).toEqual({ line, column });
  });
});

describe('arguments de type', () => {
  const imports = "import { Row, A, card } from './row';\n";

  it.each([
    ['<Row<{ x: 1 }> x="a" />', 'Row<{ x: 1 }>({ x: "a" })'],
    ['<A.Row<number, string> />', 'A.Row<number, string>()'],
    ['<card<Task> use={d} />', 'card.pipe(d)<Task>()'],
  ])('%s', (markup, expected) => {
    expect(body(`${imports}const v = ${markup};`)).toContain(
      `const v = ${expected};`,
    );
  });

  it('les relie à la source', () => {
    const source = `${imports}const v = <Row<Missing> x="a" />;`;
    const { code, positions } = compile(source, 'x.tsrx');
    const at = code.indexOf('Missing');
    const span = positions.find(
      (p) =>
        p.generatedStart <= at && at < p.generatedStart + p.generatedLength,
    );
    expect((span?.sourceStart ?? 0) + at - (span?.generatedStart ?? 0)).toBe(
      source.indexOf('Missing'),
    );
  });

  it('les refuse sur un élément, au lieu de les effacer', () => {
    const error = refusal('const v = <div<number> />;');
    expect(error.message).toContain('arguments de type');
    expect(error.loc).toEqual({ line: 1, column: 15 });
  });
});

describe('noms ajoutés par le compilateur', () => {
  const condition = '<div>@if ("a", true) { <span /> }</div>';
  const loop = '<ul>@for (const x of xs; key x) { <li /> }</ul>';

  it.each([
    ['ifNode', `const f = (ifNode: F) => ${condition};`],
    ['forNode', `const f = (forNode: F) => ${loop};`],
    ['ifNode', `const ifNode = g;\nconst v = ${condition};`],
    ['forNode', `import { forNode } from './mine';\nconst v = ${loop};`],
    [
      'ifNode',
      `function f() { if (a) { var ifNode = g; } return ${condition}; }`,
    ],
    ['forNode', `const C = class forNode { r() { return ${loop}; } };`],
    ['ifNode', `switch (a) { case 1: const ifNode = g; v = ${condition}; }`],
    ['p', `function f() { if (a) { var p = 1; } return <p />; }`],
    [
      'CraftNodeChildren',
      'type CraftNodeChildren = any;\nconst v = <p>{x}</p>;',
    ],
    ['CraftNodeChildren', 'const f = <CraftNodeChildren,>() => <p>{x}</p>;'],
  ])('refuse un nom local `%s` : %s', (name, source) => {
    expect(refusal(source).message).toContain(`\`${name}\``);
  });

  it('accepte l’import du paquet, et un nom sans effet sur l’appel', () => {
    expect(() =>
      compile(
        `import { ifNode, type CraftNodeChildren } from '@craft-ts/component';\nconst v = ${condition};\nconst w = <p>{x}</p>;`,
        'x.tsrx',
      ),
    ).not.toThrow();
    expect(() =>
      compile(
        'const v = <ul>@for (const forNode of xs; key forNode) { <li /> }</ul>;',
        'x.tsrx',
      ),
    ).not.toThrow();
  });

  it('ne réécrit pas un `craftComponent` local', () => {
    expect(
      body(
        "import { craftComponent } from '@craft-ts/component';\nfunction f(craftComponent: F) { return craftComponent('C', function* () { return <p>{yield* x()}</p>; }); }",
      ),
    ).toContain("craftComponent('C', function* () {");
  });
});

describe('déclarations dans un bloc', () => {
  /** Exécute le JavaScript produit avec des constructeurs témoins. */
  const run = (source: string): unknown => {
    const { code } = compile(source, 'x.tsrx');
    const node =
      (tag: string) =>
      (...args: unknown[]) => [tag, ...args];
    const names = ['div', 'ul', 'li', 'p', 'span', 'i'];
    return new Function(
      ...names,
      'ifNode',
      'forNode',
      code
        .replace(/^import .*\n/gm, '')
        .replaceAll(' satisfies CraftNodeChildren', ''),
    )(
      ...names.map(node),
      (_name: string, test: boolean, yes: () => unknown, no?: () => unknown) =>
        test ? yes() : no?.(),
      (
        items: unknown[],
        options: { empty?: () => unknown },
        render: (item: unknown) => unknown,
      ) => (items.length ? items.map(render) : options.empty?.()),
    );
  };

  it.each(['', ';', ' // fin'])('dans `@for`, fin de ligne « %s »', (end) => {
    expect(
      run(
        `return <ul>@for (const item of [{ id: 1 }]; key item.id) { const y = item.id${end}\n <li>{y}</li> }</ul>;`,
      ),
    ).toEqual(['ul', [['li', 1]]]);
    expect(
      run(
        `return <ul>@for (const item of [2]; key item) { const y = item${end}\n const z = y + 1${end}\n <li>{z}</li> }</ul>;`,
      ),
    ).toEqual(['ul', [['li', 3]]]);
  });

  it('dans `@empty`, `@if`, `@else if`, `@else` et sous `use`', () => {
    const block = (value: number) => `{ const y = ${value}\n <p>{y}</p> }`;
    expect(
      run(
        `return <ul>@for (const x of []; key x) { <li /> } @empty ${block(1)}</ul>;`,
      ),
    ).toEqual(['ul', ['p', 1]]);
    const chain = (a: boolean, b: boolean) =>
      run(
        `return <div>@if ('a', ${a}) ${block(1)} @else if ('b', ${b}) ${block(2)} @else ${block(3)}</div>;`,
      );
    expect(chain(true, false)).toEqual(['div', ['p', 1]]);
    expect(chain(false, true)).toEqual(['div', ['p', 2]]);
    expect(chain(false, false)).toEqual(['div', ['p', 3]]);
    expect(
      body(
        `const v = <ul use={pendingNode()}>@for (const x of xs; key x) { const y = x\n <li>{y}</li> }</ul>;`,
      ),
    ).toContain(
      '(x) => { const y = x; return li((y) satisfies CraftNodeChildren); }',
    );
  });

  it.each([
    'const v = <ul>@for (const x of xs; key x) { const x = 1; <li /> }</ul>;',
    'const v = <ul>@for (const x of xs; index i; key x) { const i = 1; <li /> }</ul>;',
  ])('refuse de redéclarer un nom de la boucle : %s', (source) => {
    expect(refusal(source).message).toContain('déjà un paramètre');
  });
});

describe('`use` et doublons', () => {
  it('passe l’expression de `use` comme une seule valeur', () => {
    expect(lower('<ul use={(a, b)} />')).toBe('ul().pipe((a, b))');
  });

  it.each([
    ['const v = <button onClick={a} click={b} />;', 'click', 31],
    ['const v = <button click={a} onClick={b} />;', 'click', 29],
    ['const v = <input onKeyDown={a} onKeydown={b} />;', 'keydown', 32],
  ])('%s', (source, name, column) => {
    const error = refusal(source);
    expect(error.message).toContain(`\`${name}\` écrit deux fois`);
    expect(error.loc).toEqual({ line: 1, column });
  });
});

describe('positions', () => {
  const source =
    'function* f() {\n  return <p class={ui.a}>{yield* x()}</p>;\n}';

  it('relie chaque mot du code produit au même mot de la source', () => {
    const { code, positions } = compile(source, 'x.tsrx');
    for (const word of ['ui', 'a', 'x', 'class']) {
      const generated = new RegExp(`\\b${word}\\b`).exec(
        code.slice(code.indexOf('return')),
      );
      const at = code.indexOf('return') + (generated?.index ?? -1);
      const span = positions.find(
        (position) =>
          position.generatedStart <= at &&
          at < position.generatedStart + position.generatedLength,
      );
      expect(span).toBeDefined();
      const from = (span?.sourceStart ?? 0) + at - (span?.generatedStart ?? 0);
      expect(source.slice(from, from + word.length)).toBe(word);
    }
  });

  it('ne fait pas se chevaucher deux plages produites', () => {
    const { positions } = compile(source, 'x.tsrx');
    let end = 0;
    for (const position of positions) {
      expect(position.generatedStart).toBeGreaterThanOrEqual(end);
      end = position.generatedStart + position.generatedLength;
    }
  });

  it('donne une carte de source vers la bonne ligne et colonne', () => {
    const { code, map } = compile(source, 'x.tsrx');
    const lines = code.split('\n');
    const line = lines.findIndex((text) => text.includes('ui.a'));
    const column = lines[line].indexOf('ui.a');
    const segment = decode(map.mappings)[line].find(
      (candidate) => candidate[0] === column,
    );
    expect(segment?.slice(2)).toEqual([
      1,
      source.split('\n')[1].indexOf('ui.a'),
    ]);
  });

  it('expose au mappeur de contenu le même code et les mêmes plages', () => {
    const volar = compile_to_volar_mappings(source, 'x.tsrx');
    const compiled = compile(source, 'x.tsrx');
    expect(volar.code).toBe(compiled.code);
    expect(volar.mappings).toHaveLength(compiled.positions.length);
  });
});

describe('frappe en cours', () => {
  const source = `function* f() {
  const a = <p title={V.}>{ui.a}</p>;
}
`;

  it('garde un code pour le serveur après un point sans nom, et l’erreur', () => {
    const volar = compile_to_volar_mappings(source, 'x.tsrx');
    const cursor = source.indexOf('V.') + 2;
    expect(volar.errors).toEqual([
      expect.objectContaining({
        message: 'Un nom est attendu après `.`',
        pos: cursor - 1,
        end: cursor,
      }),
    ]);
    // La position du curseur mène juste après le point du code produit.
    const at = volar.mappings.find(
      (m) =>
        m.sourceOffsets[0] <= cursor &&
        cursor <= m.sourceOffsets[0] + m.lengths[0],
    )!;
    const generated = at.generatedOffsets[0] + cursor - at.sourceOffsets[0];
    expect(volar.code.slice(generated - 2, generated)).toBe('V.');
    // Ce qui suit reste à sa place dans le `.tsrx`.
    const after = volar.mappings.find(
      (m) => m.sourceOffsets[0] === source.indexOf('ui.a'),
    )!;
    expect(volar.code.slice(after.generatedOffsets[0])).toMatch(/^ui\.a/);
  });

  it('refuse toujours les autres erreurs, et la compilation de production', () => {
    expect(() => compile_to_volar_mappings('const a = ;', 'x.tsrx')).toThrow();
    expect(() => compile(source, 'x.tsrx')).toThrow();
  });
});
