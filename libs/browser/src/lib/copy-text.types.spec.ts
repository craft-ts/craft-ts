/** Where a failure of `copyText` is counted. Checked by `typecheck-spec`. */
import {
  assertExhaustiveRouteExceptions,
  asyncProcess,
  catchTag,
  craftGen,
  craftMethod,
  craftRoute,
  craftRoutes,
  mutation,
  retry,
} from '@craft-ts/core';
import {
  craftComponent,
  loadCraftComponent,
  p,
  type ComponentInitializationExceptionsOf,
} from '@craft-ts/component';
import { describe, expectTypeOf, it } from 'vitest';
import { copyText } from '../index';

type Tags =
  | 'CLIPBOARD_DENIED'
  | 'CLIPBOARD_UNAVAILABLE'
  | 'CLIPBOARD_WRITE_FAILED';

// Type-only: nothing here runs.
const methods = () => {
  // @ts-expect-error copyText awaits: a craftMethod refuses it
  craftMethod('copy', function* () {
    return yield* copyText('a');
  });
};

function* loaders() {
  const process = yield* asyncProcess('process', {
    method: (text: string) => text,
    loader: craftGen(function* ({ params }) {
      return yield* copyText(params);
    }),
  });
  const partly = yield* mutation('partly', {
    method: (text: string) => text,
    loader: craftGen(function* ({ params }) {
      return yield* copyText(params).pipe(
        retry({ times: 1, while: ['CLIPBOARD_WRITE_FAILED'] }),
        catchTag('CLIPBOARD_DENIED', function* ({ payload }) {
          // Only the technical tags of core have a typed payload here.
          expectTypeOf(payload).toBeUnknown();
          return null;
        }),
      );
    }),
  });
  const all = (yield* process.exceptions()).loader?._tag;
  const left = (yield* partly.exceptions()).loader?._tag;
  expectTypeOf(all).toEqualTypeOf<Tags | undefined>();
  expectTypeOf(left).toEqualTypeOf<
    Exclude<Tags, 'CLIPBOARD_DENIED'> | undefined
  >();
  const failure = (yield* process.exceptions()).loader;
  if (failure?._tag === 'CLIPBOARD_DENIED')
    expectTypeOf(failure.payload).toEqualTypeOf<{ cause: unknown }>();
  if (all) {
    // @ts-expect-error CLIPBOARD_WRITE_FAILED has no message
    const messages: Record<typeof all, string> = {
      CLIPBOARD_DENIED: 'Copy refused',
      CLIPBOARD_UNAVAILABLE: 'Copy is not available',
    };
    return messages;
  }
  return undefined;
}

const handlers = () => {
  const ok = function* () {
    return null;
  };
  copyText('a').pipe(
    catchTag.exhaustive({
      CLIPBOARD_DENIED: ok,
      CLIPBOARD_UNAVAILABLE: ok,
      CLIPBOARD_WRITE_FAILED: ok,
    }),
  );
  copyText('a').pipe(
    // @ts-expect-error CLIPBOARD_WRITE_FAILED is forgotten
    catchTag.exhaustive({
      CLIPBOARD_DENIED: ok,
      CLIPBOARD_UNAVAILABLE: ok,
    }),
  );
  copyText('a').pipe(
    // @ts-expect-error a tag copyText cannot raise
    catchTag('CLIPBOARD_DENID', ok),
  );
  copyText('a').pipe(
    // @ts-expect-error a tag copyText cannot raise
    retry({ times: 1, while: ['CLIPBOARD_DENID'] }),
  );
};

const OnMount = craftComponent('CopyOnMount', function* () {
  yield* asyncProcess('copy', {
    params: () => 'a',
    loader: craftGen(function* ({ params }) {
      return yield* copyText(params);
    }),
  });
  return p('');
});

const routes = () => {
  const { copyOnMountRoutes } = craftRoutes('copyOnMount', [
    craftRoute(
      'mount',
      loadCraftComponent(async () => OnMount),
    ),
  ]);
  // @ts-expect-error the clipboard failures have no handler
  assertExhaustiveRouteExceptions(copyOnMountRoutes);
};

describe('copyText failures in the types', () => {
  it('are counted where the rest of the project counts them', () => {
    expectTypeOf<
      ComponentInitializationExceptionsOf<typeof OnMount>
    >().toEqualTypeOf<Tags>();
    expectTypeOf([methods, loaders, handlers, routes]).toBeArray();
  });
});
