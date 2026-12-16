import {
  craftException,
  craftService,
  craftSleep,
  CraftTemporalRuntime,
  query,
} from '@craft-ts/core';

// The slow reports, cached global queries. "An empty report is an error" is a
// property of the REPORT itself, so the loader decides it: every consumer of the
// query (the route's `holdUntil`, the page) sees the same exception — no
// fallback value is injected in the navigation.
//
// Two reports, so each outcome is reachable by a navigation and not by luck:
// `slowReport` always finds users (`/slow-page`), `quietReport` always finds
// none (`/slow-page/quiet`, a quiet day), which exercises `REPORT_EMPTY`.
export const { SlowReport } = craftService(
  { name: 'SlowReport', providedIn: 'global' },
  function* () {
    yield* query('slowReport', {
      params: () => true,
      loader: function* () {
        yield* craftSleep(1500);
        return {
          generatedAt: new Date(
            yield* CraftTemporalRuntime.dateNow(),
          ).toLocaleTimeString(),
          totalUsers: 1234,
        };
      },
    });
    yield* query('quietReport', {
      params: () => true,
      loader: function* () {
        yield* craftSleep(1500);
        return craftException({ _tag: 'REPORT_EMPTY' });
      },
    });
  },
);
