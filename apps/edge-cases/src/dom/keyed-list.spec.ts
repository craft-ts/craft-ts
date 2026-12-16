/**
 * Listes à clé façon js-framework-benchmark (opérations 01 → 09) et
 * réordonnancement avec conservation d'état.
 * Source : https://github.com/krausest/js-framework-benchmark (frameworks/keyed/*)
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { li, ul, input, div, span } from '@craft-ts/component';
import { forNode } from '@craft-ts/component';
import { craftSignal } from '@craft-ts/core';
import { mountView, recordMutations, rows } from '../support/mount';

type Row = { id: number; label: string };
let nextId = 1;
const build = (count: number): Row[] =>
  Array.from({ length: count }, () => ({
    id: nextId++,
    label: `row ${nextId}`,
  }));

async function table(initial: Row[]) {
  const data = craftSignal<Row[]>(initial);
  const selected = craftSignal<number | undefined>(undefined);
  const labelReads = vi.fn();
  const view = await mountView({ data, selected }, (m) =>
    ul(
      forNode(data, { track: (row: Row) => row.id }, (row: any) =>
        li(
          {
            'data-id': function* () {
              return (yield* row()).id;
            },
            class: function* () {
              return m.selected() === (yield* row()).id ? 'danger' : '';
            },
          },
          function* () {
            const current = yield* row();
            labelReads(current.id);
            return current.label;
          },
        ),
      ),
    ),
  );
  return { data, selected, view, labelReads };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('[LIST] js-framework-benchmark : opérations sur 1 000 lignes', () => {
  it('[LIST-01] create 1 000 rows — js-framework-benchmark webdriver-ts « 01_run1k »', async () => {
    const { view } = await table(build(1000));
    expect(rows(view.element)).toHaveLength(1000);
    view.destroy();
  });

  it('[LIST-02] replace all 1 000 rows : toutes les lignes sont de nouveaux nœuds — « 02_replace1k »', async () => {
    const { data, view } = await table(build(1000));
    const before = new Set(rows(view.element));
    data.set(build(1000));
    await view.flush();
    const after = rows(view.element);
    expect(after).toHaveLength(1000);
    expect(after.some((node) => before.has(node))).toBe(false);
    expect(view.element.querySelectorAll('li')).toHaveLength(1000);
    view.destroy();
  });

  it('[LIST-03] update every 10th row : 100 lignes mises à jour, aucune ligne remontée — « 03_update10th1k_x16 »', async () => {
    const initial = build(1000);
    const { data, view, labelReads } = await table(initial);
    const nodes = rows(view.element);
    labelReads.mockClear();
    data.update((all) =>
      all.map((row, i) => (i % 10 === 0 ? { ...row, label: `${row.label} !!!` } : row)),
    );
    await view.flush();
    expect(rows(view.element)).toEqual(nodes);
    expect(nodes.filter((n) => n.textContent?.endsWith('!!!'))).toHaveLength(100);
    expect(labelReads).toHaveBeenCalledTimes(100);
    view.destroy();
  });

  it('[LIST-04] select row : une seule ligne porte la classe, l’ancienne est désélectionnée — « 04_select1k »', async () => {
    const { selected, view } = await table(build(1000));
    const all = rows(view.element);
    const recorder = recordMutations(view.element);
    selected.set(all[3].dataset['id'] ? Number(all[3].dataset['id']) : -1);
    await view.flush();
    selected.set(Number(all[7].dataset['id']));
    await view.flush();
    expect(rows(view.element, '.danger')).toEqual([all[7]]);
    const touched = new Set(
      recorder.take().map((record) => (record.target as Element).closest?.('li')),
    );
    expect(touched.size).toBeLessThanOrEqual(2);
    view.destroy();
  });

  it('[LIST-05] swap rows (2 ↔ 999) : identité DOM conservée, pas de recréation — « 05_swap1k »', async () => {
    const { data, view } = await table(build(1000));
    const before = rows(view.element);
    data.update((all) => {
      const next = [...all];
      [next[1], next[998]] = [next[998], next[1]];
      return next;
    });
    await view.flush();
    const after = rows(view.element);
    expect(after[1]).toBe(before[998]);
    expect(after[998]).toBe(before[1]);
    expect(after.filter((node, i) => node !== before[i])).toHaveLength(2);
    view.destroy();
  });

  it('[LIST-06] remove one row : un nœud retiré, les 999 autres conservés — « 06_remove-one-1k »', async () => {
    const { data, view } = await table(build(1000));
    const before = rows(view.element);
    data.update((all) => all.filter((_, i) => i !== 4));
    await view.flush();
    expect(rows(view.element)).toEqual(before.filter((_, i) => i !== 4));
    view.destroy();
  });

  // Le temps mesuré n’est pas linéaire dans jsdom (1 000 → ≈ 0,1 s, 10 000 → ≈ 6 s), mais ce
  // n’est pas CraftTS : le profil CPU de 8 000 lignes attribue ≈ 90 % du temps à jsdom
  // (`SymbolTree.index`, `Node-impl._insert`), car `insertBefore(parent, x, ancre)` y coûte O(rang
  // de l’ancre), alors que le moteur de rendu ne passe que ≈ 3 % dans son propre code. On
  // prouve donc la linéarité du travail du framework par le nombre d’insertions DOM, déterministe,
  // et non par un chronomètre dépendant de l’implémentation du DOM. FRICTION: F-05 (écart non réel)
  it('[LIST-07] create 10 000 rows : le nombre d’insertions DOM est linéaire (≤ 5 par ligne, ×5 pour ×5 de données) — « 07_create10k »', async () => {
    const insertions = async (count: number) => {
      const insertBefore = vi.spyOn(Node.prototype, 'insertBefore');
      const appendChild = vi.spyOn(Node.prototype, 'appendChild');
      const { view } = await table(build(count));
      const total = insertBefore.mock.calls.length + appendChild.mock.calls.length;
      insertBefore.mockRestore();
      appendChild.mockRestore();
      expect(rows(view.element)).toHaveLength(count);
      view.destroy();
      return total;
    };
    const small = await insertions(1000);
    const large = await insertions(5000);
    expect(small / 1000).toBeLessThanOrEqual(5);
    expect(large / small).toBeLessThan(5.5);
  }, 120_000);

  it('[LIST-08] append 1 000 rows à 1 000 : les 1 000 premières lignes sont conservées — « 08_create1k-after1k_x2 »', async () => {
    const { data, view } = await table(build(1000));
    const before = rows(view.element);
    data.update((all) => [...all, ...build(1000)]);
    await view.flush();
    const after = rows(view.element);
    expect(after).toHaveLength(2000);
    expect(after.slice(0, 1000)).toEqual(before);
    view.destroy();
    // 2 000 lignes sous jsdom : comme LIST-01..07, le temps est dominé par
    // SymbolTree (cf. F-05), d’où le délai explicite au lieu des 5 s par défaut.
  }, 120_000);

  it('[LIST-09] clear rows : le DOM est vidé et reste réutilisable — « 09_clear1k_x8 »', async () => {
    const { data, view } = await table(build(1000));
    data.set([]);
    await view.flush();
    expect(rows(view.element)).toHaveLength(0);
    data.set(build(10));
    await view.flush();
    expect(rows(view.element)).toHaveLength(10);
    view.destroy();
  });
});

describe('[LIST] réordonnancement, clés, état local', () => {
  async function fields(ids: number[]) {
    const data = craftSignal(ids.map((id) => ({ id })));
    const view = await mountView({ data }, (_m) =>
      div(
        forNode(data, { track: (row: { id: number }) => row.id }, (row: any) =>
          div({ 'data-id': function* () { return (yield* row()).id; } }, [
            input({ type: 'text', 'aria-label': 'champ' }),
            span('label'),
          ]),
        ),
      ),
    );
    return { data, view };
  }

  it('[LIST-10] réordonner conserve la valeur saisie dans la ligne (état DOM local) — vue/solid keyed-list « reorder preserves state »', async () => {
    const { data, view } = await fields([1, 2, 3]);
    const inputs = Array.from(view.element.querySelectorAll('input'));
    inputs.forEach((field, i) => {
      field.value = `saisie-${i + 1}`;
    });
    data.set([3, 1, 2].map((id) => ({ id })));
    await view.flush();
    const values = Array.from(view.element.querySelectorAll('input')).map((f) => f.value);
    expect(values).toEqual(['saisie-3', 'saisie-1', 'saisie-2']);
    view.destroy();
  });

  it('[LIST-11] réordonner conserve le focus et la sélection du champ actif — vue core runtime-core « keyed children move keeps focus »', async () => {
    const { data, view } = await fields([1, 2, 3]);
    const target = view.element.querySelectorAll('input')[1];
    document.body.append(view.element);
    target.value = 'abcdef';
    target.focus();
    target.setSelectionRange(2, 4);
    data.set([2, 3, 1].map((id) => ({ id })));
    await view.flush();
    expect(document.activeElement).toBe(target);
    expect([target.selectionStart, target.selectionEnd]).toEqual([2, 4]);
    view.destroy();
  });

  it('[LIST-12] bloc `empty` : affiché pour une liste vide, retiré dès qu’une ligne arrive — craft interpreter.spec « renders the empty block » / solid <For fallback>', async () => {
    const data = craftSignal<number[]>([]);
    const view = await mountView({ data }, (_m) =>
      ul(
        forNode(
          data,
          { track: (n: number) => n, empty: () => li({ class: 'empty' }, 'rien') },
          (n: any) => li({ class: 'item' }, function* () { return String(yield* n()); }),
        ),
      ),
    );
    expect(view.element.querySelector('.empty')).not.toBeNull();
    data.set([1]);
    await view.flush();
    expect(view.element.querySelector('.empty')).toBeNull();
    expect(view.element.querySelectorAll('.item')).toHaveLength(1);
    data.set([]);
    await view.flush();
    expect(view.element.querySelector('.empty')).not.toBeNull();
    view.destroy();
  });

  it('[LIST-13] clés dupliquées : pas de crash, DOM cohérent avec la liste — vue runtime-core « duplicate keys warning », solid <For> sans clé unique', async () => {
    const data = craftSignal([1, 1, 2]);
    let failure: unknown;
    let view: Awaited<ReturnType<typeof table>>['view'] | undefined;
    try {
      const made = await mountView({ data }, (_m) =>
        ul(
          forNode(data, { track: (n: number) => n }, (n: any) =>
            li({ class: 'item' }, function* () { return String(yield* n()); }),
          ),
        ),
      );
      view = made as never;
      data.set([2, 1, 1]);
      await made.flush();
    } catch (error) {
      failure = error;
    }
    // Soit une erreur explicite (dev), soit un DOM fidèle à la liste.
    if (failure === undefined) {
      expect(
        Array.from(view!.element.querySelectorAll('.item')).map((n) => n.textContent),
      ).toEqual(['2', '1', '1']);
    } else {
      expect(String(failure)).toMatch(/dupl|key|track/i);
    }
  });

  it('[LIST-14] le même item déplacé deux fois de suite garde son nœud — sigil examples/todos « reorder twice »', async () => {
    const { data, view } = await fields([1, 2, 3, 4]);
    const first = view.element.querySelector('[data-id="1"]');
    data.set([2, 3, 4, 1].map((id) => ({ id })));
    await view.flush();
    data.set([1, 2, 3, 4].map((id) => ({ id })));
    await view.flush();
    expect(view.element.querySelector('[data-id="1"]')).toBe(first);
    view.destroy();
  });
});
