# Sonde I0 : le temps d'évaluation des catalogues de traduction

Les résultats de mesure ne sont pas écrits ici : le coordinateur les écrira.

## La question

Les catalogues de `@craft-ts/i18n` s'écrivent avec des gabarits balisés, `` msg`…` ``. Que coûte leur évaluation au démarrage, et peut-on l'éviter sans changer leur écriture ?

## La cause

Dans V8 (Chromium, Node), le temps croît comme le carré du nombre de gabarits balisés évalués dans un même script.

- Un paquet construit est un seul script. Les modules et les langues qu'il regroupe s'additionnent.
- Cela vaut pour toute balise, pas seulement `msg`.
- Découper en fonctions ne change rien. Un second appel non plus.
- Plusieurs scripts l'évitent. La forme `msg(["…"])` et le gabarit non balisé aussi.

L'explication probable est que V8 range les objets de gabarit dans une liste par script, parcourue à chaque recherche. Elle n'a pas été vérifiée dans les sources de V8. Seule la loi est mesurée (`cause.mjs`). Firefox et Safari ne sont pas essayés.

## La réécriture

Un greffon Vite, `craftI18n()` de `@craft-ts/i18n/vite`, réécrit à la construction :

```
msg`a ${t} b`   ->   msg(["a ", " b"], t)
```

`msg` ne lit que `strings[index]` et `strings.length`. Le message est le même. Le code et le typage ne changent pas. Le serveur de développement et les tests gardent la source écrite.

Le correctif est `greffon.diff`. Il s'applique sur le commit `cc26f5d61`. Il n'est pas dans `libs/` de ce dépôt. Il contient le greffon, ses tests, l'export `./vite` et une section du README du paquet.

## Ce qu'elle laisse tel quel

Sans avertissement, et donc sans gain :

- `msg` réexporté par un module de l'application ;
- `import * as i18n` puis `` i18n.msg`…` `` ;
- `(msg)` ou `msg!` devant le gabarit ;
- un nom que le module déclare aussi ailleurs (paramètre, variable, classe, enum…) : aucun gabarit de ce nom n'est réécrit dans le fichier ;
- un gabarit à échappement invalide (`\u` seul), qu'une balise seule peut recevoir ;
- un gabarit dans l'appelé d'un `new` ;
- un module qui contient une barre oblique inverse juste devant un vrai caractère U+FFFD (voir plus bas) ;
- un fichier `.vue` ou `.svelte`, et un travailleur web sans le greffon dans `worker.plugins`.

## Deux pièges de l'analyseur et des positions

- **Barre puis U+FFFD.** L'analyseur de Vite 8.2.2 (oxc) se trompe sur cette suite quand un demi-codet échappé la précède : texte « cooked » faux, exception, ou arrêt du processus. Le greffon ne lui donne donc pas un tel module. Les formes échappées (`\uFFFD`, `\x5c`) ne sont pas touchées.
- **Fins de ligne.** La construction compte LF, CRLF, CR seul, U+2028 et U+2029. La carte du greffon les compte aussi, et les textes réécrits écrivent U+2028 et U+2029 en échappement. Les positions sont celles d'une construction sans greffon (test du correctif, à travers une vraie construction).

Une application qui détourne `@craft-ts/i18n` vers un `msg` à elle, qui lirait `strings.raw`, serait cassée.

## La preuve : même résultat

- La suite de la bibliothèque est jouée deux fois : telle quelle, puis avec la réécriture (`vitest.config.ts` du correctif).
- `hasard.mjs` : des modules TypeScript tirés au hasard (échappements, fins de ligne, jetons, gabarits imbriqués, import renommé). Messages et ordre d'évaluation comparés. Un gabarit laissé sans échappement invalide fait échouer le script, comme un module à barre devant U+FFFD qui serait réécrit. `SABOTAGE=1` est le témoin négatif.
- `verif.mjs`, sur les constructions du banc : témoin identique à l'octet ; 0 gabarit balisé avec le greffon ; mêmes catalogues avec et sans ; carte des sources relue ; une seule langue demandée en mode actif.

## Les commandes

Depuis la racine du dépôt.

```bash
export NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=$PWD/tmp/pw-browsers
R=apps/framework-benchmark/research/i18n-catalogues

CHARGES=3 node $R/cause.mjs                    # la loi, Chromium et Node
GRAINES=1,77 MODULES=2000 node $R/hasard.mjs   # le tirage
TEXTES=2000,8000 node $R/verif.mjs             # les contrôles
PASSES=15 CHARGES=5 NOM=ref-1 node $R/banc.mjs # la mesure, seule, machine calme
TEXTES=8000 LANGUES=2 OUTPUT=tmp/cat node $R/generer.mjs  # voir un catalogue
```

Node 24 est nécessaire : il lit les fichiers `.ts` du greffon.

`banc.mjs`, `verif.mjs` et `hasard.mjs` préparent une racine dans le dossier temporaire du système : `git archive` du commit de base, puis `greffon.diff`. Elle est effacée à la fin.

## Ce qui est mesuré

Des catalogues fabriqués (`generer.mjs`) : mots inventés, graine fixe, groupes de 20 clés, un texte sur cinq avec un jeton, un pluriel par groupe. `TEXTES` compte les gabarits, toutes langues réunies.

| variante         | contenu                                 |
| ---------------- | --------------------------------------- |
| `balise`         | toutes les langues, sans greffon        |
| `temoin`         | seconde construction de `balise`        |
| `greffon`        | toutes les langues, avec le greffon     |
| `active`         | la langue active seule, sans greffon    |
| `active-greffon` | la langue active seule, avec le greffon |

- `evaluation` : d'un repère posé avant les catalogues à la fin. La validation de `defineLocale` et la mise en place de la bibliothèque sont comprises : un socle de l'ordre de la milliseconde, le même avec et sans greffon. Le réseau non : les morceaux sont préchargés.
- En mode actif, l'`import()` dynamique est dans `evaluation`. Ce socle un peu plus haut défavorise `active` sur les petits catalogues.
- `import` : la durée de `import('/e.js')`, analyse du script comprise.
- Un contexte neuf par chargement. Ordre de Williams. Médiane par passe.
- Un écart est dit lisible au-delà de 10 % et de trois fois l'écart médian du témoin, cas par cas.
- Avec peu de passes, l'écart médian du témoin peut tomber à 0 % et tout paraît lisible. Ne rien conclure à 2 000 textes sans la série complète.
- Octets : les morceaux préchargés, bruts et gzip.

## « Langue active »

Le point d'entrée fait `await import('./fr.ts')` d'après `<html lang>`. Les autres langues sont des morceaux jamais demandés.

C'est une borne de ce que vaudrait un chargement par langue. Rien n'est écrit pour cela : pas de changement de langue, pas d'API. Ce serait un changement d'API.

## Limites

- Le greffon ne réduit ni le téléchargement ni l'analyse du script. Le paquet grossit un peu.
- Il ne sert qu'aux constructions Vite.
- La carte des sources ne place un point intérieur à un texte qu'au début de son gabarit.
- Un greffon tiers en `pre`, placé avant, change la source que celui-ci reçoit.
- La différence entre développement et production repose sur l'égalité des messages, prouvée ci-dessus.
