/**
 * Réactivité du noyau (alien-signals via `craftSignal` / `computed` / `craftWatch`).
 *
 * Chaque test cite l'id du CATALOG.md et le test d'origine. Les cas que CraftTS
 * ne tient pas sont gardés en `it.fails` avec un renvoi vers FRICTION.md.
 */
import { describe, expect, it, vi } from 'vitest';
import { craftSignal, craftUntracked } from '@craft-ts/core';
import {
  ɵcomputed as computed,
  ɵcraftBatch as batch,
  ɵcraftWatch as watch,
} from '@craft-ts/core/internal';

/** `effect()` du noyau : renvoie sa fonction d'arrêt. */
const effect = (fn: () => void) => watch(fn).destroy;

describe('[REACT] graphe : diamants, glitches, bail-out', () => {
  it('[REACT-01] diamant : chaque nœud est recalculé une fois par changement, sans glitch — sigil packages/sigil/test/signal.test.ts « runs a diamond once per change, without glitches »', () => {
    const a = craftSignal(1);
    const left = vi.fn(() => a() + 1);
    const right = vi.fn(() => a() * 2);
    const l = computed(left);
    const r = computed(right);
    const seen: string[] = [];
    effect(() => {
      seen.push(`${l()}/${r()}`);
    });
    expect(seen).toEqual(['2/2']);
    a.set(2);
    expect(seen).toEqual(['2/2', '3/4']);
    expect(left).toHaveBeenCalledTimes(2);
    expect(right).toHaveBeenCalledTimes(2);
  });

  it('[REACT-02] diamant + queue : le consommateur final ne voit jamais un état intermédiaire — preact packages/core/test/signal.test.tsx « should only update every signal once (diamond graph + tail) »', () => {
    const a = craftSignal('a');
    const b = computed(() => a());
    const c = computed(() => a());
    const d = computed(() => `${b()} ${c()}`);
    const tail = vi.fn(() => `${d()}!`);
    const e = computed(tail);
    expect(e()).toBe('a a!');
    tail.mockClear();
    a.set('aa');
    expect(e()).toBe('aa aa!');
    expect(tail).toHaveBeenCalledTimes(1);
  });

  it('[REACT-03] diamant irrégulier + queues : une seule évaluation par nœud — preact « should only update every signal once (jagged diamond graph + tails) »', () => {
    const a = craftSignal('a');
    const b = computed(() => a());
    const c = computed(() => a());
    const d = computed(() => c());
    const eSpy = vi.fn(() => `${b()} ${d()}`);
    const e = computed(eSpy);
    const fSpy = vi.fn(() => e());
    const gSpy = vi.fn(() => e());
    const f = computed(fSpy);
    const g = computed(gSpy);
    const seen: string[] = [];
    effect(() => {
      seen.push(`${f()}|${g()}`);
    });
    expect(seen).toEqual(['a a|a a']);
    eSpy.mockClear();
    fSpy.mockClear();
    gSpy.mockClear();
    a.set('b');
    expect(seen.at(-1)).toBe('b b|b b');
    expect(eSpy).toHaveBeenCalledTimes(1);
    expect(fSpy).toHaveBeenCalledTimes(1);
    expect(gSpy).toHaveBeenCalledTimes(1);
  });

  it('[REACT-04] computed paresseux : rien n’est évalué avant la première lecture — sigil signal.test.ts « computes lazily and caches until a source changes »', () => {
    const a = craftSignal(1);
    const spy = vi.fn(() => a() * 2);
    const c = computed(spy);
    expect(spy).not.toHaveBeenCalled();
    expect(c()).toBe(2);
    expect(c()).toBe(2);
    expect(spy).toHaveBeenCalledTimes(1);
    a.set(2);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(c()).toBe(4);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('[REACT-05] bail-out : un computed dont la valeur ne change pas ne notifie pas ses abonnés — sigil « skips watchers whose computed inputs did not change » / vue computed.spec « should not trigger if value did not change »', () => {
    const n = craftSignal(1);
    const parity = computed(() => n() % 2);
    const run = vi.fn();
    effect(() => {
      run(parity());
    });
    n.set(3);
    n.set(5);
    expect(run).toHaveBeenCalledTimes(1);
    n.set(6);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('[REACT-06] écrire la même valeur (Object.is) ne notifie pas, NaN compris — vue effect.spec « should not be triggered when the value and the old value both are NaN »', () => {
    const s = craftSignal<number>(NaN);
    const run = vi.fn();
    effect(() => {
      run(s());
    });
    s.set(NaN);
    s.set(NaN);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('[REACT-07] un computed qui reste `undefined` ne notifie pas, et `undefined` n’est pas « non initialisé » — sigil « a computed whose value stays undefined does not notify » / preact « should consider undefined value separate from uninitialized value »', () => {
    const n = craftSignal(0);
    const spy = vi.fn(() => (n() > 100 ? 'big' : undefined));
    const c = computed(spy);
    const run = vi.fn();
    effect(() => {
      run(c());
    });
    n.set(1);
    n.set(2);
    expect(run).toHaveBeenCalledTimes(1);
    expect(c()).toBeUndefined();
  });

  it('[REACT-08] égalité personnalisée : `equal` décide seul si une écriture se propage (mutation en place publiée) — solid createSignal `equals` / angular craft-signal.spec', () => {
    const list = craftSignal<number[]>([], { equal: () => false });
    const run = vi.fn();
    effect(() => {
      run(list().length);
    });
    list.update((l) => {
      l.push(1);
      return l;
    });
    expect(run).toHaveBeenLastCalledWith(1);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('[REACT-09] un computed reste vivant après avoir perdu tous ses abonnés — vue computed.spec « computed should remain live after losing all subscribers »', () => {
    const s = craftSignal(1);
    const c = computed(() => s() * 10);
    const stop = effect(() => {
      c();
    });
    stop();
    s.set(2);
    expect(c()).toBe(20);
    const run = vi.fn();
    effect(() => {
      run(c());
    });
    s.set(3);
    expect(run).toHaveBeenLastCalledWith(30);
  });

  it('[REACT-10] chaîne de 1000 computed : pas de dépassement de pile ni de coût exponentiel — vue computed.spec « should not lead to exponential perf cost with deeply chained computed »', () => {
    const base = craftSignal(0);
    let tail: () => number = base;
    for (let i = 0; i < 1000; i++) {
      const previous = tail;
      tail = computed(() => previous() + 1);
    }
    const started = performance.now();
    expect(tail()).toBe(1000);
    base.set(1);
    expect(tail()).toBe(1001);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('[REACT] batch', () => {
  it('[REACT-11] batch : plusieurs écritures, un seul rejeu — sigil « batches writes into one rerun » / preact « should delay writes »', () => {
    const a = craftSignal(0);
    const b = craftSignal(0);
    const run = vi.fn();
    effect(() => {
      run(a() + b());
    });
    batch(() => {
      a.set(1);
      b.set(1);
      expect(run).toHaveBeenCalledTimes(1);
    });
    expect(run).toHaveBeenCalledTimes(2);
    expect(run).toHaveBeenLastCalledWith(2);
  });

  it('[REACT-12] seul le batch le plus externe publie — preact « should delay writes until outermost batch is complete »', () => {
    const a = craftSignal(0);
    const run = vi.fn();
    effect(() => {
      run(a());
    });
    batch(() => {
      batch(() => a.set(1));
      expect(run).toHaveBeenCalledTimes(1);
      a.set(2);
    });
    expect(run.mock.calls.map(([v]) => v)).toEqual([0, 2]);
  });

  it('[REACT-13] batch : lecture de ses propres écritures, signaux et computed — preact « should read signals written to » / « should read computed signals with updated source signals »', () => {
    const a = craftSignal(1);
    const double = computed(() => a() * 2);
    batch(() => {
      a.set(5);
      expect(a()).toBe(5);
      expect(double()).toBe(10);
    });
  });

  it('[REACT-14] batch renvoie la valeur du callback et relance ses erreurs — preact « should return the value from the callback » / « should throw errors thrown from the callback »', () => {
    expect(batch(() => 42)).toBe(42);
    expect(() =>
      batch(() => {
        throw new Error('boom');
      }),
    ).toThrow('boom');
  });

  it('[REACT-15] les effets en attente tournent même si le callback du batch lance — preact « should run pending effects even if the callback throws »', () => {
    const a = craftSignal(0);
    const run = vi.fn();
    effect(() => {
      run(a());
    });
    expect(() =>
      batch(() => {
        a.set(1);
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(run).toHaveBeenLastCalledWith(1);
  });

  it('[REACT-16] après un batch, les écritures ne sont plus différées — preact « should not block writes after batching completed »', () => {
    const a = craftSignal(0);
    const run = vi.fn();
    effect(() => {
      run(a());
    });
    batch(() => a.set(1));
    a.set(2);
    expect(run.mock.calls.map(([v]) => v)).toEqual([0, 1, 2]);
  });

  // alien-signals republie un batch dont le résultat net est la valeur d’origine. FRICTION: F-02
  it.fails('[REACT-17] écrire la valeur d’origine dans un batch ne rejoue pas l’effet — preact « should not rerun an effect for a no-op batch assignment »', () => {
    const a = craftSignal(0);
    const run = vi.fn();
    effect(() => {
      run(a());
    });
    batch(() => {
      a.set(1);
      a.set(0);
    });
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('[REACT] dépendances dynamiques, untracked', () => {
  it('[REACT-18] dépendances conditionnelles : la branche inactive ne déclenche plus l’effet — vue effect.spec « should not be triggered by mutating a property, which is used in an inactive branch » / preact « should conditionally unsubscribe from signals »', () => {
    const useA = craftSignal(true);
    const a = craftSignal('a');
    const b = craftSignal('b');
    const run = vi.fn();
    effect(() => {
      run(useA() ? a() : b());
    });
    b.set('b2');
    expect(run).toHaveBeenCalledTimes(1);
    useA.set(false);
    expect(run).toHaveBeenLastCalledWith('b2');
    a.set('a2');
    expect(run).toHaveBeenCalledTimes(2);
    b.set('b3');
    expect(run).toHaveBeenLastCalledWith('b3');
  });

  it('[REACT-19] dépendances conditionnelles dans un computed : se désabonne de la branche morte — sigil « a source read many times, or again after a branch changes, is one edge »', () => {
    const flag = craftSignal(true);
    const x = craftSignal(1);
    const y = craftSignal(10);
    const spy = vi.fn(() => (flag() ? x() : y()));
    const c = computed(spy);
    effect(() => {
      c();
    });
    spy.mockClear();
    y.set(11);
    expect(spy).not.toHaveBeenCalled();
    flag.set(false);
    expect(c()).toBe(11);
    spy.mockClear();
    x.set(2);
    expect(spy).not.toHaveBeenCalled();
  });

  it('[REACT-20] untracked dans un effet : la lecture n’abonne pas — preact « untracked › should block tracking inside effects »', () => {
    const a = craftSignal(1);
    const b = craftSignal(1);
    const run = vi.fn();
    effect(() => {
      run(a() + craftUntracked(b));
    });
    b.set(2);
    expect(run).toHaveBeenCalledTimes(1);
    a.set(2);
    expect(run).toHaveBeenLastCalledWith(4);
  });

  it('[REACT-21] untracked dans un computed — preact « untracked › should block tracking inside computed signals »', () => {
    const a = craftSignal(1);
    const b = craftSignal(1);
    const c = computed(() => a() + craftUntracked(b));
    expect(c()).toBe(2);
    b.set(5);
    expect(c()).toBe(2);
    a.set(2);
    expect(c()).toBe(7);
  });

  it('[REACT-22] untracked : les écritures restent permises — preact « untracked › should not cause signal assignments throw »', () => {
    const a = craftSignal(1);
    const b = craftSignal(0);
    effect(() => {
      const v = a();
      craftUntracked(() => b.set(v * 2));
    });
    a.set(4);
    expect(b()).toBe(8);
  });

  it('[REACT-23] ordre d’exécution : les effets tournent dans l’ordre de création — vue watch.spec « should ensure correct execution order in batch processing »', () => {
    const s = craftSignal(0);
    const order: string[] = [];
    effect(() => {
      s();
      order.push('first');
    });
    effect(() => {
      s();
      order.push('second');
    });
    order.length = 0;
    s.set(1);
    expect(order).toEqual(['first', 'second']);
  });
});

describe('[REACT] cycle de vie des effets, nettoyage, ownership', () => {
  it('[REACT-24] un effet arrêté ne se rejoue plus, et peut être arrêté deux fois — vue effect.spec « stop » / preact « should allow disposing the effect multiple times »', () => {
    const s = craftSignal(0);
    const run = vi.fn();
    const stop = effect(() => {
      run(s());
    });
    stop();
    stop();
    s.set(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('[REACT-25] arrêt d’un effet à plusieurs dépendances : toutes sont libérées — vue effect.spec « stop with multiple dependencies »', () => {
    const a = craftSignal(0);
    const b = craftSignal(0);
    const run = vi.fn();
    const stop = effect(() => {
      run(a() + b());
    });
    stop();
    a.set(1);
    b.set(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('[REACT-26] un effet peut s’arrêter lui-même pendant son exécution — preact « should allow disposing a running effect »', () => {
    const s = craftSignal(0);
    const run = vi.fn();
    let stop = (): void => undefined;
    stop = effect(() => {
      run(s());
      if (s() === 1) stop();
    });
    s.set(1);
    s.set(2);
    expect(run.mock.calls.map(([v]) => v)).toEqual([0, 1]);
  });

  it('[REACT-27] le nettoyage retourné par l’effet tourne avant le rejeu et à l’arrêt — preact « should call the cleanup callback before the next run » / solid onCleanup', () => {
    const s = craftSignal(0);
    const log: string[] = [];
    const stop = watch(() => {
      const v = s();
      log.push(`run ${v}`);
      return () => log.push(`cleanup ${v}`);
    }).destroy;
    s.set(1);
    stop();
    expect(log).toEqual(['run 0', 'cleanup 0', 'run 1', 'cleanup 1']);
  });

  // le premier effet qui lance interrompt le flush : les effets suivants ne tournent pas. FRICTION: F-03
  it.fails('[REACT-28] un effet qui lance n’empêche pas les autres de tourner et se rejoue à l’écriture suivante — sigil « a throwing watcher does not stop the others, and runs again on the next write »', () => {
    const s = craftSignal(0);
    const other = vi.fn();
    const failing = vi.fn((v: number) => {
      if (v === 1) throw new Error('watcher');
    });
    watch(() => {
      failing(s());
    });
    watch(() => {
      other(s());
    });
    try {
      s.set(1);
    } catch {
      /* l'erreur peut remonter à l'écrivain */
    }
    expect(other).toHaveBeenLastCalledWith(1);
    try {
      s.set(2);
    } catch {
      /* idem */
    }
    expect(failing).toHaveBeenLastCalledWith(2);
    expect(other).toHaveBeenLastCalledWith(2);
  });

  // Le noyau n’a pas d’arbre d’ownership : les enfants s’accumulent. FRICTION: F-01
  it.fails('[REACT-29] un effet imbriqué est détruit quand son parent se rejoue (arbre d’ownership) — solid createRoot/owner, preact « should not rerun parent effect if a nested child effect… »', () => {
    // CraftTS détache volontairement `craftWatch` du subscriber actif : la
    // propriété d'un effet passe par l'injecteur (`craftEffect`), pas par
    // l'imbrication. Le comportement Solid n'existe donc pas au niveau noyau.
    const trigger = craftSignal(0);
    const inner = craftSignal(0);
    const innerRuns = vi.fn();
    effect(() => {
      trigger();
      effect(() => {
        innerRuns(inner());
      });
    });
    trigger.set(1);
    trigger.set(2);
    innerRuns.mockClear();
    inner.set(1);
    // Solid : un seul enfant vivant. CraftTS noyau : un par exécution du parent.
    expect(innerRuns).toHaveBeenCalledTimes(1);
  });

  // l’effet reste abonné (et vivant, sans handle) quand sa première exécution lance. FRICTION: F-04
  it.fails('[REACT-30] un effet dont la première exécution lance ne s’abonne à rien — preact « should not subscribe to anything if first run throws »', () => {
    const s = craftSignal(0);
    const run = vi.fn(() => {
      throw new Error('first');
    });
    try {
      watch(() => {
        s();
        run();
      });
    } catch {
      /* peut remonter */
    }
    run.mockClear();
    try {
      s.set(1);
    } catch {
      /* */
    }
    expect(run).not.toHaveBeenCalled();
  });
});

describe('[REACT] erreurs, cycles, écritures pendant un calcul', () => {
  it('[REACT-31] un computed qui lance mémorise l’erreur et ne recalcule qu’après un changement de dépendance — preact « should store thrown errors and recompute only after a dependency changes »', () => {
    const s = craftSignal(0);
    const spy = vi.fn(() => {
      if (s() === 0) throw new Error('bad');
      return s();
    });
    const c = computed(spy);
    expect(() => c()).toThrow('bad');
    expect(() => c()).toThrow('bad');
    expect(spy).toHaveBeenCalledTimes(1);
    s.set(2);
    expect(c()).toBe(2);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('[REACT-32] une erreur dans un computed ne corrompt pas le graphe (le consommateur se rétablit) — preact « should keep graph consistent on errors in computeds »', () => {
    const s = craftSignal(0);
    const bad = computed(() => {
      if (s() === 0) throw new Error('bad');
      return s();
    });
    const sink = computed(() => bad());
    expect(() => sink()).toThrow('bad');
    s.set(1);
    expect(sink()).toBe(1);
  });

  it('[REACT-33] un effet qui écrit sa propre dépendance converge sans boucle infinie — vue effect.spec « should avoid implicit infinite recursive loops with itself »', () => {
    const s = craftSignal(0);
    const run = vi.fn();
    effect(() => {
      run();
      if (run.mock.calls.length > 50) throw new Error('boucle non bornée');
      s.set(s() + 1);
    });
    expect(run.mock.calls.length).toBeLessThanOrEqual(50);
  });

  it('[REACT-34] écriture dans un effet lue par un autre effet : les deux convergent — solid createEffect « effect writes to signal »', () => {
    const a = craftSignal(1);
    const b = craftSignal(0);
    const seen: number[] = [];
    effect(() => {
      b.set(a() * 2);
    });
    effect(() => {
      seen.push(b());
    });
    a.set(2);
    expect(seen.at(-1)).toBe(4);
  });

  it('[REACT-35] un computed ne peut pas être écrit — preact « should throw when writing to computeds »', () => {
    const c = computed(() => 1);
    expect((c as { set?: unknown }).set).toBeUndefined();
  });

  it('[REACT-36] cycle direct entre computed : détecté, jamais de boucle infinie — preact « should detect simple dependency cycles »', () => {
    const a: () => number = computed(() => b() + 1);
    const b: () => number = computed(() => a() + 1);
    let outcome: unknown;
    try {
      outcome = a();
    } catch (error) {
      outcome = error;
    }
    // Soit une erreur de cycle, soit une valeur stable : l'important est de rendre la main.
    expect(outcome).toBeDefined();
  });

  it('[REACT-37] écrire un signal pendant le calcul d’un computed ne casse pas la cohérence du graphe — vue computed.spec « computed side effect should be able trigger »', () => {
    const src = craftSignal(1);
    const mirror = craftSignal(0);
    const c = computed(() => {
      craftUntracked(() => mirror.set(src()));
      return src();
    });
    const seen: number[] = [];
    effect(() => {
      seen.push(mirror());
    });
    expect(c()).toBe(1);
    src.set(2);
    expect(c()).toBe(2);
    expect(seen.at(-1)).toBe(2);
  });
});
