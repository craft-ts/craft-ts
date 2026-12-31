# Les allègements de l'état, portés vers une PR

Suite de la sonde `S0` (`../RESULTATS.md`). Romain a dit de porter dans une PR les
sept allègements de l'ensemble élargi. Règles : `docs/plans/2026-12-25-moteur-2.md`.
Branche `claude/allegements-etat-179865953217877`, trois commits sur `main` à
`17e16972`. **Fusionnée dans `main` par craft-ts/craft-ts#272** (`bdd4c812`, le
31 décembre 2026), après que Romain a dit d'ajouter les façades à la demande et
trois fusions de `main` : voir les deux dernières sections.

## Ce que la relecture a fait de sept allègements

Un orchestrateur, un exécuteur, un relecteur adverse, un tour de correction, une
seconde relecture. Les sept n'avaient été relus qu'un par un.

| Allègement     | Sort                                                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `1-adresses`   | reste, aucun écart                                                                                                                                |
| `7-generateur` | reste, aucun écart                                                                                                                                |
| `9-nommes`     | reste, aucun écart                                                                                                                                |
| `5-etiquette`  | reste, **retouché** : une marque sur la racine de `CraftTestBed` y garde le lien croisé. L'ordre de `main` revient : plus aucun écart             |
| `10-lecture`   | **sort** : un lot qui revient à la valeur de départ relance un effet pour rien ; un effet qui remplace la valeur initiale change la valeur finale |
| `2-membres`    | **sort** : quand un effet écrit dans l'état qu'il lit, le nombre de relances et parfois le statut final changent                                  |
| `4-statuts`    | **sort** : écrire un membre de statut lève à l'écriture au lieu de la lecture suivante ; seul, il ne gagne rien                                   |

La combinaison ne crée pas d'écart : chacun se reproduit avec un allègement seul.

## La branche : quatre allègements, aucun changement visible

- `branche.diff` : le code (9 fichiers, +201 −53). `tests/` : 17 tests neufs, dont
  5 échouent sur `main` (les comptes du travail retiré) et 12 passent des deux
  côtés (ce qui ne change pas).
- Vérifié par le coordinateur : les quinze étapes de la CI (26 projets ; suite
  racine 477 fichiers, 5 682 tests, 2 échecs attendus) ; aucun message
  `[craft render]` ; `tools/packed-app/check.mjs` passe sans relever le budget ;
  la page du banc identique sur 47 états ; la page à lignes au même DOM.
- Taille : `core: state` +1 140 octets minifiés, **+372 gzip** (+1,6 %) ;
  `core: query` +339 gzip ; `component: div` +277 gzip.
- Comptes sur la page à lignes, au démarrage : normalisations d'adresse 1 209
  puis 0 ; rappels posés sur un `DestroyRef` 3 886 puis 1 820.

### Page à lignes

200 lignes, 15 passes à cinq chargements, médianes en ms, écart à `main`. Un
écart est lisible s'il dépasse 10 % et trois fois l'écart médian du témoin (3 à
11 % ici), dans les deux séries. Brut : `mesures/page-n200-*.json`.

| Variante                    | Démarrage        | Aller sur la seconde page | Retour           |
| --------------------------- | ---------------- | ------------------------- | ---------------- |
| `main`, séries 1 et 2       | 145,3 et 150,5   | 58,8 et 60,9              | 77,2 et 81,7     |
| strict (1, 7, 9)            | −5,8 et −6,8 %   | +3,6 et −3,6 %            | −6,6 et −8,6 %   |
| **la branche** (1, 7, 9, 5) | −7,7 et −8,2 %   | −7,7 et −8,0 %            | −3,0 et −3,1 %   |
| `main`, séries 3 et 4       | 146,8 et 135,6   | 59,2 et 55,1              | 83,1 et 74,9     |
| **la branche**              | −4,0 et −3,1 %   | −4,7 et −4,4 %            | −7,3 et −3,7 %   |
| la branche, plus `4` et `2` | −13,9 et −15,0 % | −16,6 et −20,7 %          | −28,5 et −25,0 % |
| Solid (les quatre séries)   | 21,4 à 24,8      | 9,2 à 10,7                | 11,1 à 12,5      |

- **La branche : aucun gain lisible.** 3 à 8 % sur quatre séries, toujours dans
  le même sens, jamais au-dessus du seuil.
- **Avec `4-statuts` et `2-membres` en plus** : lisible au démarrage et au retour
  dans les deux séries, à l'aller dans une. `10-lecture` n'y ajoute presque rien
  (l'ensemble élargi de `S0`, qui l'avait, était à −15,8 % au démarrage).

### Banc étroit

Mille états créés à la suite, neuf passes, ms par millier (`mesures/banc.json`).
Une seule série, lancée sur une machine pas tout à fait calme.

