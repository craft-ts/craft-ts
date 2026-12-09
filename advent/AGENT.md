# Calendrier de l'Avent CraftTS — consignes de l'agent

Chaque jour (1er → 24 décembre) : trouver **une démo poussée** d'une lib de
state management front-end (toute techno : Redux Toolkit, MobX, Pinia, Vue
reactivity, Svelte stores, Solid, XState, Recoil, Valtio, Effector, nanostores,
RxJS, Akita, NGXS, Elf, TanStack Store, Legend-State, signia, Preact signals…)
qui illustre **un comportement intéressant** (annulation/undo, optimistic UI,
machine à états, dérivation, synchronisation inter-onglets, persistance,
normalisation, concurrence, time-travel…), puis la **migrer vers CraftTS**.

## Choix du jour
0. **Jour = jour courant.** Lancer `date +%Y-%m-%d` : N = jour du mois de la date
   du jour (ex. 15 décembre → jour 15), date = date du jour. Ne jamais déduire N
   du nombre de lignes de `CALENDAR.md` (sinon retard / retour en arrière). Un
   jour manqué n'est pas rattrapé automatiquement : créer uniquement le jour
   courant ; si la ligne N existe déjà, ne rien refaire et le signaler.
1. Lire `advent/CALENDAR.md` : ne jamais reprendre une lib+comportement déjà faits
   (varier les libs et les comportements).
2. Choisir la démo source dans un dépôt officiel (épingler le **commit exact**
   et l'URL). Elle doit être une vraie application/exemple, pas un extrait de doc,
   et montrer un comportement non trivial. Vérifier la licence ; la conserver
   dans `LICENSE.upstream`.
3. Si déjà couvert par `apps/zustand-craft`, `apps/ngrx-example-craft`,
   `apps/tanstack-query-craft` (et `apps/jotai-craft` si présent) : choisir autre chose.

## Réalisation
- Travailler dans un **workspace jj séparé** (ne pas toucher à la copie de travail
  principale, qui contient du travail d'autres conversations) :
  `jj workspace add ../ng-craft-advent-NN`, puis lancer le `setup.sh` du projet.
  Révision dédiée, bookmark `advent/NN-<lib>-<slug>`, créée depuis `main`.
- Dossier dédié : `apps/advent-NN-<lib>-<slug>/`, calqué sur `apps/zustand-craft`
  (project.json avec cibles build/serve/typecheck/lint/test/e2e/architecture,
  eslint.config.mjs, vitest(.architecture).config.ts, `architecture/`, tsconfig,
  vite.config avec un port unique). Aucun runtime de la lib source dans l'app :
  100 % CraftTS (@craft-ts/core), idiomatique (états, insertions, asyncProcess,
  mutation, queryParams, machines… selon le besoin). Charger les skills
  `migrate-to-craft-ts`, `craft-ts-service-migration` et l'agent
  `craft-ts-declarative-migrator` quand pertinent.
- `README.md` du dossier : source (URL + commit), table « amont → portage », ce que
  le portage démontre, limites, section « Points à discuter en review » (◆ REVIEW).
  Inclure un court comparatif du code source vs CraftTS (extraits en texte).
- Le comportement intéressant doit être **reproduit fidèlement et visible** dans l'UI.

## Définition de « terminé » (tout doit être vert, zéro avertissement)
```sh
npx nx lint advent-NN-…           # --max-warnings 0
npx nx typecheck advent-NN-…
npx nx architecture advent-NN-…
npx nx test advent-NN-…
npx nx build advent-NN-…
npx nx e2e advent-NN-…            # si Playwright est utilisable
npx prettier --check 'apps/advent-NN-…/**/*.{ts,mjs,json,html,md}'
```
Pas de désactivation de règle ESLint/architecture pour passer : corriger le code.
Si une règle semble fausse, le noter dans le README (« Ce que les contrôles ont apporté »)
sans la contourner. Vérifier à l'écran (serve + page MCP) que le comportement marche.

## Démos non conservées
Les démos ne sont **pas gardées** sur `main` : elles vivent sur leur bookmark
`advent/NN-…`, puis sont retirées. Seuls les **remarques et améliorations** qui en
découlent sont rapatriés sur `main` (correctifs CraftTS, règles ESLint/architecture,
docs, skills, `CALENDAR.md`, artefact). Ne jamais fusionner `apps/advent-NN-…` dans
`main` ; lister dans le message final les améliorations à reporter, et les
appliquer sur `main` dans une révision séparée si elles sont petites.

## Clôture
- Ajouter une ligne à `advent/CALENDAR.md` : `| N | date | lib | démo | comportement | dossier | bookmark | statut |`.
- Commit jj clair (`feat(advent): day N — <lib> <demo> → CraftTS`), ne pas pousser.
- Message final court à l'utilisateur : démo choisie + pourquoi, lien source,
  dossier, bookmark, résultat de chaque commande, difficultés/lacunes CraftTS
  rencontrées (utile pour améliorer la lib), points à reviewer.

## Artefact du jour (obligatoire)
Chaque jour produit un artefact HTML autonome `advent/artefacts/day-NN.html`
(CSS/JS inline, aucun réseau, variables de thème `--dsh-*` avec valeurs de repli) :
- en-tête : « Jour N — <lib> : <comportement> », date, lien source (URL + commit) ;
- avant/après : extrait du code source d'origine vs extrait CraftTS (texte) ;
- capture ou mini-schéma du comportement reproduit (capture Playwright en data URI
  si possible) ;
- tableau des contrôles (lint, typecheck, architecture, test, build, e2e, prettier)
  avec statut réel ;
- « Lacunes CraftTS rencontrées » et « Points à reviewer » (◆ REVIEW) ;
- commandes pour lancer l'app et le bookmark jj.
Le fichier est commité avec la démo, lié depuis `advent/CALENDAR.md` (colonne
Artefact), puis affiché à l'utilisateur avec l'outil `html_preview`
(ou `present`) dans le résumé final.
