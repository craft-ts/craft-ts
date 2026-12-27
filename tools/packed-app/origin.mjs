/**
 * Proves where the code under test came from. The workspace's `node_modules`
 * holds an old `@craft-ts/dev-tools` from npm and links to sources: none of it
 * may be what the checks read.
 */
import { join, sep } from 'node:path';

const craft = /[/\\](?:@craft-ts|libs|packages)[/\\]/;

/** `files` that look like a Craft package and are not the installed one. */
export function foreignCraftFiles(files, consumer) {
  const installed = join(consumer, 'node_modules', '@craft-ts') + sep;
  const app = join(consumer, 'src') + sep;
  return files.filter(
    (file) =>
      craft.test(file) && !file.startsWith(installed) && !file.startsWith(app),
  );
}

/** Fails unless every name in `expected` was read, from the consumer only. */
export function assertCraftOrigin(files, consumer, expected, label) {
  const foreign = foreignCraftFiles(files, consumer);
  if (foreign.length > 0) {
    throw new Error(
      `${label} read Craft code from outside the installed packages:\n${foreign.slice(0, 10).join('\n')}`,
    );
  }
  const unread = expected.filter(
    (name) =>
      !files.some((file) =>
        file.startsWith(join(consumer, 'node_modules', name) + sep),
      ),
  );
  if (unread.length > 0) {
    throw new Error(`${label} never read ${unread.join(', ')}.`);
  }
}