| Cas                      | `main` | témoin | strict | la branche | plus `4` et `2` |
| ------------------------ | -----: | -----: | -----: | ---------: | --------------: |
| état nu, création        |   35,6 |   34,2 |   28,9 |       30,3 |            14,7 |
| avec une insertion       |   37,1 |   37,1 |   31,8 |       31,0 |            17,9 |
| avec une méthode         |   51,7 |   47,3 |   37,0 |       36,3 |            22,3 |
| avec deux méthodes       |   57,4 |   55,7 |   47,6 |       42,9 |            26,1 |
| état dérivé              |   50,0 |   48,4 |   41,4 |       38,6 |            23,0 |
| une méthode, destruction |    3,3 |    2,6 |    1,9 |        1,4 |             1,4 |

Octets vivants par état à une méthode : 11 392, puis 10 237 avec la branche,
puis 6 710 avec `4` et `2`.

## Ce que `2-membres` change vraiment

Le relecteur a noté que `main` donne déjà l'ordre nouveau quand les effets sont
posés un tour après la création de l'état. Le coordinateur l'a vérifié par
tirage (`relecture/df3.spec.ts.txt`, `mesures/df3.json`), 15 000 programmes par
comparaison, effets qui écrivent compris :

| Comparaison                                               | Valeurs ou comptes | Ordre seul |
| --------------------------------------------------------- | -----------------: | ---------: |
| `main`, effets un tour plus tard / `2-membres`, même tour |                  0 |          0 |
| `2-membres`, même tour / `2-membres`, un tour plus tard   |                  0 |          0 |
| `main`, même tour / `main`, un tour plus tard             |                825 |        845 |
| `main`, même tour / `2-membres`, même tour                |                825 |        845 |
| `main`, un tour plus tard / `1, 7, 9, 4, 2, 5`, même tour |                  0 |          0 |

- **Sur `main`, l'ordre et le nombre de relances dépendent de l'instant** où les
  effets sont posés : dans le tour de la création de l'état, ou plus tard.
- **Avec `2-membres`, ils n'en dépendent plus**, et c'est toujours ce que `main`
  donne un tour plus tard.
- Pas cherché : pourquoi `main` se comporte autrement dans le tour de la création.

### En code métier

`relecture/metier.spec.ts.txt`, joué sur `main` et avec les façades
(`mesures/metier.json`). Un état `age` sous schéma, une méthode `to`.

- **Deux effets qui lisent**, l'un `age.exceptions()`, créé d'abord, l'autre
  `age()`. Après `age.to(2)` : `main` relance la valeur puis les erreurs ; avec
  les façades, les erreurs puis la valeur, soit l'ordre de création. Si l'effet de
  la valeur est créé d'abord, rien ne change.
- **Un effet qui lit `exceptions()` et remet une valeur en cas d'erreur**, un autre
  qui lit la valeur : mêmes valeurs vues, même valeur finale, ordre seul différent.
- **Un effet qui lit `exceptions()` et écrit toujours 3**, un autre qui lit la
  valeur. Après `to(1)` : sur `main` le second voit 3, puis 1, puis 3 ; avec les
  façades il ne voit que 3. Valeur finale 3 des deux côtés.
- Vu au passage, identique des deux côtés et non creusé : après une écriture
  refusée par le schéma, `hasException()` vaut `true` à la lecture, mais l'effet
  qui lit `exceptions()` n'est pas relancé.

## Règle appliquée

Écrite avant de lire les mesures : sans gain lisible sur la page, le coordinateur
n'ouvre pas la PR de lui-même. La décision revient à Romain.

## Rejouer

Les racines de mesure sont `tmp/etat/racines/pr` (les sources de `main` avec
`branche.diff`) et `tmp/etat/racines/pr-membres` (la même, avec
`../correctifs/4-statuts.diff` puis `2-membres.diff`). Commandes : `../README.md`,
avec `VARIANTES=main,temoin,solid,strict,pr` ou `…,pr,pr-membres`.

## Les façades à la demande, ajoutées (31 décembre 2026)

Romain a dit de les ajouter, après avoir demandé ce qu'elles changent en code
métier. `4-statuts` et `2-membres` sont le troisième commit de la branche.
`branche.diff` est maintenant le code des trois commits, `tests/` porte les trois
fichiers de tests (39 tests ; 14 échouent sur `main`, 25 passent des deux côtés).

**Les écarts acceptés** : a, l'ordre de relance d'effets posés dans le tour de la
création, quand l'un lit un statut et l'autre la valeur ; b, ses suites quand l'un
écrit dans l'état ; c, les trois membres de statut en accesseurs.

**Pourquoi `main` dépendait du tour** (lu dans `yieldable.ts` et
`host/craft-computed-release.ts`) : le nommage lisait chaque membre de la
référence, dont un accesseur interne qui évalue la valeur. Le calcul de la valeur
restait abonné à la source jusqu'à la fin du tour.

**La relecture adverse** (`relecture/facades/`) :

