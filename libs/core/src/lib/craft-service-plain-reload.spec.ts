import type { Equal, Expect } from 'test-type';
import { BrowserLocationService } from './browser-boundaries';
import { craftMethod } from './craft-method';
import { craftExpose } from './craft-primitive-gen';
import { craftService } from './craft-service';
import { craftUse } from './craft-use';
import { CraftTestBed } from './host/craft-test-bed';

const plainReload = craftService(
  { name: 'PlainReload', providedIn: 'global' },
  function* () {
    yield* craftExpose('reload', () => 'reloaded');
    yield* craftMethod('refresh', (value: number) => value + 1);
  },
);

describe('a service member named reload or refresh', () => {
  it('runs at once', () => {
    const service = CraftTestBed.runInCraftContext(() =>
      craftUse(plainReload.PlainReload()),
    );
    expect(service.reload()).toBe('reloaded');
    expect(craftUse(service.refresh(1))).toBe(2);
  });

  it('is typed as the plain method it is', () => {
    function* consumer() {
      const service = yield* plainReload.PlainReload();
      const location = yield* BrowserLocationService();
      type _Reload = Expect<Equal<typeof service.reload, () => 'reloaded'>>;
      type _Location = Expect<Equal<typeof location.reload, () => void>>;
      type _Refresh = Expect<
        Equal<
          ReturnType<typeof service.refresh> extends Generator<
            never,
            Generator,
            unknown
          >
            ? true
            : false,
          false
        >
      >;
    }
    void consumer;
  });
});
