# Sonde C0 : résultats du coordinateur

Séries faites seul sur la machine, après le verdict du relecteur. Page
« Commandes » à 200 lignes, constructions minifiées, 15 passes de cinq
chargements neufs, ordre alterné, réponse de la requête immédiate. Du début à
l'affichage, mise en page forcée comprise. Médianes en ms. Brut allégé :
`mesures/reference-*.json`. Règles : `docs/plans/2026-12-25-moteur-2.md`.

Lecture d'un écart (règle 5) : lisible s'il dépasse 10 % et trois fois l'écart
médian du témoin, dans les deux séries. Le témoin est une seconde construction
du même moteur ; son écart médian va de 4,5 à 9,4 % selon la série et le geste.

## 1. À combien de Solid

| Geste                      | Moteur actuel, séries 1 et 2 |        Solid | Rapport    |
| -------------------------- | ---------------------------: | -----------: | ---------- |
| démarrage jusqu'à la liste |               166,8 et 166,8 | 27,4 et 28,7 | 6,1 et 5,8 |
| aller sur la seconde page  |                 72,5 et 69,7 | 12,1 et 12,1 | 6,0 et 5,8 |
| retour                     |               103,7 et 101,4 | 15,0 et 14,3 | 6,9 et 7,1 |

Lisible dans les deux séries. À une seule ligne (`reference-n1-fixe.json`), la
part fixe : 57,5 ms contre 17,7 au démarrage (3,2 fois), 13,1 contre 4,8 à
l'aller (2,7 fois). Le script pèse 397 Ko minifiés contre 35.

À savoir : la copie du moteur est construite sans la mention `sideEffects: false`
des vrais paquets ; avec elle le script ferait 352 Ko. Le relecteur ne voit pas
de différence de temps à une ligne.

## 2. La borne haute d'un mode prod

`borne` : les neuf retraits « rejeu et outils » ensemble, à DOM égal. Quatre
séries (deux de référence, deux du classement) :

| Geste     | Gain de `borne`, quatre séries | Lisible dans les deux séries de référence |
| --------- | ------------------------------ | ----------------------------------------- |
| démarrage | −20,7, −23,1, −21,2 et −23,2 % | non (une sur deux)                        |
| aller     | −27,6, −28,0, −26,7 et −25,8 % | oui                                       |
| retour    | −26,8, −23,3, −25,9 et −18,7 % | non (aucune)                              |