- Un écart hors de a, b, c au premier passage : le signal brut d'un état nommé
  (`rawReactiveFacade`) n'était plus reconnu comme valeur nommée. Corrigé dans
  l'unique tour de correction, par une ligne et deux tests.
- `main` avec les effets posés un tour plus tard contre la branche : 60 000
  programmes, 0 différence. Refait par le coordinateur sur le code final :
  15 000 programmes, 0 (`mesures/df3.json`).
- **La règle 1, à la lettre, n'est pas tenue dans un cas** : si la valeur est lue
  avant les effets dans le tour de la création (par une insertion par exemple),
  la branche diffère de `main` « un tour plus tard ». Elle y est égale à `main` au
  même instant (8 000 programmes, 0 différence) : rien ne change donc pour ce
  code, et aucun allègement n'en est la cause.
- Hors du cœur : ressources, composant qui lie valeur et erreurs, rendu serveur
  et hydratation, rejeu croisé dans les deux sens, registre des outils, vue
  gardée : identiques, à l'ordre a près.

**Vérifié par le coordinateur** : les quinze étapes de la CI (26 projets ; suite
racine 478 fichiers, 5 704 tests, 2 échecs attendus) ; aucun message
`[craft render]` ; budget de taille tenu sans être relevé (`core: state`
+447 octets gzip, +2,0 %) ; page du banc identique sur 47 états ; page à lignes au
même DOM.

**Mesures sur le code final**, deux séries de 15 passes à cinq chargements
(`mesures/page-n200-final-*.json`) :

| Variante                      | Démarrage       | Aller            | Retour           |
| ----------------------------- | --------------- | ---------------- | ---------------- |
| `main`                        | 122,8 et 127,2  | 49,8 et 51,3     | 67,2 et 71,6     |
| les deux premiers commits     | −6,4 et −5,9 %  | −10,2 et −9,2 %  | −5,7 et −8,4 %   |
| **la branche, trois commits** | −15,3 et −9,7 % | −20,9 et −14,8 % | −27,5 et −25,4 % |
| Solid                         | 20,6 et 21,5    | 8,2 et 8,1       | 10,1 et 10,3     |

Écart médian du témoin : 2,9 et 5,4 % ; 4,8 et 4,5 % ; 1,8 et 2,4 %. **Lisible à
l'aller et au retour dans les deux séries**, au démarrage dans une. La branche
reste à 5,1 à 5,3 fois Solid au démarrage, 4,8 à 5,4 fois à l'aller.

Banc étroit (`mesures/banc-final.json`), ms par millier : état nu 33,3 puis 14,8 ;
avec une méthode 53,1 puis 21,7 (témoin 45,0) ; première lecture 1,4 puis 1,9.
Octets vivants par état à une méthode : 11 392 puis 6 754.

## Remise à jour sur `main` (31 décembre 2026)

La PR 274, fusionnée entre-temps, touchait `state.ts` et le journal des versions.
`main` (`d017195f`) est fusionné dans la branche ; les deux conflits gardent les
deux côtés (`assignMembers` de `main`, puis les trois statuts créés à la lecture).
`branche.diff` est l'écart au nouveau `main`.

- Les 39 tests : 14 échouent sur le nouveau `main`, 25 passent, comme avant.
- Tirage de 15 000 programmes face au nouveau `main` (`mesures/df3.json`) : `main`
  un tour plus tard contre la branche, 0 ; la branche contre elle-même un tour
  plus tard, 0 ; `main` dans le même tour contre la branche, 825 et 845.
- Quinze étapes de la CI à 0 (26 projets ; suite racine 487 fichiers, 5 757
  tests). Budget de taille tenu sans être relevé : `core: state` 23 106 octets
  gzip, soit +509 sur la référence (+2,3 %, pour 3 % de tolérance). Page du banc
  identique sur 47 états, page à lignes au même DOM.
- Un message `[craft render]` dans la CI : il vient d'un test de la documentation
  arrivé avec `main`, qui écrit exprès un nom d'événement faux.

Deux séries de 15 passes à cinq chargements, face au nouveau `main`
(`mesures/page-n200-final2-*.json`). La machine a redémarré : les temps sont plus
hauts des deux côtés.

| Variante       | Démarrage        | Aller            | Retour           |
| -------------- | ---------------- | ---------------- | ---------------- |
| `main`         | 177,1 et 177,8   | 73,8 et 73,8     | 97,9 et 99,0     |
| **la branche** | −14,9 et −13,9 % | −21,3 et −21,5 % | −24,5 et −27,1 % |
| Solid          | 28,9 et 29,8     | 11,1 et 11,8     | 14,3 et 14,3     |

Écart médian du témoin : 3,2 et 3,2 % ; 5,0 et 7,0 % ; 7,4 et 5,9 %. **Lisible aux
trois moments dans les deux séries.** La branche est à 5,1 à 5,2 fois Solid.
