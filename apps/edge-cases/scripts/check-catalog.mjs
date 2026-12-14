// Vérifie la cohérence CATALOG.md ↔ specs : un id marqué ✅/🟡 ou `it.fails`/`it.todo`
// doit avoir un test du même id ; chaque test doit figurer au catalogue ; pas d'id dupliqué.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const specIds = new Map();
const errors = [];
for (const file of walk(join(root, 'src')).filter((f) => f.endsWith('.spec.ts'))) {
  for (const m of readFileSync(file, 'utf8').matchAll(/\b(?:it|proof)(?:\.fails|\.todo)?\(\s*'\[([A-Z]+-\d+)\]/g)) {
    if (specIds.has(m[1])) errors.push(`id de test dupliqué : ${m[1]}`);
    specIds.set(m[1], file);
  }
}

const catalogIds = new Map();
for (const line of readFileSync(join(root, 'CATALOG.md'), 'utf8').split('\n')) {
  const m = /^\| ([A-Z]+-\d+) \|.*\| ([✅🟡❌➖])(.*)\|$/u.exec(line);
  if (!m) continue;
  const [, id, status, rest] = m;
  if (catalogIds.has(id)) errors.push(`id de catalogue dupliqué : ${id}`);
  catalogIds.set(id, status);
  const hasTest = specIds.has(id);
  const needsTest = status === '✅' || status === '🟡' || /`it\.(fails|todo)`/.test(rest);
  if (needsTest && !hasTest) errors.push(`${id} (${status}) n’a pas de test`);
  if (!needsTest && hasTest) errors.push(`${id} (${status}) a un test mais n’est pas marqué couvert`);
}
for (const id of specIds.keys()) if (!catalogIds.has(id)) errors.push(`${id} a un test mais manque au catalogue`);

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`catalogue cohérent : ${catalogIds.size} cas, ${specIds.size} tests`);
