/**
 * `expectStableLayout`: the proof that a loading feedback does not move the
 * page, for the `layout-stable:<component>.<sources>#<phase>` obligations.
 *
 * ```ts
 * await expectStableLayout(page, async () => {
 *   await page.getByRole('button', { name: 'Actualiser' }).click();
 *   await expect(page.getByText('Chargement…')).toBeVisible();
 *   await expect(page.getByText('Chargement…')).toBeHidden();
 * }, { shows: ['layout-stable:loadingLab.dailySales+dailyVolume#loading'] });
 * ```
 *
 * It watches `layout-shift` entries for the length of the scenario and fails
 * above `maxCls` (default 0). Two details a naive measure gets wrong:
 *
 * - **Shifts right after an input count.** The standard CLS ignores a shift
 *   within 500 ms of a click (`hadRecentInput`), and a feedback that appears
 *   because of that click is precisely what is measured here: ignoring them
 *   would prove 0 for the very shift we look for. Opt back in with
 *   `ignoreRecentInput: true`.
 * - **A feedback never seen proves nothing.** Which feedback was really shown
 *   is told by the renderer (`__craftShownFeedback`, filled only while a test
 *   listens); only those sites get a proof. A load too fast to be on screen
 *   emits none, and `shows` fails the test if a site you expect did not show.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, relative, resolve } from 'node:path';
import { test } from '@playwright/test';
import { layoutStableId } from './layout-feedback-sites.ts';
import {
  LAYOUT_PROOF_DIRECTORY,
  type LayoutProofFile,
} from './layout-proof-index.ts';

/** The part of Playwright's `Page` the probe needs. */
export type LayoutProofPage = {
  evaluate<R, A>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<R>;
  evaluate<R>(fn: () => R | Promise<R>): Promise<R>;
};

export type StableLayoutOptions = {
  /** Largest cumulative shift tolerated. Default 0. */
  readonly maxCls?: number;
  /** Count the shifts the browser flags `hadRecentInput` too? Default: they count. */
  readonly ignoreRecentInput?: boolean;
  /** Obligations the scenario must show: the test fails if one never appeared. */
  readonly shows?: readonly string[];
};

export type StableLayoutMeasure = {
  readonly cls: number;
  readonly shifts: readonly {
    readonly value: number;
    readonly hadRecentInput: boolean;
    readonly sources: readonly string[];
  }[];
  readonly shown: readonly string[];
};

/** What the probe hands back when it stops. */
type RawMeasure = {
  readonly shifts: StableLayoutMeasure['shifts'];
  readonly shown: readonly {
    readonly component?: string;
    readonly sources: readonly string[];
    readonly phase: string;
  }[];
};

declare global {
  // The renderer fills `__craftShownFeedback` while a test listens; the probe
  // installed by `startLayoutMeasure` lives next to it.
  // eslint-disable-next-line no-var
  var __craftShownFeedback: RawMeasure['shown'][number][] | undefined;
  // eslint-disable-next-line no-var
  var __craftLayoutProbe: { stop: () => RawMeasure } | undefined;
}

/** Starts watching: shifts from now on, and the feedback shown from now on. */
export async function startLayoutMeasure(page: LayoutProofPage): Promise<void> {
  await page.evaluate(() => {
    const host = globalThis;
    const since = performance.now();
    const shifts: StableLayoutMeasure['shifts'][number][] = [];
    host.__craftShownFeedback = [];
    const collect = (entries: PerformanceEntryList) => {
      for (const raw of entries) {
        const entry = raw as PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
          sources?: { node?: Node | null }[];
        };
        if (entry.startTime < since) continue;
        shifts.push({
          value: entry.value,
          hadRecentInput: entry.hadRecentInput,
          sources: (entry.sources ?? []).map((source) => {
            const element = source.node as Element | null | undefined;
            return element?.tagName
              ? `${element.tagName.toLowerCase()}${element.className ? '.' + String(element.className).split(' ')[0] : ''}`
              : '?';
          }),
        });
      }
    };
    // `buffered` replays what happened before; those shifts are the page
    // load's, not the scenario's, and `since` drops them.
    const observer = new PerformanceObserver((list) =>
      collect(list.getEntries()),
    );
    observer.observe({ type: 'layout-shift', buffered: true });
    host.__craftLayoutProbe = {
      stop: () => {
        collect(observer.takeRecords());
        observer.disconnect();
        return {
          shifts,
          shown: host.__craftShownFeedback ?? [],
        };
      },
    };
  });
}

/** Stops watching, after two frames so that the last shifts are delivered. */
export async function stopLayoutMeasure(
  page: LayoutProofPage,
  ignoreRecentInput = false,
): Promise<StableLayoutMeasure> {
  await page.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
  );
  const raw = await page.evaluate((): RawMeasure | undefined => {
    const probe = globalThis.__craftLayoutProbe;
    globalThis.__craftShownFeedback ??= [];
    return probe?.stop();
  });
  if (!raw) throw new Error('expectStableLayout: the probe was not started.');
  const counted = raw.shifts.filter(
    (shift) => !(ignoreRecentInput && shift.hadRecentInput),
  );
  return {
    cls: counted.reduce((total, shift) => total + shift.value, 0),
    shifts: raw.shifts,
    shown: [
      ...new Set(
        raw.shown.flatMap(({ component, sources, phase }) =>
          component ? [layoutStableId(component, sources, phase)] : [],
        ),
      ),
    ].sort(),
  };
}

export async function expectStableLayout(
  page: LayoutProofPage,
  scenario: () => Promise<void>,
  options: StableLayoutOptions = {},
): Promise<StableLayoutMeasure> {
  const maxCls = options.maxCls ?? 0;
  await startLayoutMeasure(page);
  try {
    await scenario();
  } catch (error) {
    // Stop the observer; the scenario's own error is the one reported.
    await stopLayoutMeasure(page).catch(() => undefined);
    throw error;
  }
  const measure = await stopLayoutMeasure(page, options.ignoreRecentInput);
  return finish(measure, maxCls, options);
}

function finish(
  measure: StableLayoutMeasure,
  maxCls: number,
  options: StableLayoutOptions,
): StableLayoutMeasure {
  const missing = (options.shows ?? []).filter(
    (id) => !measure.shown.includes(id),
  );
  if (missing.length > 0)
    throw new Error(
      `expectStableLayout: these feedbacks never showed during the scenario, so nothing was measured for them:\n${missing.join('\n')}\nShown: ${measure.shown.join(', ') || 'nothing'}. Slow the request down.`,
    );
  if (measure.cls > maxCls)
    throw new Error(
      `Layout moved: CLS ${measure.cls.toFixed(4)} > ${maxCls} while ${measure.shown.join(', ') || 'no feedback'} showed.\n${JSON.stringify(measure.shifts, null, 2)}`,
    );
  if (measure.shown.length > 0) writeProof(measure.shown);
  return measure;
}

function writeProof(shown: readonly string[]): void {
  const info = test.info();
  const appDir = resolve(info.project.testDir, '..');
  const file = relative(appDir, info.file).split('\\').join('/');
  const proof: LayoutProofFile = {
    version: 1,
    file,
    test: info.titlePath.slice(1).join(' > '),
    trace: {
      steps: shown.map((id) => ({
        key: id,
        kind: 'layout',
        detail: { behavior: id, outcome: 'stable' },
      })),
    },
  };
  const name = createHash('sha1')
    .update(`${file}\n${proof.test}`)
    .digest('hex')
    .slice(0, 16);
  const path = resolve(appDir, LAYOUT_PROOF_DIRECTORY, `${name}.json`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(proof, null, 2)}\n`);
}
