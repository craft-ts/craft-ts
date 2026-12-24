# Composants fondus dans leur parent : recherche

**Ce dossier est une archive.** Rien ici n'est publié ni utilisé par craft-ts. L'outil n'a pas été construit : trop peu de composants peuvent être fondus. Décisions et résultats : `docs/plans/root/perf-web-decisions.md`.

| Fichier                                          | Rôle                                                                         |
| ------------------------------------------------ | ---------------------------------------------------------------------------- |
| `regle.md`                                       | règle de fusion, écrite avant le comptage                                    |
| `compile.ts.txt`, `rt.ts.txt`, `plugin.mjs`      | sortie écrite à la main pour la page de mesure, et son branchement dans Vite |
| `verif.ts.txt`, `verif.mjs`                      | comparaison du DOM, des adresses de rejeu et du registre sur 32 étapes       |
| `couverture.mjs`, `instances*.mjs`, `croise.mjs` | part des composants et des instances couverte                                |
| `poids.mjs`, `w1-cpu.mjs`                        | poids compressé ; instructions et Mo alloués                                 |
| `demo-cpu.mjs`, `demo-trace.mjs`                 | mesures des deux routes d'`apps/demo`                                        |
| `mesures/`                                       | résultats bruts                                                              |

Les scripts gardent leurs chemins d'origine. Les sources TypeScript finissent par `.txt` pour rester hors des contrôles du dépôt : retirer ce suffixe. Pour les relancer : copier ce dossier dans `tmp/perf-lab/plancher`, et les scripts `w1-cpu`, `demo-cpu` et `demo-trace` dans `tmp/perf-lab`, avec `NODE_ENV=production`.
