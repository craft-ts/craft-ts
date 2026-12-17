export const backends = ['none', 'promise'];
export const features = ['none', 'strict'].flatMap((i18n) =>
  ['none', 'basic'].map((designSystem) => ({ i18n, designSystem })),
);

export const cells = backends.flatMap((backendRuntime) =>
  features.map((feature) => ({
    backendRuntime,
    ...feature,
  })),
);

const completeFeatures = {
  i18n: 'strict',
  designSystem: 'basic',
};

// Two runtime combinations plus the four feature combinations on the minimal
// starter, with the fully-enabled cell shared by both groups.
export const releaseCells = [
  ...backends.map((backendRuntime) => ({
    backendRuntime,
    ...completeFeatures,
  })),
  ...features.slice(0, -1).map((feature) => ({
    backendRuntime: 'none',
    ...feature,
  })),
];

export const profiles = {
  static: cells,
  smoke: releaseCells,
  release: cells,
  full: cells,
};

export function cellsForProfile(profile, cellNumber = 0) {
  const profileCells = profiles[profile];
  if (!profileCells)
    throw new Error(`Unknown generated starter profile "${profile}".`);
  if (cellNumber > 0)
    return cells.filter((_cell, index) => index + 1 === cellNumber);
  return profileCells;
}
