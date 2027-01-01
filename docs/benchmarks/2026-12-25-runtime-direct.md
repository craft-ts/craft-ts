# Runtime « direct » : la même écriture, un autre moteur

Recherche du 25 décembre 2026, sur `db7606b`. Prototype, relance et mesures brutes : `apps/framework-benchmark/research/runtime-direct`. Rien n'est publié ni branché dans les bibliothèques.

## Question

Le [journal des perfs web](../plans/root/perf-web-decisions.md) conclut que le moteur actuel ne peut pas atteindre 1,8 fois Solid au remontage, et que les compilateurs étudiés couvrent trop peu de composants. Il ne répond pas à une autre question : **en gardant l'écriture applicative telle quelle, donc ses types, que vaut un moteur réécrit de zéro ?**

## Conclusion

- **Le prototype rend le même DOM que craft-ts sur les 47 états de la page de mesure, aux deux échelles, et se mesure au niveau de Solid** : montage 21,9 ms contre 109,2 pour craft-ts et 21,5 pour Solid ; remontage 11,7 contre 51,35 et 10,65. Les sources de la page ne sont pas modifiées.
- **L'écriture de craft-ts n'est pas ce qui coûte.** Remettre dans le prototype une lecture cédée à un pilote, un injecteur par instance ou une cellule par entrée coûte de 0 à 6 % chacun, et environ 40 % ensemble. Même ainsi, le montage reste 3,3 fois plus rapide que celui du moteur actuel.
- **Garder une identité par instance, un registre et des cibles nommées coûte de 1 à 4 %**, si les adresses ne sont calculées qu'à la demande.
- **Ce prototype n'est pas un moteur.** Il ne couvre que ce que les deux fixtures emploient ; la liste de ce qui manque est longue, et son coût n'est pas mesuré. Les chiffres sont des millisecondes prises dans un conteneur Linux, pas les instructions CPU du protocole du journal.
- **Proposition** : ne plus alléger le moteur actuel poste par poste, et construire un second moteur de rendu derrière la même API publique, lot par lot, avec un seuil mesuré à chaque lot. Détail plus bas.

## Ce que le prototype change

Un seul module de 1 000 lignes environ (`rt.ts.txt`) remplace `@craft-ts/core` et `@craft-ts/component` à la construction. Les types viennent toujours des vraies bibliothèques : le remplacement n'existe qu'à l'exécution.

| Sujet                      | Moteur actuel                                                                                                                                                                                                   | Prototype                                                                                                                                      |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Lecture `yield* lecteur()` | un générateur par lecture, qui cède une requête allouée ; le pilote la reconnaît, cherche les observateurs par injection, puis reprend le générateur (`reactive-read.ts:625`, `craft-generator-runtime.ts:318`) | le lecteur lit, s'abonne par le contexte ambiant et rend un itérateur partagé déjà terminé : `yield*` rend la valeur sans suspendre ni allouer |
| `yield* Service.membre()`  | une requête de service résolue par le pilote ; environ 50 k instructions de plus qu'un lecteur déjà résolu, d'après le journal                                                                                  | une lecture de `Map` dans l'injecteur ambiant                                                                                                  |
| Composant                  | une instance avec cellule par entrée, `Proxy`, coquilles, inscription au registre ; injecteurs créés à la demande depuis W1                                                                                     | un appel de fonction ; un injecteur seulement si le composant fournit des services                                                             |
| Liaison                    | un effet du moteur d'effets, avec ses étiquettes et son suivi par le registre                                                                                                                                   | un objet, à la fois nœud réactif et cible DOM ; sans dépendance après sa première passe, il n'est pas gardé                                    |
| Balises                    | une description, puis un contexte et une identité par nœud                                                                                                                                                      | la même description (objets simples), montée du parent vers l'enfant, sans contexte par nœud                                                   |

Un `forNode` sur un tableau fixe monte ses lignes une fois, sans borne ni signal par ligne.

Au montage de la page (échelle 1), le prototype crée 1 735 instances de composants, comme craft-ts, et 2 772 liaisons : 2 042 sont gardées, 730 n'ont aucune dépendance et sont abandonnées.

La description des balises est gardée exprès. Créer le DOM dès l'appel de la balise (comme le `h` de Solid) économiserait un objet par élément, mais ferait perdre le montage du parent vers l'enfant, dont dépendent les fournisseurs par composant, l'hydratation et les adresses de rejeu.

## Protocole

