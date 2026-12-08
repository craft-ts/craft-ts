import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'vite';
import {
  evidenceHash,
  parseLedger,
  serialiseLedger,
  statusOf,
  visualEvidence,
  withAttestations,
  type Attestation,
  type Ledger,
  type SubjectObservation,
} from '@craft-ts/attest';
import {
  applyScenario,
  collectLayoutDigest,
  observeCaptures,
  visualMatrix,
  type ScenarioCapture,
} from '@craft-ts/style-testing';
import { badge } from '../src/badge.style.ts';

/**
 * Produces and verifies a style attestation for an application that has no
 * CraftTS renderer: the scenario matrix comes from the sheet, the digest from
 * a real browser, the verdicts go to the `@craft-ts/attest` ledger.
 *
 * What a CraftTS app gets from the code graph — the component's fingerprint —
 * is computed here from the files that make the component.
 */
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'http://style-vanilla.test';
const TARGET = '#app > span:first-child';
const COMPONENT = 'apps/style-vanilla/src/badge.ts';

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
};

let files: ReadonlyMap<string, string | Uint8Array>;

test.beforeAll(async () => {
  const result = await build({
    configFile: join(appRoot, 'vite.config.ts'),
    logLevel: 'silent',
    build: { write: false },
  });
  files = new Map(
    (Array.isArray(result) ? result : [result])
      .flatMap((entry) => ('output' in entry ? entry.output : []))
      .map((file) => [
        `/${file.fileName}`,
        file.type === 'asset' ? file.source : file.code,
      ]),
  );
});

/** Serves the in-memory production build to the page. */
async function open(page: Page, override?: string): Promise<void> {
  await page.route(`${ORIGIN}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const name = path === '/' ? '/index.html' : path;
    const body = files.get(name);
    if (body === undefined) return route.fulfill({ status: 404 });
    return route.fulfill({
      contentType: CONTENT_TYPES[name.slice(name.lastIndexOf('.'))],
      body: typeof body === 'string' ? body : Buffer.from(body),
    });
  });
  await page.goto(`${ORIGIN}/`);
  await page.locator(TARGET).waitFor();
  if (override) await page.addStyleTag({ content: override });
}

/** Every scenario the sheet can produce, each captured on a fresh page. */
async function captureMatrix(
  page: Page,
  override?: string,
): Promise<ScenarioCapture[]> {
  const captures: ScenarioCapture[] = [];
  for (const scenario of visualMatrix(badge)) {
    await open(page, override);
    await applyScenario(page, scenario, { target: TARGET });
    captures.push({
      scenario,
      digest: await collectLayoutDigest(page, { root: TARGET }),
    });
  }
  return captures;
}

const fingerprintOf = async (...paths: readonly string[]): Promise<string> =>
  evidenceHash(
    (
      await Promise.all(
        paths.map((path) => readFile(join(appRoot, path), 'utf8')),
      )
    ).join('\n'),
  );

const observe = (
  captures: readonly ScenarioCapture[],
  fingerprint: string,
): readonly SubjectObservation[] =>
  observeCaptures(
    { component: COMPONENT, fingerprint, captures },
    visualEvidence,
  ).map((observation) => ({ ...observation, assumptions: [] }));

/** A person looked at every scenario and accepted it. */
const accept = (observations: readonly SubjectObservation[]): Ledger =>
  withAttestations(
    new Map(),
    observations.map(
      (observation): Attestation => ({
        subject: observation.subject,
        kind: observation.kind,
        fingerprint: observation.fingerprint,
        evidence: observation.evidence,
        verdict: 'ok',
        assumptions: [],
        by: 'reviewer',
        at: '2026-12-08T00:00:00.000Z',
        toolVersion: 'style-vanilla',
      }),
    ),
  );

const states = (ledger: Ledger, observations: readonly SubjectObservation[]) =>
  Object.fromEntries(
    observations.map((observation) => [
      observation.subject,
      statusOf(ledger, observation).state,
    ]),
  );

test('a style attestation is produced and verified without CraftTS', async ({
  page,
}) => {
  const fingerprint = await fingerprintOf('src/badge.ts', 'src/badge.style.ts');
  const captured = await captureMatrix(page);

  // The matrix is the sheet's own contract: the base state and the one tone
  // the sheet varies on.
  expect(captured.map((capture) => capture.scenario.id)).toEqual([
    'base',
    'tone=danger',
  ]);
  // The digest read the emitted CSS: the badge is painted, and the danger
  // tone paints it differently.
  const [base, danger] = captured.map((capture) =>
    capture.digest.nodes.map((node) => node.styles['background-color']),
  );
  expect(base?.some((colour) => colour !== 'rgba(0, 0, 0, 0)')).toBe(true);
  expect(danger).not.toEqual(base);

  const observations = observe(captured, fingerprint);
  expect(observations.map((observation) => observation.subject)).toEqual([
    `visual:${COMPONENT}#base`,
    `visual:${COMPONENT}#tone=danger`,
  ]);

  // Produce: the accepted verdicts, written and read back as the ledger file.
  const written = serialiseLedger(accept(observations));
  const { ledger, rejected } = parseLedger(written);
  expect(rejected).toEqual([]);

  // Verify: the same render is current.
  expect(
    Object.values(
      states(ledger, observe(await captureMatrix(page), fingerprint)),
    ),
  ).toEqual(['current', 'current']);

  // The code moved and the render did not: carried forward, no human needed.
  expect(
    Object.values(states(ledger, observe(captured, `${fingerprint}-edited`))),
  ).toEqual(['renewed', 'renewed']);

  // The sheet was edited — its fingerprint moved — and the badge now renders
  // differently: every scenario goes back to a person.
  const edit = `${TARGET} { padding-inline: 3rem !important }`;
  const regressed = await captureMatrix(page, edit);
  expect(
    Object.values(
      states(
        ledger,
        observe(regressed, evidenceHash(`${fingerprint}\n${edit}`)),
      ),
    ),
  ).toEqual(['review', 'review']);
});
