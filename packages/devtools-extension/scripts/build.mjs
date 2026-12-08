// Builds the unpacked extension into dist/packages/devtools-extension: the
// extension pages in one multi-entry Vite build, then each script the
// browser loads directly as its own IIFE (see vite.config.ts).
import { build } from 'vite';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const configFile = resolve(root, 'vite.config.ts');
const outDir = resolve(root, '../../dist/packages/devtools-extension');
const scripts = ['service-worker', 'content-script', 'page-agent'];

delete process.env.CRAFT_EXTENSION_SCRIPT;
await build({ configFile });
for (const script of scripts) {
  process.env.CRAFT_EXTENSION_SCRIPT = script;
  await build({ configFile });
}
delete process.env.CRAFT_EXTENSION_SCRIPT;

// The manifest must only name files the build produced.
const manifest = JSON.parse(
  readFileSync(resolve(outDir, 'manifest.json'), 'utf8'),
);
const referenced = [
  manifest.devtools_page,
  manifest.background.service_worker,
  ...manifest.content_scripts.flatMap((entry) => entry.js),
  ...Object.values(manifest.icons),
  'panel.html',
];
const missing = referenced.filter((file) => !existsSync(resolve(outDir, file)));
if (missing.length > 0) {
  throw new Error(`The extension build is missing ${missing.join(', ')}.`);
}
console.log(`CraftTS DevTools extension built in ${outDir}`);