- Conteneur Linux, 4 cœurs virtuels Xeon à 2,30 GHz, Chromium 159.0.8154.112, Node 22.24. Charge au départ de chaque série : entre 0,5 et 1,7.
- `page-lab.mjs` et `lab.mjs` tels quels, constructions de production minifiées. Le DOM est comparé avant le chronométrage : 47 états de la page aux échelles 1 et 2, pour toutes les variantes.
- Variantes : `craft` (moteur actuel), `craft-aa` (le même, construit une seconde fois), `direct`, `contrats` (prototype avec identité par instance, registre, liaisons et balises nommées rattachées à leur instance), `solid`, et `vanilla` pour la liste.
- Nombre de passes fixé avant chaque série : 15 pour la page, 9 pour la liste, 11 pour les ablations. Médianes.
- **Lecture** : un écart n'est commenté que s'il dépasse trois fois celui du témoin `craft-aa` sur la même colonne. Sinon : « même ordre ».
- La série principale (page et liste) a été prise avant l'ajout des trois variantes d'ablation à `rt.ts.txt`. `direct`, remesuré ensuite avec le fichier archivé, donne 22,0 et 11,9 ms au montage et au remontage, contre 21,9 et 11,7.
- Le compteur d'instructions CPU du journal est propre à macOS : il n'a pas servi ici. **Ces mesures ne remplacent pas une série sur la machine de référence.**

## Page de mesure

Échelle 1, 15 passes de 6 boucles, en ms. Tas après collecte, en Mio.

| Variante | mount | remount | toggle-one | counter | filter | unfilter | sort |  tab | tab-back | theme | tas après montage |
| -------- | ----: | ------: | ---------: | ------: | -----: | -------: | ---: | ---: | -------: | ----: | ----------------: |
| craft    | 109,2 |   51,35 |       1,45 |    0,75 |   2,75 |      9,2 | 2,35 |  9,7 |     15,6 |   3,2 |             11,07 |
| craft-aa | 109,5 |   49,85 |        1,4 |     0,8 |    2,9 |      9,2 | 2,45 |  9,5 |    15,35 |  3,45 |             11,07 |
| direct   |  21,9 |    11,7 |        0,6 |     0,4 |    1,1 |      2,4 | 1,55 | 3,15 |      3,8 |  1,25 |              2,87 |
| contrats |  22,1 |   12,15 |        0,6 |     0,4 |    1,1 |     2,45 |  1,5 | 3,25 |      4,1 |  1,25 |              2,95 |
| solid    |  21,5 |   10,65 |        1,0 |     0,8 |    1,6 |      2,8 | 1,85 | 3,15 |      3,6 |   1,6 |              3,04 |

Échelle 2 :

| Variante | mount | remount | filter | unfilter |   tab | tab-back | theme | tas après montage |
| -------- | ----: | ------: | -----: | -------: | ----: | -------: | ----: | ----------------: |
| craft    | 155,2 |   79,25 |    5,6 |     18,9 | 18,55 |    23,85 |  5,75 |             17,84 |
| craft-aa | 153,3 |    86,4 |   5,45 |     18,9 | 17,65 |     26,7 |  5,75 |             17,84 |
| direct   |  33,2 |    19,9 |    1,9 |      4,9 |  5,55 |     6,95 |  2,15 |              3,91 |
| contrats |  34,1 |   19,85 |    2,0 |     5,65 |  5,75 |      6,6 |   2,1 |              4,05 |
| solid    |  32,0 |    16,7 |   2,95 |     5,55 |   5,4 |     5,65 |   2,9 |               4,2 |

- **Face au moteur actuel** : montage 5,0 fois plus court, remontage 4,4 fois, à l'échelle 1 (4,7 et 4,0 à l'échelle 2). Tas après montage : 3,9 fois plus petit.
- **Face à Solid** : montage 1,02 fois, remontage 1,10 fois à l'échelle 1 ; 1,04 et 1,19 à l'échelle 2. Le témoin varie de 0,3 % au montage et de 3 % au remontage à l'échelle 1, de 9 % au remontage à l'échelle 2 : le montage est du même ordre, le remontage est un peu au-dessus de Solid à l'échelle 1 et non départagé à l'échelle 2.
- **Petites interactions** (`toggle-one`, `counter`, `theme`) : le prototype est sous Solid, mais ce sont des durées inférieures à 2 ms ; je n'en tire rien.
- **`contrats`** : +0,9 % au montage et +3,8 % au remontage à l'échelle 1, +2,7 % et −0,3 % à l'échelle 2. C'est dans l'écart du témoin.

Poids du JavaScript chargé par la page, compressé en gzip : 73,8 ko pour craft-ts, 14,3 ko pour le prototype, 17,0 ko pour Solid. **Ce chiffre n'est pas comparable** : le prototype n'a ni routeur, ni rejeu, ni rien de ce que la page n'emploie pas.

## Liste de 5 000 lignes

9 passes, en ms. `src/craft/main.ts` inchangé.

