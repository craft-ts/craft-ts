/**
 * Données asynchrones : `query` face aux cas limites de TanStack Query et des
 * resources Solid/Angular (courses, annulation, stale, pagination, erreurs, retry).
 * Sources : TanStack/query packages/query-core/src/tests/{query,queryObserver,
 * queryClient,retryer}.test.tsx, packages/query-core/src/tests/utils.test.tsx.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  CraftHttpClient,
  craftException,
  craftGen,
  craftMethod,
  craftSignal,
  craftUse,
  insertQueryCache,
  insertReloadInterval,
  query,
  response,
  retry,
  type QueryCacheOptions,
} from '@craft-ts/core';
import { deferred, inCraft, settle } from '../support/async';

describe('[ASYNC] query : courses, annulation, déduplication', () => {
  it('[ASYNC-01] course : une réponse lente d’un ancien paramètre n’écrase pas la plus récente — TanStack queryObserver.test « should not update with stale data »', () =>
    inCraft(async () => {
      const id = craftSignal('a');
      const slow = deferred<string>();
      const fast = deferred<string>();
      const q = craftUse(
        query('race', {
          params: () => id(),
          loader: ({ params }) =>
            params === 'a' ? slow.promise : fast.promise,
        }),
      );
      await settle();
      id.set('b');
      await settle();
      fast.resolve('B');
      await settle();
      slow.resolve('A');
      await settle();
      expect(craftUse(q.value())).toBe('B');
      expect(craftUse(q.status())).toBe('resolved');
    }));

  it('[ASYNC-02] annulation : le chargement remplacé reçoit un abortSignal annulé — TanStack query.test « should cancel the query when the signal is consumed »', () =>
    inCraft(async () => {
      const id = craftSignal('a');
      const signals: Record<string, AbortSignal> = {};
      craftUse(
        query('abort', {
          params: () => id(),
          loader: async ({ params, abortSignal }) => {
            signals[params] = abortSignal;
            await new Promise((r) => setTimeout(r, 100));
            return params;
          },
        }),
      );
      await vi.advanceTimersByTimeAsync(10);
      id.set('b');
      await vi.advanceTimersByTimeAsync(10);
      expect(signals['a'].aborted).toBe(true);
      expect(signals['b'].aborted).toBe(false);
    }));

  function supersededRequest(method: 'GET' | 'POST') {
    const sent: { signal?: AbortSignal | null; answer: () => void }[] = [];
    vi.stubGlobal(
      'fetch',
      (_: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          const signal = init?.signal;
          signal?.addEventListener('abort', () => reject(signal.reason));
          const position = sent.length;
          sent.push({
            signal,
            answer: () => resolve(new Response(JSON.stringify(position))),
          });
        }),
    );
    const id = craftSignal(1);
    const q = craftUse(
      query('supersededRequest', {
        params: id,
        loader: function* ({ params }) {
          return yield* CraftHttpClient.request(() => ({
            method,
            url: `/users/${params}`,
            success: response<number>(),
          }));
        },
      }),
    );
    return { sent, id, q };
  }

  it('[ASYNC-21] annulation : un GET remplacé est interrompu sans signal écrit — TanStack query.test « should cancel the query when the signal is consumed »', () =>
    inCraft(async () => {
      const { sent, id } = supersededRequest('GET');
      await settle();
      id.set(2);
      await settle();
      expect(sent[0].signal?.aborted).toBe(true);
      expect(sent[1].signal?.aborted).toBe(false);
      vi.unstubAllGlobals();
    }));

  it('[ASYNC-22] annulation : un POST remplacé va au bout sans rien publier — TanStack query.test « should cancel the query when the signal is consumed »', () =>
    inCraft(async () => {
      const { sent, id, q } = supersededRequest('POST');
      await settle();
      id.set(2);
      await settle();
      expect(sent[0].signal?.aborted ?? false).toBe(false);
      sent[0].answer();
      await settle();
      expect(craftUse(q.status())).toBe('loading');
      sent[1].answer();
      await settle();
      expect(craftUse(q.value())).toBe(1);
      vi.unstubAllGlobals();
    }));

  it('[ASYNC-03] déduplication : lire plusieurs fois et réécrire des paramètres égaux ne relance pas le chargement — TanStack queryClient.test « fetchQuery should dedupe »', () =>
    inCraft(async () => {
      const id = craftSignal('a');
      const loader = vi.fn(async ({ params }: { params: string }) => params);
      const q = craftUse(query('dedupe', { params: () => id(), loader }));
      await settle();
      for (let i = 0; i < 5; i++) {
        craftUse(q.value());
        craftUse(q.status());
      }
      id.set('a');
      await settle();
      expect(loader).toHaveBeenCalledTimes(1);
    }));

  it('[ASYNC-04] valeur conservée pendant le rechargement (keepPreviousData) et effaçable — TanStack « keepPreviousData » / pagination', () =>
    inCraft(async () => {
      const page = craftSignal(1);
      const gate = deferred<void>();
      const q = craftUse(
        query('keep', {
          params: () => page(),
          loader: async ({ params }) => {
            if (params > 1) await gate.promise;
            return `page ${params}`;
          },
        }),
      );
      await settle();
      page.set(2);
      await settle();
      // The previous value is kept on screen: « reloading », not « loading ».
      expect(craftUse(q.status())).toBe('reloading');
      expect(craftUse(q.value())).toBe('page 1');
      gate.resolve();
      await settle();
      expect(craftUse(q.value())).toBe('page 2');
    }));

  it('[ASYNC-05] `enabled: false` : des paramètres `undefined` ne chargent pas, puis chargent dès qu’ils existent — TanStack useQuery « enabled »', () =>
    inCraft(async () => {
      const id = craftSignal<string | undefined>(undefined);
      const loader = vi.fn();
      const q = craftUse(
        query('enabled', {
          params: () => id(),
          loader: async ({ params }) => {
            loader(params);
            return params;
          },
        }),
      );
      await settle();
      expect(loader).not.toHaveBeenCalled();
      expect(craftUse(q.status())).toBe('idle');
      id.set('x');
      await settle();
      expect(craftUse(q.value())).toBe('x');
    }));

  it('[ASYNC-06] requêtes dépendantes : la seconde attend la valeur de la première — TanStack « dependent queries »', () =>
    inCraft(async () => {
      const order: string[] = [];
      const user = craftUse(
        query('user', {
          params: () => 'u1',
          loader: async ({ params }) => {
            order.push('user');
            return { id: params, teamId: 't9' };
          },
        }),
      );
      const team = craftUse(
        query('team', {
          params: () => craftUse(user.value())?.teamId,
          loader: async ({ params }) => {
            order.push('team');
            return `team ${params}`;
          },
        }),
      );
      await settle();
      expect(order).toEqual(['user', 'team']);
      expect(craftUse(team.value())).toBe('team t9');
    }));

  it('[ASYNC-07] requêtes parallèles indépendantes : les deux chargent sans s’attendre — TanStack useQueries', () =>
    inCraft(async () => {
      const started: string[] = [];
      const gate = deferred<void>();
      const make = (name: string) =>
        craftUse(
          query(name, {
            params: () => name,
            loader: async ({ params }) => {
              started.push(params);
              await gate.promise;
              return params;
            },
          }),
        );
      make('one');
      make('two');
      await settle();
      expect(started.sort()).toEqual(['one', 'two']);
    }));
});

describe('[ASYNC] query : erreurs, retry, reload', () => {
  it('[ASYNC-08] erreur du loader : statut exception, valeur indéfinie, récupération au changement de paramètre — TanStack query.test « should set error state »', () =>
    inCraft(async () => {
      const id = craftSignal('bad');
      const q = craftUse(
        query('err', {
          params: () => id(),
          loader: async ({ params }) => {
            if (params === 'bad') throw new Error('boom');
            return params;
          },
        }),
      );
      await settle();
      expect(craftUse(q.status())).toBe('exception');
      expect(craftUse(q.value())).toBeUndefined();
      id.set('good');
      await settle();
      expect(craftUse(q.status())).toBe('resolved');
      expect(craftUse(q.value())).toBe('good');
    }));

  it('[ASYNC-09] exception métier typée : valeur absente, `exception()` exposé sans lancer — TanStack « throwOnError »', () =>
    inCraft(async () => {
      const q = craftUse(
        query('typed', {
          params: () => 'x',
          loader: () => craftException({ _tag: 'NOT_FOUND' }),
        }),
      );
      await settle();
      expect(craftUse(q.hasException())).toBe(true);
      expect(craftUse(q.exception())?._tag).toBe('NOT_FOUND');
    }));

  it('[ASYNC-10] retry avec backoff exponentiel jusqu’au succès — TanStack retryer.test « should retry specified number of times »', () =>
    inCraft(async () => {
      let calls = 0;
      const flaky = craftGen(function* (id: string) {
        calls += 1;
        if (calls < 3) return craftException({ _tag: 'FLAKY' });
        return id;
      });
      const q = craftUse(
        query('retry', {
          params: () => 'k',
          loader: function* ({ params }) {
            return yield* flaky(params).pipe(
              retry({ times: 3, backoff: 'exponential', delayMs: 5 }),
            );
          },
        }),
      );
      await settle();
      expect(calls).toBe(3);
      expect(craftUse(q.value())).toBe('k');
    }));

  it('[ASYNC-11] retry épuisé : l’exception finale est exposée, pas de boucle infinie — TanStack retryer.test « should stop retrying after the max »', () =>
    inCraft(async () => {
      let calls = 0;
      const always = craftGen(function* () {
        calls += 1;
        return craftException({ _tag: 'DOWN' });
      });
      const q = craftUse(
        query('retry-exhausted', {
          params: () => 'k',
          loader: function* () {
            return yield* always().pipe(
              retry({ times: 2, backoff: 'exponential', delayMs: 5 }),
            );
          },
        }),
      );
      await settle();
      expect(calls).toBeLessThanOrEqual(3);
      expect(craftUse(q.hasException())).toBe(true);
    }));

  it('[ASYNC-12] reload() relance le chargement en gardant la valeur affichée — TanStack « refetch keeps data »', () =>
    inCraft(async () => {
      let n = 0;
      const q = craftUse(
        query(
          'reload',
          { params: () => 'x', loader: async () => ++n },
          function* ({ reload }) {
            yield* craftMethod('refetch', () => reload());
          },
        ),
      );
      await settle();
      craftUse(q.refetch());
      expect(craftUse(q.value())).toBe(1);
      await settle();
      expect(craftUse(q.value())).toBe(2);
    }));

  it('[ASYNC-13] reload() pendant un chargement : une seule valeur finale, l’ancien chargement est annulé — TanStack query.test « cancelRefetch »', () =>
    inCraft(async () => {
      const gates = [deferred<number>(), deferred<number>()];
      let call = 0;
      const signals: AbortSignal[] = [];
      const q = craftUse(
        query(
          'reload-twice',
          {
            params: () => 'x',
            loader: ({ abortSignal }) => {
              signals.push(abortSignal);
              return gates[call++].promise;
            },
          },
          function* ({ reload }) {
            yield* craftMethod('refetch', () => reload());
          },
        ),
      );
      await settle();
      craftUse(q.refetch());
      await settle();
      gates[1].resolve(2);
      await settle();
      gates[0].resolve(1);
      await settle();
      expect(signals[0].aborted).toBe(true);
      expect(craftUse(q.value())).toBe(2);
    }));

  const cached = (options: QueryCacheOptions) => {
    const id = craftSignal('a');
    const loader = vi.fn(async ({ params }: { params: string }) => params);
    craftUse(
      query(
        'cache',
        { params: () => id(), identifier: (p: string) => p, loader },
        insertQueryCache(options),
      ),
    );
    return { id, loader };
  };

  // Cache par clé : `identifier` + `insertQueryCache({ staleTime, gcTime })`. FRICTION: F-10 (corrigé)
  it('[ASYNC-14] revenir à des paramètres déjà chargés réutilise le cache (staleTime) — TanStack queryClient.test « staleTime »', () =>
    inCraft(async () => {
      const { id, loader } = cached({ staleTime: 60_000 });
      await settle();
      id.set('b');
      await settle();
      id.set('a');
      await settle();
      expect(loader).toHaveBeenCalledTimes(2);
    }));

  it('[ASYNC-18] une entrée inactive est ramassée après gcTime : la revisiter la recharge — TanStack queryCache.test « gc »', () =>
    inCraft(async () => {
      const { id, loader } = cached({ gcTime: 1000 });
      await vi.advanceTimersByTimeAsync(0);
      id.set('b');
      await vi.advanceTimersByTimeAsync(2000);
      id.set('a');
      await vi.advanceTimersByTimeAsync(0);
      expect(loader).toHaveBeenCalledTimes(3);
    }));

  // `insertReloadInterval` : équivalent de `refetchInterval`. FRICTION: F-20 (corrigé)
  it('[ASYNC-15] rechargement périodique (`refetchInterval`) — TanStack queryObserver.test « refetchInterval »', () =>
    inCraft(async () => {
      const loader = vi.fn(async () => ({ n: 1 }));
      craftUse(
        query(
          'polled',
          { params: () => 'x', loader },
          insertReloadInterval(1000),
        ),
      );
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(3000);
      expect(loader).toHaveBeenCalledTimes(4);
    }));
});
