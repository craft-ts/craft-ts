# apps/edge-cases

Banc de cas limites de CraftTS, tirés des suites de tests de Solid, Vue, Preact Signals, sigil, TanStack Query/Router, TodoMVC et js-framework-benchmark.

- [CATALOG.md](./CATALOG.md) — le catalogue (id, source, comportement, statut), généré.
- [FRICTION.md](./FRICTION.md) — ce qui manque, contournement, changement de framework.
- `src/**/*.spec.ts` — un test par cas ; le titre porte l’id et l’origine. Un écart connu est un `it.fails`/`it.todo` renvoyant à FRICTION.
- `src/ports/todomvc`, `src/ports/kitchen-sink` — applications portées, chacune avec un README « source → CraftTS ».
- `src/support` — helpers de montage, d’asynchrone et de routeur.

## Commandes

```sh
npx nx test edge-cases          # suite complète
npx nx typecheck edge-cases     # inclut les preuves de code interdit (@ts-expect-error)
npx nx lint edge-cases
npx nx catalog-check edge-cases # cohérence CATALOG.md ↔ specs
python3 apps/edge-cases/scripts/gen-catalog.py   # régénère le catalogue
```

Un `it.fails` qui se met à passer fait échouer la suite : c’est le signal qu’un manque est comblé, il faut alors retirer le `.fails` et mettre à jour FRICTION.