| Sans index | mount | update-one | update-tenth | reverse | filter | restore | tas, Mio |
| ---------- | ----: | ---------: | -----------: | ------: | -----: | ------: | -------: |
| craft      | 155,3 |       2,15 |          7,6 |    33,3 |  23,45 |   51,65 |    28,54 |
| craft-aa   | 155,4 |        2,2 |         8,25 |   41,35 |  22,35 |    50,9 |    28,54 |
| direct     |  37,4 |       1,25 |         4,25 |     9,9 |   5,95 |   13,35 |      7,8 |
| contrats   |  37,2 |       1,15 |          4,5 |    13,3 |   5,65 |    13,6 |      8,0 |
| solid      |  48,1 |       8,15 |          8,6 |    20,9 |   15,4 |   33,55 |    11,55 |
| vanilla    |  15,5 |       2,25 |         3,05 |    17,1 |   5,95 |     9,5 |     1,93 |

| Avec index | mount | update-one | update-tenth | reverse | filter | restore | tas, Mio |
| ---------- | ----: | ---------: | -----------: | ------: | -----: | ------: | -------: |
| craft      | 218,8 |        2,1 |          9,7 |   71,85 |  57,95 |   98,65 |    37,72 |
| craft-aa   | 203,4 |       2,15 |         8,05 |    72,2 |   44,0 |   93,95 |    37,72 |
| direct     |  50,7 |        1,4 |         4,25 |   29,55 |   21,6 |   29,55 |    11,04 |
| contrats   |  52,6 |        1,4 |          4,5 |   31,15 |  21,95 |    32,6 |    11,23 |
| solid      |  64,4 |        7,2 |          9,3 |   58,65 |   33,6 |    55,2 |    18,69 |
| vanilla    |  22,8 |       4,75 |          6,0 |   47,05 |   26,7 |    28,4 |     2,09 |

- Montage : 4,2 à 4,3 fois plus court que le moteur actuel, tas 3,4 à 3,7 fois plus petit.
- Le témoin varie jusqu'à 24 % sur `reverse` et `filter` : seuls le montage, `restore` et les écarts d'un facteur deux ou plus se lisent ici.
- **L'avance sur Solid ne dit rien de Solid** : sa fixture compare toute la liste dans un store à chaque action, comme le note déjà le journal.

## Ablations : ce que pèse l'écriture de craft-ts

Trois coûts du moteur actuel sont remis dans le prototype, dans une forme légère : `cedees` (chaque lecture est un générateur qui cède une requête à un pilote, service compris), `injecteurs` (un injecteur et une portée par instance), `cellules` (un calcul mémorisé par entrée de composant). Page à l'échelle 1, 11 passes, DOM identique pour les 8 variantes.

| Variante                   | mount | remount | tas après montage | mount face à `direct` |
| -------------------------- | ----: | ------: | ----------------: | --------------------: |
| craft                      | 103,1 |    46,9 |             11,07 |                 4,7 × |
| direct                     |  22,0 |    11,9 |              2,85 |                     1 |
| cedees                     |  23,4 |    12,6 |              2,93 |                  +6 % |
| injecteurs                 |  21,9 |   12,25 |              3,14 |                   0 % |
| cellules                   |  23,1 |   12,15 |              3,63 |                  +5 % |
| les trois                  |  30,8 |   16,75 |              4,39 |                 +40 % |
| les trois, plus `contrats` |  31,6 |    16,2 |              4,48 |                 +44 % |
| solid                      |  21,7 |    10,0 |              3,04 |                  −1 % |

- **Les postes ne s'additionnent pas**, comme dans le profil de W1 : 0 à 6 % seuls, 40 % ensemble. Le journal l'attribue au ramasse-miettes, qui suit un seuil ; ce n'est pas revérifié ici.
- **Avec les trois coûts et les contrats, le prototype reste à 1,46 fois Solid au montage et 1,62 fois au remontage**, soit 3,3 et 2,9 fois plus rapide que le moteur actuel.
- **La lecture sans suspension n'est donc pas indispensable.** Un pilote qui reçoit des requêtes cédées coûte 6 % seul. C'est une bonne nouvelle pour la compatibilité : les enveloppes de `yield`, les observateurs de lecture et les ponts vers Effect lisent ces requêtes.
- **Ce que ces variantes ne prouvent pas** : elles remettent chaque mécanisme dans sa forme la plus simple (un injecteur est ici un objet et une `Map`). L'écart restant avec le moteur actuel, de 31 à 103 ms, tient donc au poids de chaque mécanisme dans son implémentation d'aujourd'hui, pas à son existence. Cette recherche ne le répartit pas ; le journal en donne une répartition par famille.

## Types

