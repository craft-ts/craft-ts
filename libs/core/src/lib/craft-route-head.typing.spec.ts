import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  craftRoute,
  type ResolveCraftRouteComponentDeps,
} from './craft-routes';
import { craftRouteHead } from './craft-route-head';
import { craftService } from './craft-service';
import { query } from './query';

class Stub {}

const { Animals } = craftService(
  { name: 'Animals', providedIn: 'global' },
  function* () {
    yield* query('animal', {
      params: () => true,
      loader: async () => ({ name: 'Rex' }),
    });
    yield* query('owner', {
      params: () => true,
      loader: async () => ({ name: 'Ana' }),
    });
  },
);

const { Needed } = craftService(
  { name: 'Needed', providedIn: 'global' },
  function* () {
    yield* query('label', {
      params: () => true,
      loader: async () => ({ text: 'needed' }),
    });
  },
);

describe('head — types', () => {
  it('accepts a settled read of the queries that holdUntil names', () => {
    const route = craftRoute('animals/:id', {
      component: Stub,
      holdUntil: function* () {
        const { animal, owner } = yield* Animals();
        return [animal, owner];
      },
      head: craftRouteHead(function* () {
        const { animal, owner } = yield* Animals();
        const { name } = yield* animal.settledValue();
        const ownerName = (yield* owner.settledValue()).name;
        return { title: `${name} (${ownerName})` };
      }),
    });

    expect(route.path).toBe('animals/:id');
  });

  it('accepts a lang, static or read, and nothing but a string', () => {
    craftRouteHead(function* () {
      return { lang: 'fr' };
    });
    craftRouteHead(function* () {
      const { animal } = yield* Animals();
      return { lang: (yield* animal.settledValue()).name };
    });
    // @ts-expect-error a lang is a string
    craftRouteHead(function* () {
      return { lang: 42 };
    });
  });

  it('asks for a value that may be missing to be handled', () => {
    craftRoute('animals/:id', {
      component: Stub,
      head: craftRouteHead(function* () {
        const { animal } = yield* Animals();
        const value = yield* animal.value();
        // @ts-expect-error `value()` may be undefined
        return { title: value.name };
      }),
    });
  });

  it('accepts a missing value once handled, without holdUntil', () => {
    craftRoute('animals/:id', {
      component: Stub,
      head: craftRouteHead(function* () {
        const { animal } = yield* Animals();
        const value = yield* animal.value();
        return value ? { title: value.name } : {};
      }),
    });
  });

  it('counts the services of head among those of the route', () => {
    const route = craftRoute('animals', {
      component: Stub,
      head: craftRouteHead(function* () {
        const { label } = yield* Needed();
        return { title: (yield* label.value())?.text ?? 'Loading' };
      }),
    });

    type Deps =
      ResolveCraftRouteComponentDeps<typeof route> extends {
        deps: infer Dependencies;
      }
        ? keyof Dependencies
        : never;
    expectTypeOf<Deps>().toEqualTypeOf<'Needed'>();
  });

  it('accepts openGraph, every field optional, and refuses a wrong type', () => {
    craftRoute('animals', {
      component: Stub,
      head: craftRouteHead(function* () {
        return { openGraph: {} };
      }),
    });
    craftRoute('animals', {
      component: Stub,
      // @ts-expect-error an image is a URL, written as a string
      head: craftRouteHead(function* () {
        return { openGraph: { image: 12 } };
      }),
    });
  });

  it('refuses a title that is not a string', () => {
    craftRoute('animals', {
      component: Stub,
      // @ts-expect-error a title is a string
      head: craftRouteHead(function* () {
        return { title: 12 };
      }),
    });
  });

  it('refuses a bare generator and a function title', () => {
    const declarations = () => {
      craftRoute('animals', {
        component: Stub,
        // @ts-expect-error a head is what craftRouteHead returns
        head: function* () {
          return { title: 'Bare' };
        },
      });
      craftRoute('animals', {
        // @ts-expect-error a title is a string, reported on the first field
        component: Stub,
        title: () => 'Computed',
      });
    };

    expect(declarations).toBeDefined();
  });
});
