// @vitest-environment node
/**
 * The demo, really built twice with its own Vite config: the style prebuild on,
 * then off. The stylesheet must be the same to the byte, and the sheets the
 * prebuild keeps must be the ones listed here.
 */
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, createLogger } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** Every one of them exports something that is not plain data. */
const KEPT_SHEETS = [
  '../../libs/ai/src/lib/ai-overlay.style.ts',
  '../../libs/ai/src/lib/ai-send-context-chat.style.ts',
  '../../libs/ui/src/decor/art.style.ts',
  '../../libs/ui/src/decor/seasons.art.style.ts',
  '../../libs/ui/src/foundation/herbier.style.ts',
  'src/app/examples/component/css-vars.style.ts',
  'src/app/examples/design-system/components.style.ts',
  'src/app/examples/design-system/foundation.style.ts',
  'src/app/examples/effect-ui/canvas-art.style.ts',
  'src/app/examples/primitives/pixel-art/pixel.style.ts',
  'src/app/examples/routes/view-transitions/view-transitions.style.ts',
  'src/app/ui/status.style.ts',
];

const demo = join(import.meta.dirname, '..');

interface Built {
  /** CSS file name → content. */
  readonly css: Readonly<Record<string, string>>;
  /** What the style plugin logged. */
  readonly logs: readonly string[];
}

let scratch = '';
let prebuilt: Built;
let sources: Built;

const buildDemo = async (prebuild: 'on' | 'off'): Promise<Built> => {
  const outDir = join(scratch, prebuild);
  const logs: string[] = [];
  const logger = createLogger('silent');
  logger.info = (message) => {
    if (message.startsWith('craft-style')) logs.push(message);
  };
  process.env['CRAFT_DEMO_PREBUILD_COMPARISON'] = prebuild;
  await build({
    configFile: join(demo, 'vite.config.ts'),
    customLogger: logger,
    logLevel: 'silent',
    build: { outDir },
  });
  const files = await readdir(outDir, { recursive: true });
  const css: Record<string, string> = {};
  for (const file of files.filter((name) => name.endsWith('.css')).sort()) {
    css[file] = await readFile(join(outDir, file), 'utf8');
  }
  return { css, logs };
};

beforeAll(async () => {
  const environment = { ...process.env };
  scratch = await mkdtemp(join(tmpdir(), 'craft-demo-prebuild-'));
  // Vite takes "production" from NODE_ENV, which the runner sets to "test".
  process.env['NODE_ENV'] = 'production';
  try {
    prebuilt = await buildDemo('on');
    sources = await buildDemo('off');
  } finally {
    for (const name of ['NODE_ENV', 'CRAFT_DEMO_PREBUILD_COMPARISON']) {
      if (environment[name] === undefined) delete process.env[name];
      else process.env[name] = environment[name];
    }
  }
}, 180_000);

afterAll(async () => {
  if (scratch) await rm(scratch, { recursive: true, force: true });
});

describe('the style prebuild of the demo', () => {
  it('keeps exactly the listed sheets', () => {
    // Without a report there is nothing to compare: say so, not "12 missing".
    expect(prebuilt.logs, 'the prebuild did not run').toHaveLength(1);
    const kept = [...(prebuilt.logs[0] ?? '').matchAll(/^ {2}kept (.+?): /gm)]
      .map(([, file]) => file)
      .sort();

    expect(
      kept,
      [
        'The sheets the prebuild keeps changed.',
        'A sheet you added or changed shows up as kept: either make it plain data so that it is replaced',
        '(see "Prebuilt sheets" in apps/docs/guide/style/setup.md), or add it to KEPT_SHEETS in this file.',
        'A listed sheet is gone: remove it from KEPT_SHEETS.',
        'The reasons:',
        ...((prebuilt.logs[0] ?? '').match(/^ {2}kept .*$/gm) ?? []),
      ].join('\n'),
    ).toEqual(KEPT_SHEETS);
  });

  it('emits the same CSS, to the byte, with and without it', () => {
    expect(sources.logs, 'the second build ran the prebuild too').toEqual([]);
    // A CSS file is named after a hash of its content: contents are compared
    // first, or the names alone would fail and not say where they differ.
    const contents = (built: Built) =>
      Object.entries(built.css)
        .map(([file, css]) => [file.replace(/-[\w-]{8}\.css$/, ''), css])
        .sort(([a = ''], [b = '']) => a.localeCompare(b));
    const actual = contents(prebuilt);
    const expected = contents(sources);
    expect(expected.length).toBeGreaterThan(0);
    expect(actual.map(([file]) => file)).toEqual(
      expected.map(([file]) => file),
    );
    expected.forEach(([file, without = ''], index) => {
      const withIt = actual[index]?.[1] ?? '';
      let at = 0;
      while (at < without.length && withIt[at] === without[at]) at += 1;
      const around = (css: string) =>
        css.slice(Math.max(0, at - 60), at + 60) || '(nothing)';
      // Compared as a boolean: a diff of two whole stylesheets says nothing.
      expect(
        withIt === without,
        `${file}.css differs from character ${at}.\n with prebuild: ${around(withIt)}\n without:       ${around(without)}`,
      ).toBe(true);
    });
    expect(Object.keys(prebuilt.css)).toEqual(Object.keys(sources.css));
  });
});
