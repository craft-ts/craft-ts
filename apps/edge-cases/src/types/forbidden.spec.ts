/**
 * Code qui NE DOIT PAS compiler — l'équivalent de `forbidden/` de sigil
 * (https://github.com/neolectron/sigil/tree/main/forbidden + scripts/proofs.ts).
 *
 * Mécanisme : chaque cas est une fonction jamais appelée, qui contient une
 * ligne `// @ts-expect-error`. `nx run edge-cases:typecheck` échoue si la ligne
 * COMPILE (erreur « Unused '@ts-expect-error' directive ») : la preuve est donc
 * faite par `tsc`, pas par Vitest. Les `it` ne servent qu'à lister les cas.
 */
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Equal, Expect } from 'test-type';
import {
  img,
  input,
  craftComponent,
  div,
  forNode,
  type Input,
} from '@craft-ts/component';
import {
  craftException,
  craftGen,
  craftRoute,
  craftSignal,
  mutation,
  query,
  craftUse,
  state,
} from '@craft-ts/core';
import { lazy } from '../support/router';
import { CraftTestBed } from '@craft-ts/core/testing';
import { ɵcomputed } from '@craft-ts/core/internal';

const proof = (name: string, compileTimeOnly: () => void) =>
  it(name, () => {
    expect(typeof compileTimeOnly).toBe('function');
  });

describe('[TYPE] code qui ne doit pas compiler', () => {
  proof(
    '[TYPE-01] <img> sans `alt` — a11y par construction (hyperscript.spec « requires alt on img »)',
    () => {
      // @ts-expect-error alt est obligatoire, même vide pour une image décorative
      img({});
      img({ alt: '' });
    },
  );

  proof(
    '[TYPE-02] `checked` sur un input texte — react DOM types « checked only on checkbox »',
    () => {
      input({
        type: 'text',
        input: (event) => {
          // @ts-expect-error checked n'existe que sur type: 'checkbox' | 'radio'
          return event.currentTarget.checked;
        },
      });
    },
  );

  proof('[TYPE-03] `files` sur une checkbox', () => {
    input({
      type: 'checkbox',
      change: (event) => {
        // @ts-expect-error files n'existe que sur type: 'file'
        return event.currentTarget.files;
      },
    });
  });

  proof(
    '[TYPE-04] écrire un signal avec une valeur du mauvais type — solid createSignal<number>',
    () => {
      const count = craftSignal(0);
      // @ts-expect-error string n'est pas assignable à number
      count.set('1');
      count.set(1);
    },
  );

  proof(
    '[TYPE-05] un computed n’est pas inscriptible — preact « should throw when writing to computeds »',
    () => {
      const doubled = ɵcomputed(() => 2);
      // @ts-expect-error pas de `set` sur un computed
      doubled.set(4);
    },
  );

  proof(
    '[TYPE-06] mutation : l’argument de `mutate` suit `method` — tanstack/query useMutation<TVariables>',
    () => {
      craftUse(
        mutation('typed', {
          method: (id: number) => id,
          loader: async ({ params }) => params,
        }),
      ).mutate(1);
      craftUse(
        mutation('typed2', {
          method: (id: number) => id,
          loader: async ({ params }) => params,
        }),
        // @ts-expect-error 'x' n'est pas un number
      ).mutate('x');
    },
  );

  proof(
    '[TYPE-07] query : `params` du loader est celui de la source — tanstack/query queryFn context',
    () => {
      craftUse(
        query('typed', {
          params: () => 42,
          loader: async ({ params }) => {
            expectTypeOf(params).toEqualTypeOf<number>();
            // @ts-expect-error params est un number, pas une string
            return params.toUpperCase();
          },
        }),
      );
    },
  );

  proof(
    '[TYPE-08] composant : input obligatoire manquant — solid/react « required props »',
    () => {
      const Greeting = craftComponent(
        'EdgeTypeGreeting',
        (_props: { name: Input<string> }) => div('x'),
      );
      Greeting({
        name: function* () {
          return 'Ada';
        },
      });
      // Une valeur littérale est acceptée pour une primitive (voir FRICTION F-17).
      Greeting({ name: 'Ada' });
      // @ts-expect-error le type de la valeur reste vérifié
      Greeting({ name: 42 });
      // @ts-expect-error `name` est requis
      Greeting({});
    },
  );

  proof(
    '[TYPE-09] route : une exception non gérée par `handleExceptions` est refusée à l’appel — tanstack/router « typed errors » / craft routes-ux.spec « rejects a missing code »',
    () => {
      const authFail = craftGen(function* () {
        return craftException({ _tag: 'NOT_AUTHENTICATED' });
      });
      craftRoute(
        'secret',
        {
          ...lazy('EdgeTypeSecret'),
          canActivate: function* () {
            return yield* authFail();
          },
        },
        // @ts-expect-error NOT_AUTHENTICATED doit être géré
        {},
      );
    },
  );

  proof(
    '[TYPE-10] forNode : le gabarit reçoit l’item typé par la source — solid <For each>',
    () => {
      forNode(
        () => [{ id: 1 }],
        { track: (row) => row.id },
        (row) => {
          void row;
          return div('x');
        },
      );
      forNode(
        () => [{ id: 1 }],
        // @ts-expect-error `nope` n'existe pas sur { id: number }
        { track: (row) => row.nope },
        () => div('x'),
      );
    },
  );

  proof(
    '[TYPE-10b] forNode sur une source `any` : les items sont `any`, pas `unknown`',
    () => {
      const untyped: any = [{ id: 1 }];
      forNode(untyped, { track: (row: { id: number }) => row.id }, (_row) => {
        type Item =
          ReturnType<typeof _row> extends Generator<any, infer V, any>
            ? V
            : never;
        type _ItemIsAny = Expect<
          Equal<0 extends 1 & Item ? true : false, true>
        >;
        return div('x');
      });
    },
  );

  proof(
    '[TYPE-11] state : `set` n’accepte que le type de l’état — vue ref<T>',
    () => {
      craftUse(
        state('typedState', 0, function* ({ set }) {
          // @ts-expect-error 'x' n'est pas un number
          set('x');
        }),
      );
    },
  );
});

describe('[TYPE] inférences observables', () => {
  it('[TYPE-12] le type de `value()` suit le loader — tanstack/query « TQueryFnData inference »', () => {
    CraftTestBed.runInCraftContext(() => {
      const result = craftUse(
        query('inferred', {
          params: () => 'a',
          loader: async () => ({ id: 1, name: 'Ada' }),
        }),
      );
      expectTypeOf(craftUse(result.value())).toEqualTypeOf<
        { id: number; name: string } | undefined
      >();
    });
    type _Keep = Expect<Equal<0, 0>>;
    const _keep: _Keep = true;
    void _keep;
  });
});
