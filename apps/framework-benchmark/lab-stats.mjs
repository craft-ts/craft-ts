// Reading rules shared by the labs, and a reader of their reports:
//   node lab-stats.mjs <report.json> <reference label>   (page-lab.mjs or lab.mjs)
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};

/** Relative difference of the medians, with a bootstrapped 95% interval. */
export function compare(reference, candidate, draws = 4000) {
  let seed = 42;
  const pick = (values) => {
    seed = (seed * 48271) % 2147483647;
    return values[seed % values.length];
  };
  const resample = (values) => median(values.map(() => pick(values)));
  const ratio = median(candidate) / median(reference) - 1;
  const spread = Array.from(
    { length: draws },
    () => resample(candidate) / resample(reference) - 1,
  ).sort((a, b) => a - b);
  const low = spread[Math.floor(draws * 0.025)];
  const high = spread[Math.floor(draws * 0.975)];
  const percent = (value) =>
    `${value < 0 ? '−' : '+'}${Math.abs(value * 100).toFixed(1)}`;
  return {
    ratio,
    low,
    high,
    text: `${percent(ratio)} % [${percent(low)} ; ${percent(high)}]`,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [, , file, reference] = process.argv;
  const { cases } = JSON.parse(await readFile(file, 'utf8'));
  for (const { scale, scenario, samples } of cases) {
    console.log(
      scale === undefined ? JSON.stringify(scenario) : `scale ${scale}`,
    );
    const columns = Object.keys(samples[reference][0]).filter(
      (key) => key !== 'nodes',
    );
    console.table(
      Object.fromEntries(
        Object.keys(samples)
          .filter((label) => label !== reference)
          .map((label) => [
            label,
            Object.fromEntries(
              columns.map((column) => [
                column,
                compare(
                  samples[reference].map((run) => run[column]),
                  samples[label].map((run) => run[column]),
                ).text,
              ]),
            ),
          ]),
      ),
    );
  }
}
