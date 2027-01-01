# Correctif proposé, NON appliqué

Fichier visé : `libs/core/src/lib/craft-view-transition.ts`, fonction `defaultStartViewTransition` (jusqu'à la ligne 229). Constat et chiffres : [README.md](./README.md). Aucun des codes ci-dessous n'a été compilé ni testé.

## Pourquoi le repli existe

Commentaire du code (`:193-197`) : « Chromium peut exposer l'API et ne pas appeler la fonction de mise à jour quand une transition est lancée pendant l'activation du routeur ; l'outlet ne doit pas l'attendre pour toujours. » La fonction idempotente empêche une double validation.

Ce cas n'a **pas été reproduit** : dans les trois modes observés, le navigateur a appelé la fonction à chaque fois, après le repli. L'historique git ne donne pas le motif d'origine : le clone est superficiel et `git log -S` comme `git blame` s'arrêtent à `6df0972`, la limite du clone. Version de Chromium concernée : **inconnue**.

## Voie 1 : ne plus lancer une transition vouée à être sautée

Changement : après la détection de `document` et de `prefers-reduced-motion`, la fonction devient simplement `cb()`. Les lignes 188 à 228 disparaissent, avec les deux variables devenues inutiles.

```ts
function defaultStartViewTransition(cb: () => void): void {
  cb();
}
```

- **Ce que voit l'utilisateur** : la même chose qu'aujourd'hui, sans animation.
- **Ce qui se perd** : `withCraftViewTransitions()` ne tient plus sa promesse. À écrire dans `apps/docs/guide/routing/pending-ui.md:125-137` et le commentaire de `withCraftViewTransitions`. La phase « blank » resterait sautée pour un morphing qui n'a pas lieu.
- **Test** : `startViewTransition` simulée n'est jamais appelée, `cb` est appelée une fois, de façon synchrone. Les tests `craft-view-transition.spec.ts:132` et `:166` sont à réécrire.
- **Risques** : la validation devient synchrone au lieu d'attendre une microtâche. Une page qui lève au rendu (`craft-router-outlet.ts:803-804`) lèverait alors chez l'appelant. Ce chemin synchrone existe déjà quand l'API manque ou que le mouvement est réduit.
- **Ce que la mesure permet d'en attendre** : la condition `sansVT` la borne, soit de l'ordre de 21 à 22 % de l'aller-retour de `/counter` (20,9 % puis 22,2 % à la relecture) et 10,9 % de `/herbier` (une seule série), en mode c. C'est une borne, pas un gain mesuré sur une construction corrigée.

## Voie 2 : laisser la transition se jouer, repli à délai

Changement : remplacer la microtâche (`:222-228`) par une minuterie, annulée dès que la fonction est appelée.

```ts
const REPLI_MS = 500;
let callbackCalled = false;
let repli: ReturnType<typeof setTimeout> | undefined;
const runOnce = () => {
  if (callbackCalled) return;
  callbackCalled = true;
  clearTimeout(repli);
  cb();
};
const transition = doc.startViewTransition(runOnce) as /* type actuel */;
// … les `catch` actuels …
repli = setTimeout(() => {
  if (callbackCalled) return;
  runOnce();
  transition?.skipTransition?.();
}, REPLI_MS);
```

Le délai de 500 ms est une proposition : bien au-dessus de l'attente observée ici (dans les trois modes, `finished`, qui suit cet appel, tombe toujours moins de 80 ms après `startViewTransition`), assez court pour qu'un navigateur muet ne fige pas la page. À vérifier sur une machine lente.

- **Ce que voit l'utilisateur** : un fondu de 250 ms à chaque navigation, et l'élément partagé sur `/view-transitions`. Le DOM change après la capture, à l'image suivante, donc plus tard qu'aujourd'hui.
- **Tests** : une API simulée différée (appel après une image) : `cb` une fois, `skipTransition` jamais ; une API muette avec horloge simulée : rien avant le délai, repli ensuite, une seule fois. Plus un test Playwright qui trouve des animations `::view-transition*` par `document.getAnimations()`, car une simulation n'a pas vu le défaut actuel.
- **Risques** :
  - si le défaut de Chromium décrit par le commentaire existe, l'ancienne page reste affichée pendant tout le délai ;
  - le focus d'accessibilité est mis en microtâche (`craft-router-outlet.ts:835-860`) et passerait **avant** le changement de DOM, alors qu'il passe aujourd'hui après : à corriger en le déclenchant à la validation ;
  - navigations rapprochées : la garde `:795-801` écarte une validation périmée, à couvrir par un test ;
  - l'état `loaded` et l'événement d'activation (`:884-890`) arrivent plus tard ; les tests et le code qui les supposent proches de la microtâche sont à revoir ;
  - une erreur levée pendant le rendu d'une page deviendrait silencieuse : aujourd'hui elle part de la microtâche et atteint la page ; avec le délai, elle partirait dans la fonction appelée par le navigateur, et les `catch` vides de `:215-221` l'avaleraient. Vérifié à la relecture sur une page minimale (mode b) : une erreur signalée avec le code actuel, aucune avec le délai. Il faut la relancer ou la rapporter ;
  - le premier affichage de l'application s'animerait aussi (la contre-épreuve le montre sur les deux routes) : à accepter ou à exclure ;
  - pendant l'animation, les clics peuvent être gênés : **non vérifié**.
- **Son poids ne se mesure pas sans modifier `libs/`.** La contre-épreuve montre un comportement, pas un coût. Une animation réellement jouée peut coûter autant ou plus que le saut actuel : ne rien en attendre côté vitesse.

## Variante

Voie 2 pour les seules routes qui déclarent `withLoaderViewTransitionImage`, voie 1 ailleurs. Elle garde la promesse là où un élément est partagé et évite le coût sur les autres routes. Elle demande que l'outlet dise à la fonction si la route est concernée, donc de changer la signature `CraftStartViewTransition`, publique, et le fondu disparaît partout ailleurs. Non chiffrée.

Le choix revient à Romain : il dépend de ce que `withCraftViewTransitions()` doit montrer.
