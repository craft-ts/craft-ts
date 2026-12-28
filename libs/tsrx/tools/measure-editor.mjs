// Le serveur de langage de TypeScript 7 (`tsrs --lsp`), piloté sur une vraie
// page : erreurs en direct, survol, complétion, définition, renommage. Rien
// n'est écrit sur le disque : les modifications ne vivent que dans le serveur.
// Usage : node libs/tsrx/tools/measure-editor.mjs [orders|tasks]
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { start } from './lsp-client.mjs';
import { pages } from './editor-pages.mjs';
import { replaced } from './replaced.mjs';

const name = process.argv[2] ?? 'orders';
const { page, errors, hovers, completions, definitions, renames } = pages[name];
const original = readFileSync(page, 'utf8');
const lsp = await start({ runExternalCode: true });
const failures = [];
const check = (ok, label, detail) => {
  if (!ok) failures.push(label);
  console.log(`${ok ? 'ok ' : 'NON'} ${label} : ${detail}`);
};

/** La position (LSP) du `n`-ième caractère de `needle` dans `text`. */
const at = (text, needle, n = 0) => {
  const index = text.indexOf(needle);
  if (index < 0) throw new Error(`introuvable : ${needle}`);
  const lines = text.slice(0, index + n).split('\n');
  return { line: lines.length - 1, character: lines.at(-1).length };
};
const document = (path) => ({ textDocument: { uri: lsp.uri(path) } });
const where = (uri) => relative(process.cwd(), fileURLToPath(uri));
const written = (path, range) =>
  readFileSync(path, 'utf8')
    .split('\n')
    [range.start.line].slice(range.start.character, range.end.character);
const diagnostics = async () =>
  (await lsp.request('textDocument/diagnostic', document(page))).items.filter(
    (item) => item.severity === 1,
  );
const show = (items, text) =>
  items.length
    ? items
        .map(
          (item) =>
            `l.${item.range.start.line + 1}:${item.range.start.character + 1} « ${text.split('\n')[item.range.start.line].slice(item.range.start.character, item.range.end.character)} » ${item.message.split('\n')[0].slice(0, 110)}`,
        )
        .join(' | ')
    : 'aucune';

lsp.open(page);
let items = await diagnostics();
check(items.length === 0, 'page intacte', show(items, original));

for (const { label, from, to, expect } of errors) {
  const text = replaced(original, from, to);
  lsp.change(page, text);
  items = await diagnostics();
  check(
    items.some((item) => expect.test(item.message)),
    `erreur en direct, ${label}`,
    show(items.slice(0, 3), text),
  );
}
lsp.change(page, original);
items = await diagnostics();
check(items.length === 0, 'après correction', show(items, original));

for (const { needle, offset, expect } of hovers) {
  const result = await lsp.request('textDocument/hover', {
    ...document(page),
    position: at(original, needle, offset),
  });
  const value = (result?.contents?.value ?? '').replace(/\s+/g, ' ');
  check(
    expect.test(value),
    `survol de ${needle}`,
    value.slice(0, 110) || 'rien',
  );
}

for (const { label, from, to, after, expect, max = 100 } of completions) {
  const text = from ? replaced(original, from, to) : original;
  lsp.change(page, text);
  const result = await lsp
    .request('textDocument/completion', {
      ...document(page),
      position: at(text, after, after.length),
    })
    .catch((error) => ({ error: error.message }));
  const labels = (result?.items ?? result ?? []).map?.((i) => i.label) ?? [];
  check(
    // Une borne écarte la liste de tous les noms globaux.
    expect.every((wanted) => labels.includes(wanted)) && labels.length < max,
    `complétion, ${label}`,
    result?.error ?? `${labels.length} propositions : ${labels.slice(0, 8)}`,
  );
}
lsp.change(page, original);

for (const { from = page, needle, offset, expect } of definitions) {
  if (from !== page) lsp.open(from);
  const result = await lsp.request('textDocument/definition', {
    ...document(from),
    position: at(readFileSync(from, 'utf8'), needle, offset),
  });
  const targets = [result ?? []].flat().map((target) => {
    const uri = target.uri ?? target.targetUri;
    const range = target.range ?? target.targetSelectionRange;
    return {
      file: where(uri),
      word: written(fileURLToPath(uri), range),
      line: range.start.line + 1,
    };
  });
  check(
    targets.some((t) => t.file.endsWith(expect.file) && t.word === expect.word),
    `définition depuis ${relative('apps/demo/src/app', from)}, ${needle}`,
    targets.map((t) => `${t.file}:${t.line} « ${t.word} »`).join(', ') ||
      'rien',
  );
}

for (const { needle, offset, word, to, files, count, open = [] } of renames) {
  for (const other of open) lsp.open(other);
  const result = await lsp
    .request('textDocument/rename', {
      ...document(page),
      position: at(original, needle, offset),
      newName: to,
    })
    .catch((error) => ({ error: error.message }));
  const edits = result?.documentChanges
    ? result.documentChanges.map((c) => [c.textDocument.uri, c.edits])
    : Object.entries(result?.changes ?? {});
  const all = edits.flatMap(([uri, changes]) =>
    changes.map((edit) => ({
      file: where(uri),
      old: written(fileURLToPath(uri), edit.range),
      line: edit.range.start.line + 1,
    })),
  );
  const touched = [...new Set(all.map((edit) => edit.file))];
  check(
    !result?.error &&
      all.length === count &&
      all.every((edit) => edit.old === word) &&
      files.every((file) => touched.some((t) => t.endsWith(file))),
    `renommage de ${word}`,
    result?.error ??
      (all
        .map(
          (e) =>
            `${e.file.split('/').at(-1)}:${e.line}${e.old === word ? '' : ` « ${e.old} »`}`,
        )
        .join(', ') ||
        'rien'),
  );
}

await lsp.stop();
console.log(`\n${failures.length} échec(s)`);
if (failures.length) process.exitCode = 1;
