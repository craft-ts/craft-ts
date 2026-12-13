import { readFile, writeFile } from 'node:fs/promises';
const source = new URL('../libs/core/src/lib/diagnostics.ts', import.meta.url);
const target = new URL(
  '../apps/docs/guide/diagnostics/catalog.md',
  import.meta.url,
);
const text = await readFile(source, 'utf8');
const entries = [
  ...text.matchAll(
    /\{\s*code: '([^']+)',\s*title: '([^']+)',\s*cause: '([^']+)',\s*solution: '([^']+)',\s*example: (['"])(.*?)\5,\s*\}/gs,
  ),
];
if (!entries.length) throw new Error('No diagnostics parsed');
const doc = `<!-- Generated file. Run node tools/generate-diagnostics-docs.mjs. -->\n# CraftTS diagnostic catalogue\n\nUse \`craft-ts diagnostics <CODE>\` for one entry; omit CODE to list all.\n\n${entries.map(([, code, title, cause, solution, , example]) => `## ${code}: ${title}\n\n**Cause:** ${cause}\n\n**Solution:** ${solution}\n\n**Example:** \`${example}\`\n`).join('\n')}`;
if (process.argv.includes('--check')) {
  const current = await readFile(target, 'utf8').catch(() => '');
  if (current !== doc)
    throw new Error('Diagnostic documentation is stale; run the generator.');
} else await writeFile(target, doc);
