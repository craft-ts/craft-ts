# Règle de fusion (écrite avant le comptage)

Un composant est **fondable** si tout ceci se lit dans la source, sans type ni essai :

1. `craftComponent('Nom', fonction)` au niveau d'un module, sans troisième argument.
2. Aucun `.pipe(...)` sur la définition (services fournis, sceau, reprise, directive).
3. Il est monté par le modèle d'un autre composant au moins une fois (sinon il n'y a pas de parent où le fondre).
4. Son corps ne contient que des constantes et des fonctions locales, puis un seul `return` : aucun `yield*`, aucune injection, aucun appel dont on ne voit pas la source.
5. Son modèle n'emploie que des balises connues, `ifNode`, `matchNode`, `forNode` (sans planificateur), des composants et des fonctions locales qui respectent 4 et 5. Refus : `asyncStateNode`, `pendingNode`, `catchNode`, `deferNode`, `fieldErrorNode`, contenu projeté, directive ou `.pipe` sur un nœud, propriétés étalées (`...x`), enfants calculés, plusieurs racines, `heading`/`headingSection` hors niveau connu, `innerHTML`, `asyncPhase`/`observePhase`.
6. À l'exécution, un montage retombe sur le moteur actuel si l'appel porte un `.pipe`, une propriété inconnue du composant, si une enveloppe de composant est fournie, ou en mode développement ou serveur.

**Hôte compilé** : le composant garde son instance (corps, services, `onDestroy` inchangés) ; seul son modèle est écrit en direct. Il faut la règle 5 seulement. Compté à part, jamais dans les fondables.

**Routes réelles (choisies avant toute mesure)** : `/counter` (petite, 14 instances) et `/herbier` (la plus chargée des 42, 75 instances). On relève le chargement de la page et le retour sur la route (démontage puis remontage par le routeur).
