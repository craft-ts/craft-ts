# Les quatre défauts des bibliothèques : deux corrigés, deux non

Quatre défauts de `libs/` ont été trouvés en passant, pendant le chantier. Deux sont corrigés sur la branche `claude/defauts-bibliotheques-1798406768252`, partie de `main` (`55c2d138`). Les deux autres ne le sont pas : le correctif essayé cassait plus qu'il ne réparait. Ce dossier garde ces deux essais.

Le récit, les règles écrites avant de commencer et la décision sont dans `docs/plans/2026-12-25-moteur-2.md`.

## Sur la branche

| Défaut                                                                                           | Correctif                                                                                                                              | Tests ajoutés |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| Le nettoyage d'un effet n'est jamais appelé quand l'effet est arrêté pendant qu'il s'exécute     | `createEffect` note qu'il a été arrêté, et appelle le nettoyage à la fin du corps (`libs/core/src/lib/host/craft-signal.ts`, 8 lignes) | 5             |
| Le rendu serveur lève `getElementById is not a function` quand le routeur veut déplacer le focus | le déplacement du focus est sauté sur le serveur (`libs/core/src/lib/craft-router-outlet.ts`, une condition)                           | 1             |

Chaque test échoue sans son correctif et passe avec. Un relecteur adverse a cherché à casser les deux correctifs et n'a rien trouvé.

La page du banc s'affiche à l'identique avec les deux correctifs, sur 47 états. Une série de 15 passes contre `main`, `mesures/serie.json`, ne montre aucun ralentissement lisible : montage 91,9 puis 89,6 ms en médiane, mémoire +0,2 %.

## Non retenus

Les deux correctifs s'appliquent sur `55c2d138` (`git apply`).

### `stockage-local/` : une valeur gardée, restaurée pendant l'hydratation

Le défaut : à la deuxième visite d'une page rendue par le serveur, le client restaure la valeur du stockage local pendant qu'il reprend le HTML du serveur. La page diverge, un écart d'hydratation est signalé, et le morceau concerné est recréé. La donnée affichée à la fin est juste.

Le correctif essayé ne branche le stockage qu'à la fin de l'hydratation. Les écarts disparaissent, mais pendant l'hydratation un état gardé vaut sa valeur de départ pour tout le monde, pas seulement pour l'affichage. Essais du relecteur, dans `essais/` :

| Cas                                                           | `main`                      | Avec le correctif                 |
| ------------------------------------------------------------- | --------------------------- | --------------------------------- |
| Ajout au panier pendant l'hydratation                         | `old1, old2, new`           | `new` : le panier est perdu       |
| État gardé modifié au montage d'un composant                  | `old1, visit`               | `visit`                           |
| Garde de route qui lit une session gardée                     | lit le jeton, page affichée | lit une chaîne vide, page refusée |
| Première requête qui lit un jeton gardé, sous une route lente | envoie le jeton             | part sans jeton                   |
| `clearQuery()` pendant l'hydratation                          | efface le stockage          | n'efface rien                     |

### `vue-ouverte/` : une vue reste ouverte alors que sa condition est fausse

Le défaut : un composant écrit, pendant son montage, dans la condition de l'`ifNode` qui le montre. La condition devient fausse et la vue reste affichée. La cause est dans le noyau : une écriture faite pendant l'exécution d'un effet, sur un signal que cet effet a déjà lu, ne le relance pas.

Le correctif essayé refait le corps de l'effet d'un `ifNode` ou d'un `matchNode` quand le noyau l'a marqué. Le défaut connu disparaît pour ces deux nœuds. Deux problèmes, dans `essais/c.spec.ts.txt` :

- Un bloc que `main` affichait juste lève maintenant une erreur de cycle dès son ouverture, quand son contenu écrit un objet neuf à chaque passage.
- Après une erreur de cycle, le défaut revient pour des pages sans rapport, rendu serveur compris, jusqu'à la prochaine écriture faite hors d'un effet.

Le même trou existe ailleurs et n'est pas traité : corps d'un composant, texte d'une ligne de `forNode`, `portalNode`. Un test de `main` fixe d'ailleurs qu'un corps de composant ne repart pas pour ce que son propre `onDestroy` écrit.

## Défauts voisins vus en chemin, non traités

- Un corps d'effet qui lève une erreur après avoir enregistré un nettoyage perd ce nettoyage.
- Un effet arrêté pendant son exécution, qui lit ensuite un signal, y reste abonné : fuite de mémoire.
- `forNode` s'arrête sans rien dire après 8 passages si sa source ne se stabilise pas.
- Le rendu serveur de la démo échoue avec ses fournisseurs de développement : `libs/ai/src/lib/send-context-to-ai.ts` appelle `element.closest`, absent du document serveur.
- Le focus de navigation compte les affichages, pas les navigations : un premier chargement avec squelette puis page prendrait le focus sans navigation. Lu dans le code, non essayé.

Les trois premiers ont été vus par un essai ; aucun n'a été étudié plus loin.
