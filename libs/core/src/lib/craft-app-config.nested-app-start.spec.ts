import { CraftTestBed } from './host/craft-test-bed';
import { describe, expect, it } from 'vitest';
import { craftService, onAppStart, runServiceAppStart } from './craft-service';
import { craftUse } from './craft-use';

// A file of its own: an `appStart: true` service is registered for the whole
// process, so this one, which throws, would be started by every later
// `craftAppConfig` of the same file.
describe('craftAppConfig appStart', () => {
  it('should reject nested onAppStart declarations inside generator callbacks', () => {
    const { NestedAppStart } = craftService(
      {
        name: 'NestedAppStart',
        providedIn: 'global',
        appStart: true,
      },
      function* () {
        yield* onAppStart(function* () {
          yield* onAppStart(() => undefined) as Generator<any, void, unknown>;

          return undefined;
        });
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const service = craftUse(NestedAppStart());

      expect(() => runServiceAppStart(NestedAppStart, service)).toThrow(
        'onAppStart(...) generator callbacks cannot declare onAppStart(...) recursively.',
      );
    });
  });
});