`borne-stricte` (sans le contexte d'exécution des méthodes) : −17,1 et −18,3 %
au démarrage, −24,7 et −21,5 % à l'aller.

**Règle 6 : pause.** Le moteur actuel est bien au-delà de 2 fois Solid. Le plus
petit des deux gains est celui du démarrage, 21 à 23 %, entre 15 et 30 %. Même
avec la borne, le moteur reste à 4,5 à 4,8 fois Solid au démarrage et 4,1 à 4,3
fois à l'aller.

La borne est une page qui marche encore pour l'utilisateur (600 gestes au
hasard sans écart, d'après le relecteur), mais elle coupe l'hydratation, le
transfert serveur, les localisateurs et les noms dans les journaux : 40 tests de
`libs/component` et une centaine de `libs/core` échouent avec elle.

### Ce qui compte dans la borne

`borne-moins-<nom>` : la borne sans un retrait. Plus elle perd, plus ce retrait
compte. Deux séries.

| Borne sans…                          | Démarrage        | Aller            |
| ------------------------------------ | ---------------- | ---------------- |
| (la borne entière)                   | −21,2 et −23,2 % | −26,7 et −25,8 % |
| le registre des primitives           | −14,2 et −14,2 % | −7,6 et −10,3 %  |
| les étiquettes d'hôte                | −17,6 et −13,0 % | −19,6 et −12,4 % |
| le contexte d'exécution des méthodes | −17,6 et −15,7 % | −23,2 et −21,9 % |
| le registre des méthodes de rejeu    | −15,8 et −21,7 % | −20,8 et −22,1 % |
| les lecteurs d'instantané            | −15,2 et −19,7 % | −21,1 et −21,5 % |
| les liens de cible de rejeu          | −21,4 et −19,9 % | −27,7 et −27,0 % |
| l'identité de rendu                  | −24,3 et −19,4 % | −29,7 et −27,7 % |
| les recherches d'enveloppe           | −22,5 et −20,8 % | −28,5 et −25,9 % |
| `data-craft-name`                    | −23,7 et −24,3 % | −29,0 et −24,6 % |

- **Le registre des primitives pèse le plus** : sans lui la borne perd 7 à 9
  points au démarrage et 16 à 19 à l'aller.
- Puis les étiquettes d'hôte et le contexte des méthodes, qui font tomber des
  injecteurs (1 846 au démarrage sur le moteur actuel, 436 avec la borne).
- Liens, identité, enveloppes et noms ne se voient pas.

## 3. Ce que coûte chaque brique

Échelle : chaque variante de la page retire une brique à la précédente. Deux
séries.

| Variante                | Démarrage        | Aller            | Retour           |
| ----------------------- | ---------------- | ---------------- | ---------------- |
| page d'origine          | 167,3 et 165,4   | 69,0 et 69,3     | 92,7 et 92,0     |
| sans méthodes           | −12,0 et −6,4 %  | +5,8 et +3,0 %   | −10,4 et −10,9 % |
| sans insertions         | −17,1 et −14,9 % | −10,1 et −12,7 % | −16,1 et −18,4 % |
| **sans états locaux**   | −43,2 et −41,3 % | −46,7 et −47,0 % | −54,3 et −53,9 % |
| corps simples           | −42,4 et −42,3 % | −47,7 et −47,8 % | −52,5 et −53,5 % |
| sans `ifNode`           | −42,0 et −42,4 % | −51,3 et −52,1 % | −53,0 et −54,3 % |
| sans écouteurs          | −42,8 et −45,8 % | −52,9 et −55,0 % | −54,8 et −57,9 % |
| sans liaisons           | −46,1 et −47,8 % | −55,4 et −57,3 % | −57,3 et −59,2 % |
| sans composant de ligne | −50,7 et −53,6 % | −63,5 et −61,8 % | −66,6 et −68,3 % |

- **Les états locaux, avec leurs méthodes, font 41 à 54 % du temps de la page.**
  Le barreau « sans états locaux » retire aussi 600 lectures d'état : il mesure
  créer et lire l'état, pas la création seule.
- **Le corps générateur, l'`ifNode` et les écouteurs ne se voient pas** : aucun
  de ces barreaux ne s'écarte du précédent au-delà du témoin.
- Sans état ni composant de ligne, la page est encore à 2,7 à 3,0 fois Solid au
  démarrage et 2,1 à 2,2 fois à l'aller.

Ajouts, par ligne, à la page entière (200 de plus) :

| Ajout par ligne        | Démarrage, séries 1 et 2 | Par unité       |
| ---------------------- | ------------------------ | --------------- |
| un état                | +17,4 et +12,1 %         | 0,10 à 0,13 ms  |
| un état et une méthode | +24,3 et +23,5 %         | 0,18 à 0,19 ms  |
| un `craftComputed`     | +11,5 et +9,6 %          | environ 0,08 ms |
| un service fourni      | +10,1 et +9,3 %          | environ 0,08 ms |

Les deux premiers sont lisibles dans les deux séries ; les deux autres non.

## 4. Où va le temps (profil, indicatif)

`mesures/profil-n200.json`, construction non minifiée, dix chargements. Au
démarrage : rendu 21 %, création des états 16 %, analyse du script et natif sans
pile 13 %, ramasse-miettes 10 %, injection 8 %, registre 7 %, mise en page 5 %,
routeur et requête 5 %, liens du rejeu 5 %, signaux et effets 4 %, pilote des
générateurs 3 %. Le profil est plat : hors ramasse-miettes et mise en page,
aucune fonction ne dépasse 5 ms.

Comptes au démarrage (`mesures/comptes-n200.json`) : 203 composants, 1 413
éléments, 402 états, 602 méthodes, 1 846 injecteurs, 2 626 façades, 1 221
générateurs pilotés. Une ligne de commande crée 9 injecteurs.

## 5. Deux constats sur `main`, hors sujet de la sonde

Relevés par l'exécuteur, confirmés en partie par le relecteur, non corrigés.

- **Un effet de plus à chaque aller-retour entre les deux pages**, jamais
  arrêté : la veille de `preservedResource` (`createQueryRef`).
- **La table `occurrences` du registre des primitives n'est jamais vidée** :
  1 008 clés après un aller-retour, 7 058 après onze. Lu dans le code par le
  coordinateur : le compteur est gardé exprès, mais sa clé porte le numéro de
  l'instance, donc elle ne resservira jamais. Le tas de `main` croît (10,7 puis
  16,1 Mo après vingt allers-retours) ; que cette table en soit la cause est une
  déduction, non prouvée.

## Ce que la sonde ne dit pas

Une seule page, une seule taille, aucune mise à jour mesurée (ni clic dans une
ligne, ni changement de filtre). L'échelle dépend de son ordre. Les millisecondes
sont celles d'un conteneur partagé, plus bruité aujourd'hui qu'en début de
chantier.
