import { randomUUID } from 'node:crypto';
import { captureVisualApp } from '@craft-ts/style-testing/visual-app/playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type TestInfo } from '@playwright/test';
import {
  applyScenario,
  clipOf,
  collectCapture,
  determinismScript,
  metadataFromScope,
  replayFidelity,
  snapshotPage,
} from '@craft-ts/style-testing';
import { reviewAttestConfig } from '../review-attest.config.ts';

const DESIGN_SYSTEM_COMPONENT =
  'component:apps/demo/src/app/examples/design-system/design-system-demo.ts:designSystemDemo';
// The Nx target runs from `apps/demo`, `attest:visual:capture` from the root.
const WORKSPACE_ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const REQUESTED_REPORT = process.env['CRAFT_VISUAL_REPORT'];

const reportPathFor = (testInfo: TestInfo): string =>
  REQUESTED_REPORT
    ? resolve(REQUESTED_REPORT)
    : testInfo.outputPath('visual-report.json');

const imagePathFor = (
  _testInfo: TestInfo,
  reportPath: string,
  imageName: string,
): string => join(dirname(reportPath), imageName);

const designSystemMatrix = () => {
  const matrix = reviewAttestConfig.visual?.matrices[0];
  if (!matrix || !('scenarios' in matrix)) {
    throw new Error(
      'review-attest.config.ts must declare the design-system matrix.',
    );
  }
  return matrix;
};

const visualAppConfig = () => {
  const appConfig = reviewAttestConfig.visual?.app;
  if (!appConfig) throw new Error('Missing application capture config.');
  return appConfig;
};

test('writes CLI-ready visual evidence from a real demo route', async ({
  browser,
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await page.addInitScript(determinismScript());

  const publishedReportPath = reportPathFor(testInfo);
  const reportPath = join(
    dirname(publishedReportPath),
    `matrices-${randomUUID()}`,
    basename(publishedReportPath),
  );
  await mkdir(dirname(reportPath), { recursive: true });

  const captures = [];
  const matrix = designSystemMatrix();
  for (const scenario of matrix.scenarios) {
    // Reset the implicit base cell before every scenario. Desktop Chrome is
    // wider than `md`, so relying on its default would make `base` and
    // `viewport=md` two names for the same render — false coverage.
    await page.setViewportSize({ width: 375, height: 900 });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/design-system');
    await applyScenario(page, scenario, {
      target: '[data-testid="design-system"]',
      height: 900,
    });

    const root = page.locator('[data-testid="design-system"]');
    await expect(root).toBeVisible();
    const { digest, scope } = await collectCapture(page, {
      root: '[data-testid="design-system"]',
      intrinsic: ['[data-testid="design-system"]'],
    });
    expect(digest.nodes.length).toBeGreaterThan(10);

    const imageName = `design-system-${scenario.id.replace(/[^a-z0-9]+/gi, '-')}.png`;
    const imagePath = imagePathFor(testInfo, reportPath, imageName);

    // The region, not the element. An element screenshot starts inside the
    // shell's padding and slices whatever overlaps its edge — the fixed
    // "Clear cache" button, here — so the reviewer compares a picture that
    // never existed against a page that does.
    const clip = clipOf(scope.region);
    await page.screenshot({ path: imagePath, clip, fullPage: true });

    // The frozen document, beside the picture. It is what lets a reviewer
    // point at a node instead of at pixels, and it is checkable — see below.
    const snapshot = await snapshotPage(page, {
      root: '[data-testid="design-system"]',
    });
    const snapshotName = imageName.replace(/\.png$/, '.snapshot.html');
    await writeFile(
      imagePathFor(testInfo, reportPath, snapshotName),
      snapshot.html,
      'utf8',
    );

    const colorScheme: 'dark' | 'light' = scenario.id.includes('scheme=dark')
      ? 'dark'
      : 'light';
    captures.push({
      snapshot: snapshotName,
      ...(snapshot.risks.length > 0 ? { snapshotRisks: snapshot.risks } : {}),
      component: DESIGN_SYSTEM_COMPONENT,
      scenario: scenario.id,
      digest,
      image: basename(imagePath),
      metadata: {
        ...metadataFromScope(scope),
        viewport: scope.viewport,
        screenshot: { width: clip.width, height: clip.height },
        colorScheme,
        browser: {
          name: browser.browserType().name(),
          version: browser.version(),
        },
        target: '[data-testid="design-system"]',
      },
    });
  }

  // Fidelity, verified rather than assumed: the frozen document is replayed in
  // a window that disagrees with the capture on both axes, re-measured, and
  // compared with the digest the ledger will hold. A replay that measures
  // differently is a replay a reviewer would judge instead of the real thing.
  const auditor = await browser.newPage();
  for (const capture of captures) {
    // The captured width, not the reviewer's. A snapshot freezes the styles,
    // not the box the page lays itself out in: this route is fluid, so
    // replaying it at 1280 gives a 1152px component instead of a 247px one.
    // The colour scheme *is* flipped, because that one must be frozen — it is
    // a media query, and re-evaluating it is what would silently turn a dark
    // scenario light.
    await auditor.setViewportSize(capture.metadata.viewport);
    await auditor.emulateMedia({
      colorScheme: capture.metadata.colorScheme === 'dark' ? 'light' : 'dark',
    });
    await auditor.setContent(
      await readFile(
        imagePathFor(testInfo, reportPath, capture.snapshot as string),
        'utf8',
      ),
    );
    const replayed = await collectCapture(auditor, {
      root: '[data-testid="design-system"]',
    });
    const fidelity = replayFidelity(replayed.digest, capture.digest);
    expect(fidelity.report.join('\n'), `replay of '${capture.scenario}'`).toBe(
      '',
    );
  }
  await auditor.close();

  const report = await captureVisualApp({
    browser,
    config: visualAppConfig(),
    baseURL: new URL(page.url()).origin,
    rootDir: resolve(WORKSPACE_ROOT),
    tsconfigPath: 'apps/demo/tsconfig.graph.json',
    reportPath: publishedReportPath,
    additionalCaptures: captures.map((capture) => ({
      ...capture,
      image: relative(
        dirname(publishedReportPath),
        join(dirname(reportPath), capture.image),
      ),
      snapshot: relative(
        dirname(publishedReportPath),
        join(dirname(reportPath), capture.snapshot),
      ),
    })),
  });

  await testInfo.attach('visual-report', {
    path: publishedReportPath,
    contentType: 'application/json',
  });

  expect(
    report.captures
      .filter((capture) => !capture.application)
      .map((capture) => capture.scenario)
      .sort(),
  ).toEqual(['base', 'scheme=dark', 'scheme=dark+viewport=md', 'viewport=md']);
  expect(report.captures.filter((capture) => capture.application)).toHaveLength(
    4,
  );
});
