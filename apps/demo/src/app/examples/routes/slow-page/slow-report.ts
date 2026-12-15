import {
  craftException,
  craftService,
  craftMethod,
  craftSleep,
  CraftTemporalRuntime,
  query,
  state,
} from '@craft-ts/core';

// Every second report generated in a session finds nothing to report (a quiet
// day), so the `REPORT_EMPTY` path of the slow-page demo is a real outcome of
// the loader, not dead code.
// The slow report, a cached global query. "An empty report is an error" is a
// property of the REPORT itself, so the loader decides it: every consumer of the
// query (the route's `holdUntil`, the page) sees the same exception — no
// fallback value is injected in the navigation.
export const { SlowReport } = craftService(
  { name: 'SlowReport', providedIn: 'global' },
  function* () {
    // How many reports were generated: the one thing a loader may not keep in a
    // module variable.
    const generated = yield* state('generated', 0, function* ({ update }) {
      yield* craftMethod('count', () => update((value) => value + 1));
    });
    yield* query('slowReport', {
      params: () => true,
      loader: function* () {
        yield* craftSleep(1500);
        yield* generated.count();
        const totalUsers = (yield* generated()) % 2 === 1 ? 1234 : 0;
        if (totalUsers === 0) {
          return craftException({ _tag: 'REPORT_EMPTY' });
        }
        return {
          generatedAt: new Date(
            yield* CraftTemporalRuntime.dateNow(),
          ).toLocaleTimeString(),
          totalUsers,
        };
      },
    });
  },
);
