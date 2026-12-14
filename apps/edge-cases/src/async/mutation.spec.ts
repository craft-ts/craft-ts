/**
 * Mutations, optimistic updates, annulation de tâches (asyncProcess), focus, démontage.
 * Sources : TanStack/query packages/query-core/src/tests/mutations.test.tsx,
 * packages/react-query/src/__tests__/useMutation.test.tsx (optimistic updates),
 * Effect-TS/effect-smol effect-ui uploads interruptibles (voir apps/uploads).
 */
import { describe, expect, it, vi } from 'vitest';
import {
  asyncProcess,
  craftMethod,
  craftSignal,
  craftUse,
  insertReactOnMutation,
  mutation,
  query,
} from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { deferred, inCraft, settle } from '../support/async';

describe('[MUT] mutations', () => {
  it('[MUT-01] la mutation passe idle → loading → resolved et expose sa valeur — TanStack mutations.test « mutate »', () =>
    inCraft(async () => {
      const gate = deferred<string>();
      const m = craftUse(
        mutation('save', { method: (v: string) => v, loader: () => gate.promise }),
      );
      expect(craftUse(m.status())).toBe('idle');
      m.mutate('x');
      expect(craftUse(m.status())).toBe('loading');
      gate.resolve('ok');
      await settle();
      expect(craftUse(m.status())).toBe('resolved');
      expect(craftUse(m.value())).toBe('ok');
    }));

  it('[MUT-02] mutations qui se chevauchent : la dernière gagne, la première est annulée — TanStack useMutation « should only keep the last result » / docs mutations « one in-flight run replaces the previous one »', () =>
    inCraft(async () => {
      const gates = [deferred<string>(), deferred<string>()];
      let call = 0;
      const signals: AbortSignal[] = [];
      const m = craftUse(
        mutation('overlap', {
          method: (v: string) => v,
          loader: ({ abortSignal }) => {
            signals.push(abortSignal);
            return gates[call++].promise;
          },
        }),
      );
      m.mutate('first');
      m.mutate('second');
      gates[1].resolve('second-result');
      await settle();
      gates[0].resolve('first-result');
      await settle();
      expect(signals[0].aborted).toBe(true);
      expect(craftUse(m.value())).toBe('second-result');
    }));

  it('[MUT-03] deux mutations avec les mêmes paramètres sont deux exécutions — TanStack mutations.test « same variables twice »', () =>
    inCraft(async () => {
      const loader = vi.fn(async () => 'ok');
      const m = craftUse(mutation('twice', { method: (v: string) => v, loader }));
      m.mutate('same');
      await settle();
      m.mutate('same');
      await settle();
      expect(loader).toHaveBeenCalledTimes(2);
    }));

  it('[MUT-04] mutation en erreur : statut exception, pas de rejet non géré, nouvel essai possible — TanStack useMutation « should not throw unhandled »', () =>
    inCraft(async () => {
      const unhandled = vi.fn();
      process.on('unhandledRejection', unhandled);
      let fail = true;
      const m = craftUse(
        mutation('fails', {
          method: (v: string) => v,
          loader: async () => {
            if (fail) throw new Error('nope');
            return 'ok';
          },
        }),
      );
      m.mutate('x');
      await settle();
      expect(craftUse(m.status())).toBe('exception');
      fail = false;
      m.mutate('y');
      await settle();
      expect(craftUse(m.value())).toBe('ok');
      process.off('unhandledRejection', unhandled);
      expect(unhandled).not.toHaveBeenCalled();
    }));

  it('[MUT-05] invalidation : une mutation réussie recharge la requête liée — TanStack « invalidateQueries onSuccess »', () =>
    inCraft(async () => {
      let server = ['a'];
      const add = craftUse(
        mutation('add', {
          method: (v: string) => v,
          loader: async ({ params }) => {
            server = [...server, params];
            return params;
          },
        }),
      );
      const list = craftUse(
        query(
          'list',
          { params: () => 'all', loader: async () => server },
          insertReactOnMutation(add, { reload: { onMutationResolved: true } }),
        ),
      );
      await settle();
      expect(craftUse(list.value())).toEqual(['a']);
      add.mutate('b');
      await settle();
      expect(craftUse(list.value())).toEqual(['a', 'b']);
    }));

  it('[MUT-06] mise à jour optimiste : la liste change dès le début de la mutation — TanStack useMutation « optimistic updates via onMutate »', () =>
    inCraft(async () => {
      const gate = deferred<string>();
      const add = craftUse(
        mutation('add-opt', { method: (v: string) => v, loader: () => gate.promise }),
      );
      const list = craftUse(
        query(
          'list-opt',
          { params: () => 'all', loader: async () => ['a'] },
          insertReactOnMutation(add, {
            optimisticUpdate: ({ queryResource, mutationParams }) => [
              ...(queryResource.value() ?? []),
              mutationParams,
            ],
          }),
        ),
      );
      await settle();
      add.mutate('b');
      await settle();
      expect(craftUse(add.status())).toBe('loading');
      expect(craftUse(list.value())).toEqual(['a', 'b']);
    }));

  it('[MUT-07] optimiste + échec : retour à l’état serveur (rollback par rechargement) — TanStack « optimistic update rollback onError »', () =>
    inCraft(async () => {
      const add = craftUse(
        mutation('add-rollback', {
          method: (v: string) => v,
          loader: async (): Promise<string> => {
            throw new Error('server refused');
          },
        }),
      );
      const list = craftUse(
        query(
          'list-rollback',
          { params: () => 'all', loader: async () => ['a'] },
          insertReactOnMutation(add, {
            optimisticUpdate: ({ queryResource, mutationParams }) => [
              ...(queryResource.value() ?? []),
              mutationParams,
            ],
            reload: { onMutationException: true },
          }),
        ),
      );
      await settle();
      add.mutate('b');
      await settle();
      expect(craftUse(list.value())).toEqual(['a']);
    }));

  it('[MUT-08] la réponse d’une mutation annulée ne met pas à jour la requête (pas de résultat périmé) — docs react-on-mutation « an aborted or superseded load cannot report a stale result »', () =>
    inCraft(async () => {
      const gates = [deferred<string>(), deferred<string>()];
      let call = 0;
      const save = craftUse(
        mutation('stale', { method: (v: string) => v, loader: () => gates[call++].promise }),
      );
      const seen = vi.fn();
      craftUse(
        query(
          'seen',
          { params: () => 1, loader: async () => ({ text: 'init' }) },
          insertReactOnMutation(save, {
            update: ({ mutationValue }) => {
              seen(mutationValue);
              return { text: mutationValue };
            },
          }),
        ),
      );
      await settle();
      save.mutate('1');
      save.mutate('2');
      gates[1].resolve('two');
      await settle();
      gates[0].resolve('one');
      await settle();
      expect(seen.mock.calls.map(([v]) => v)).toEqual(['two']);
    }));
});

