# Perfs web : journal des décisions

Branche `feat/perf-web`, base `453714898` (`fix/accroches-poc`). But : rapprocher craft-ts des performances de Solid sur le web, avec un compilateur optionnel.
Ordre : W0 → W3 étapes 1 à 4 → W1 → W2 → mesure cumulée → suite de W3 → W5 → W4 → W6.

## Protocole de mesure, écrit le 24 décembre 2026 avant la première série

### Deux relevés

| Relevé                      | Outil                                             | Quand                                    |
| --------------------------- | ------------------------------------------------- | ---------------------------------------- |
| Millisecondes, tas          | `page-lab.mjs` (page réaliste), `lab.mjs` (liste) | machine au calme, autres agents en pause |
| Millions d'instructions CPU | `cpu-lab.mjs` (page et liste)                     | à tout moment                            |

`cpu-lab.mjs` lit le compteur macOS du processus de la page. V8 y tourne sur un seul fil, avec un grand tas de départ : les nettoyages complets du tas n'y sont donc **pas** comptés. Ils se voient dans les millisecondes et dans la taille du tas. `load` compte le chargement du script, le montage et la première image.

### Règles

1. DOM comparés avant de chronométrer : `page-lab.mjs` (47 états, nombre d'instances par type) et `cpu-lab.mjs` (9 états de la liste).
2. Même Chromium, builds de production, versions dans un ordre alterné ou tiré au sort. Une version « témoin » (`craft-aa`) est la référence construite une deuxième fois.
3. Nombre de passes fixé ici, avant de lancer. Toutes les séries sont gardées, avec la charge au début et à la fin.
4. **Un écart en ms est retenu** si les trois conditions sont réunies :
   - charge (moyenne sur une minute) sous 6 au début de la série ;
   - témoin à moins de 3 % de la référence sur la même colonne ;
   - l'intervalle à 95 % de l'écart (`lab-stats.mjs`) exclut 0, et l'écart dépasse celui du témoin.
5. **Un écart en instructions est retenu** si son intervalle exclut 0 et s'il dépasse 1 % et l'écart du témoin.
6. Si une série en ms n'est pas retenue à cause de la charge ou du témoin, elle est refaite une fois. Ensuite, seules les instructions servent, et c'est dit.
7. Les critères en « % de moins sur la page » se jugent sur `mount`, échelle 1, `page-lab.mjs` : c'est la colonne des chiffres de novembre (39,2 / 26,5 / 9,3 ms). L'échelle 2, `remount` et les instructions sont donnés à côté. Si les ms ne sont pas retenues, le critère se juge sur `load` **et** `remount` en instructions, le moins bon des deux.
8. Un critère raté est dit et ne bouge pas.

### Séries de W0

- Versions : `craft` (base), `craft-aa`, `main` (`9af4b1552`, une seule fois), `solid`, et `vanilla` pour la liste.
- Page : 2 séries de 8 passes, échelles 1 et 2, 3 boucles d'actions par passe. **Référence reproductible** : les deux médianes de `mount` à moins de 5 % l'une de l'autre, pour `craft` et pour `solid`.
- Liste de 5 000 lignes : 1 série de 8 passes, 3 boucles.
- Instructions : 7 passes, page à l'échelle 1 et liste de 5 000 lignes.

## Décisions

1. **Pas de profil ni de tri des colonnes après coup** : toutes les colonnes sont publiées.
2. **`main` mesuré avec le même banc** : seules les bibliothèques changent (`git archive` dans `tmp/perf-lab/roots/main`).
3. **Réglage de `cpu-lab.mjs`** : en ne regardant que le témoin, `load` et `remount` oscillaient entre deux paliers (1 404 et 1 590, 417 et 484) selon le moment du nettoyage complet du tas. Grand tas de départ et nettoyage avant chaque relevé : le témoin est depuis à moins de 1 %, 2 % au pire sur `load`. Un essai à blanc d'une passe avait affiché les autres versions avant ce réglage ; il n'est pas retenu.
