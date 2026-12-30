# Deux défauts de `main` : reproduits, non corrigés

Statut : recherche. Aucun correctif n'est sur une branche. Trouvés par la sonde
`C0` sur une page à deux routes ; règles dans
[le plan du moteur 2](../../../../../docs/plans/2026-12-25-moteur-2.md). Un
orchestrateur a reproduit et planifié, un exécuteur a écrit, un relecteur adverse
a cherché un changement de comportement, avec un seul tour de correction.

| Fichier                                         | Rôle                                                         |
| ----------------------------------------------- | ------------------------------------------------------------ |
| `effet-jamais-arrete.diff`                      | le correctif du défaut A après le tour de correction, écarté |
| `effet-jamais-arrete.premiere-version.ts.txt`   | sa première version, écartée par la première relecture       |
| `effet-jamais-arrete.test-de-fuite.spec.ts.txt` | le test qui échoue sur `main` : 1, 2, 3 effets au lieu de 0  |
| `table-occurrences.diff`                        | le correctif du défaut B, retiré                             |
| `essais/`                                       | les essais des deux relectures, et la mesure de mémoire      |

Les essais gardent leurs chemins d'origine, sous `tmp/defauts-coeur/` d'un arbre
de travail de `main`.

## A. Un effet jamais arrêté

**Cause.** `preservedResource` (`libs/core/src/lib/preserved-resource.ts`) crée
une veille par `craftWatch`, qui ne s'attache à aucun propriétaire. La ressource
brute inscrit son propre arrêt sur l'injecteur ; l'arrêt de la ressource
préservée, le seul qui arrête la veille, n'est inscrit nulle part.

**Portée.** Une `query`, une `query` par identifiant et une `preservedResource`
seule : 1, 2 puis 3 effets vivants après une, deux, trois pages détruites. Avec
le vrai routeur et deux routes : 10, 11, 12… sur `main`.

**Ce n'est pas une fuite de mémoire** dans ce montage : la veille n'est abonnée
qu'aux signaux de sa propre ressource. Les données de 20 queries détruites sont
toutes libérées après un ramasse-miettes forcé (`essais/memoire-de-la-veille`).

**Première version : écartée.** Inscrire l'arrêt complet sur l'injecteur ferme la
fuite, mais un rappel de destruction du composant qui lit `query.value()` lit
alors `undefined` au lieu de la valeur chargée : ligne de `forNode` retirée,
branche d'`ifNode` fermée, départ de route. Ces destructions ont lieu dans un
lot, et la valeur par défaut est maintenant publiée avant les rappels. Un
composant qui sauvegarde sa donnée en partant enregistrerait `undefined`, sans
erreur.

**Seconde version, après le tour de correction : écartée aussi.** La veille est
arrêtée une microtâche plus tard, et une écriture tardive est suivie par un effet
jetable. La fuite est fermée (9 effets vivants à chacun de dix allers-retours),
le rappel de destruction relit la valeur chargée, et rien ne change tant que le
propriétaire vit (16 000 suites d'opérations au hasard). Avec les opérations
courantes d'une query, aucun écart d'état final sur 288 000 étapes. Mais il reste
des écarts d'état reproductibles sur une ressource dont le propriétaire est déjà
mort, avec des appels internes groupés dans un lot (`essais/round2.spec.ts.txt`,
relancé par le coordinateur) :

- `set('late')` puis `destroy()` : `main` rend `undefined`, le correctif `'late'` ;
- `restore('r')` puis `value.set('V')` : `'r'` contre `'V'` ;
- `value.set('V')`, `set('B')`, `set('A')` : `'V'` contre `'A'`.

La règle écrite d'avance n'accordait qu'un tour de correction : le correctif ne
va pas sur la branche. Il ajoute une trentaine de lignes et 114 octets compressés
à une application qui emploie une query.

## B. La table `occurrences`, jamais vidée

**Constat.** `register` (`craft-primitive-registry.ts`) garde une clé par base
d'adresse, pour toujours : 200 clés après 200 instances libérées. Une base de
composant porte un numéro d'instance, donc elle ne resservira presque jamais.

**Son poids.** 126 octets de tas par base morte (100 000 bases). Les 7 058 clés
relevées par la sonde pèsent environ 0,9 Mo. La table n'explique donc qu'une part
de la croissance du tas de `main` (5,4 Mo en vingt allers-retours) ; le reste
n'est pas cherché.

**Retirer la clé à la dernière libération ne suffit pas** : un état créé dans une
branche d'`ifNode` peut être détruit puis recréé pendant que son composant vit,
et la même base revient. Le correctif essayé garde un plancher par déclaration.
Il vide bien la table, et aucune adresse n'est donnée deux fois (12 000 suites au
hasard). Mais il change un numéro dans un cas réel : un état créé tard dans un
hôte plus ancien qu'un hôte déjà libéré prend `#2` au lieu de `#1`. Au vrai
rendu, trois lignes avec un état dans une branche : un instantané pris sur cette
page ne retrouve plus ses instances sur une page neuve, et les valeurs
restaurées sont vides (`essais/route.comp.ts.txt`, `essais/registry.spec.ts.txt`).
Plus rarement, une valeur atterrit dans une autre instance.

**Aucun correctif court ne tient.** Pour numéroter comme `main`, le registre doit
savoir si une base jamais vue a déjà été libérée : cela demande de garder les
bases, donc une table qui grossit. Le correctif est retiré.

## Ce qu'il faudrait décider pour reprendre

- **A** : accepter des écarts étroits sur une ressource déjà morte, ou accorder un
  tour de plus (l'effet jetable devrait regarder si la ressource est détruite, et
  `restore` passer par le même chemin que `set`). À peser : l'effet ne retient pas
  de mémoire.
- **B** : accepter de perdre la restauration exacte dans le cas décrit, ou revoir
  la façon dont une adresse est numérotée.