describe('[TASK] tâches interruptibles (asyncProcess)', () => {
  it('[TASK-01] cancelLoading() interrompt la tâche : abortSignal levé, résultat tardif ignoré — effect-ui uploads « cancel an in-flight upload »', () =>
    inCraft(async () => {
      const gate = deferred<string>();
      let signal: AbortSignal | undefined;
      const upload = craftUse(
        asyncProcess(
          'upload',
          {
            method: (file: string) => file,
            loader: ({ abortSignal }) => {
              signal = abortSignal;
              return gate.promise;
            },
          },
          function* ({ cancelLoading }) {
            yield* craftMethod('cancel', () => cancelLoading());
          },
        ),
      );
      upload.method('a.png');
      await settle();
      expect(craftUse(upload.status())).toBe('loading');
      craftUse(upload.cancel());
      await settle();
      gate.resolve('late');
      await settle();
      expect(signal?.aborted).toBe(true);
      expect(craftUse(upload.value())).toBeUndefined();
      expect(craftUse(upload.status())).not.toBe('resolved');
    }));

  it('[TASK-02] relancer après annulation repart de zéro et aboutit — effect-ui uploads « retry after cancel »', () =>
    inCraft(async () => {
      const gates = [deferred<string>(), deferred<string>()];
      let call = 0;
      const upload = craftUse(
        asyncProcess(
          'upload-retry',
          { method: (f: string) => f, loader: () => gates[call++].promise },
          function* ({ cancelLoading }) {
            yield* craftMethod('cancel', () => cancelLoading());
          },
        ),
      );
      upload.method('a');
      await settle();
      craftUse(upload.cancel());
      upload.method('a');
      gates[1].resolve('done');
      await settle();
      expect(craftUse(upload.value())).toBe('done');
    }));

  it('[TASK-03] destruction de l’injecteur pendant le chargement : annulation, aucune écriture tardive — TanStack « query.destroy / unmount aborts »', () =>
    inCraft(async () => {
      const id = craftSignal('a');
      const gate = deferred<string>();
      let signal: AbortSignal | undefined;
      const q = craftUse(
        query('teardown', {
          params: () => id(),
          loader: ({ abortSignal }) => {
            signal = abortSignal;
            return gate.promise;
          },
        }),
      );
      await settle();
      expect(craftUse(q.status())).toBe('loading');
      CraftTestBed.resetTestingModule();
      gate.resolve('late');
      await settle();
      expect(signal?.aborted).toBe(true);
    }));
});