Rien ne change pour les types, par construction : les sources de la page sont celles de `main`, que `tsconfig.page.json` contrôle contre les vraies bibliothèques, et le prototype n'est substitué qu'à la construction. Ce contrôle n'a pas été relancé ici, les sources étant inchangées. Le type d'un `yield` (les services qu'il faut fournir) reste déclaré par les signatures publiques ; le moteur n'a pas à céder une valeur pour que le type existe.

Une limite à connaître si la lecture sans suspension était retenue : tout code qui pilote lui-même un générateur et s'attend à **voir** les requêtes (tests qui comptent les `yield`, ponts synchrones, dépendances suivies de `craftGen`) ne les verrait plus. La variante `cedees` n'a pas cette limite.

## Ce qui manque au prototype

| Contrat de craft-ts                                                                    | État dans le prototype                                                                | Ce qu'il faudrait                                                                              |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Identité d'instance, registre, cibles nommées                                          | variante `contrats` : numéros d'ordre dans l'ordre du document, adresses à la demande | les comparer aux adresses du moteur actuel sur les 32 étapes de `compilateur-fusion/verif.mjs` |
| Effets suivis par le registre (5 107 sur la page)                                      | chaque liaison gardée connaît son instance ; aucune étiquette, aucun rapport          | étiquettes calculées à la demande ; coût non mesuré                                            |
| Rejeu, sessions enregistrées                                                           | absent                                                                                | dépend des adresses et des points d'accroche d'événements                                      |
| Enveloppes de `yield`, observateurs de lecture, ponts Effect                           | absents ; la variante `cedees` garde le protocole                                     | les brancher sur le pilote léger                                                               |
| Services fournis par un composant                                                      | fait                                                                                  | —                                                                                              |
| Corps de composant rejoué, `onDestroy`, propriétés d'hôte, contenu projeté, directives | absents                                                                               | à écrire ; le journal compte que la page ne rejoue aucun corps                                 |
| `asyncStateNode`, `pendingNode`, `catchNode`, `deferNode`, `fieldErrorNode`            | absents                                                                               | à écrire ; ces nœuds suspendent vraiment                                                       |
| Hydratation, rendu serveur, `CraftHost`                                                | absents ; le prototype écrit dans le DOM                                              | passer les écritures par l'hôte ; coût non mesuré                                              |
| Sécurité (URL, HTML, attributs d'événement)                                            | un contrôle d'URL et le refus des attributs `on*`                                     | reprendre les politiques existantes                                                            |
| Mode développement, messages d'erreur                                                  | absents                                                                               | hors du chemin de production                                                                   |

Chaque ligne ajoutera du coût. Les variantes mesurées donnent un ordre de grandeur pour quatre d'entre elles, pas pour les autres.

## Ce que cette recherche ne dit pas

- **Rien sur les routes réelles.** D'après le journal, le premier rendu pèse 10 à 12 % du chargement de `/counter` et `/herbier` ; le JavaScript lu et compilé, l'évaluation des modules et le démarrage de l'injection et du routeur pèsent plus. Un moteur de rendu plus léger ne touche que le premier poste et le poids du code.
- **Rien sur les mises à jour fines des routes réelles**, déjà à 1,1 fois Solid.
- Les millisecondes d'un conteneur partagé ne valent pas les instructions de la machine de référence. Les rapports de 3 à 5 ne sont pas en doute ; les écarts de quelques pour cent le sont.
- Les suites de tests et les contrôles du dépôt n'ont pas été lancés : le conteneur a Node 22.24, le dépôt demande 24.11 ou plus. Aucune bibliothèque n'est modifiée.

## Proposition

1. **Ne plus alléger le moteur actuel poste par poste.** W1 l'a essayé (−5 % retenus, deux étapes retirées) et les ablations disent pourquoi : aucun poste ne pèse seul.
2. **Construire un second moteur de rendu derrière la même API publique**, à côté du premier. Périmètre : le montage (`libs/component/src/lib/render`), les lecteurs, les calculs mémorisés et les liaisons. Le routeur, les requêtes, les mutations et le reste de `libs/core` restent tels quels, au-dessus.
3. **Partir de la forme `cedees` + `contrats`**, pas de la forme la plus rapide : elle garde le protocole de `yield` et les identités, et vaut déjà 3 fois le moteur actuel.
4. **Avancer par lots, avec un seuil écrit avant chaque mesure**, comme dans le journal. Ordre proposé : adresses et registre identiques au moteur actuel ; corps rejoué, `onDestroy`, propriétés d'hôte ; nœuds asynchrones ; hôte et hydratation. Seuil proposé : le remontage de la page reste sous 1,8 fois Solid, en instructions, sur la machine de référence. Au-dessus, le lot est repris ou le chantier arrêté.
5. **Mesurer l'avancement par la suite des composants** : faire passer les tests de `libs/component` sur le second moteur, comme l'avait fait la cible `test-compiled`.
6. **Avant tout cela, refaire la série sur la machine de référence** avec `cpu-lab.mjs`, pour confirmer les rapports en instructions.

Rien de ceci n'est engagé : la décision revient à Romain.
