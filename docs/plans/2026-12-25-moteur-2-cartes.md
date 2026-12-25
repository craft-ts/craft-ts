# Second moteur : cartes du moteur actuel et pistes radicales

Rendus des orchestrateurs du lot 0 (Opus, lecture seule), le 25 décembre 2026, sur `7b8e29c`. Chaque carte décrit un sous-système que le second moteur doit pouvoir remplacer sans rien casser. Plan : [organisation](./2026-12-25-moteur-2.md), [lot 1](./2026-12-25-moteur-2-lot-1.md).

## Carte : liaisons-et-pilote

Chemins abrégés : `TB` = libs/component/src/lib/render/interpreter/template-bindings.ts ; `EL` = …/element-rendered-node.ts ; `EA` = …/element-attributes.ts ; `CI` = …/component-inputs.ts ; `RC` = …/render-context.ts ; `GR` = libs/core/src/lib/craft-generator-runtime.ts ; `RR` = …/reactive-read.ts ; `CE` = …/craft-effect.ts ; `CS` = …/host/craft-signal.ts ; `SR` = …/craft-service/service-runtime.ts ; `SM` = …/craft-service/service-metadata.ts ; `IJ` = …/host/craft-injector.ts. Tests : `interp` = libs/component/src/lib/render/interpreter.spec.ts. Lecture seule, rien n'a été exécuté.

### Ce qui est cree

**Création, par liaison de classe**

1. `containsRenderBinding` est appelé deux fois (EL:607, 625).
2. Deux fermetures, évaluer et appliquer (EL:611-612). `Map` des liaisons si c'est la première. Nom concaténé à chaque liaison (EL:839). Deux fermetures, corps et `clear` (EL:840, 848). Un objet `{source, effectRef}` (EL:853).
3. `RenderBindingEffect` et sa fermeture `() => this.run()` (TB:115, 155).
4. `ɵCraftRenderEffect` (CE:160), étiquettes du propriétaire (CE:179), `injector.run` (CE:186), détachement de l'abonné actif (CS:347).
5. Fermeture de `createEffect` et nœud alien-signals (CS:413).
6. Première évaluation, ci-dessous, puis chaînage au registre (CE:193).

**Chaque évaluation**

1. CS:413 → TB:167 → TB:179 → EL:840 → `className` (EA:161) → `resolveTemplateValue` (TB:351) → `executeTemplateCallback` (TB:273) → `executeYieldable` (yieldable.ts:371) → `ɵexecuteFactoryIn` (GR:598). Alloués : un tableau d'arguments, le générateur de la liaison.
2. `injector.run(drivePendingGenerator)` (GR:629). Au premier `yield`, un objet d'options puis `runCraftGenerator` (GR:532).
3. `yield* Service.drapeau()` :
   - piège `get` du Proxy et `Map` (SR:756, 850) ;
   - générateur du membre (SR:787), requête partagée (SR:781) ;
   - `resolveServiceYield` (GR:679) : tableau de repli, contexte, fermeture `resolve`, fermeture `untracked` ;
   - au retour : `isShortcutMethod`, générateur `readShortcutMember` (SM:73), générateur du lecteur (RR:630), requête et identité (RR:635-638).
4. Résolution de la lecture : recherche des observateurs (RR:543), `ɵnoticeRawPhaseRead` (GR:322), `ɵwithActiveReactiveReader`, puis la source.
5. `yield* inputs.nom()` :
   - piège `get`, `indexOf`, première lecture de la cellule (CI:163, 157) ;
   - coquille créée une fois, fermeture, Proxy et gestionnaire (CI:56-71) ;
   - à l'appel, seconde lecture (CI:58). Valeur simple : un `SettledInvocation`, sans suspension (CI:67). Lecteur passé par le parent : son générateur, dont les requêtes remontent au pilote.
6. `readResolvedBinding`, second `className` sur la chaîne, comparaison, écriture DOM.

La première relance ajoute un objet compteur (CS:417). Rien d'autre n'est réutilisé d'une passe à l'autre.

**Résolution d'un service et les 50 000 instructions**

Une lecture demande six recherches dans la chaîne d'injecteurs :

| Recherche               | Lieu                             |
| ----------------------- | -------------------------------- |
| enveloppes de yield     | GR:684                           |
| remplacements           | SM:314                           |
| jeton du service        | SR:1089                          |
| étiquettes d'hôte       | SM:299                           |
| registres `registerFor` | craft-register-for-runtime.ts:72 |
| observateurs de lecture | RR:546                           |

- Trois sont normalement absentes (enveloppes, registres, observateurs) et remontent jusqu'à la racine.
- Le lecteur déjà résolu garde le générateur du lecteur, la requête et la recherche des observateurs. Il évite les cinq autres recherches et les deux générateurs du raccourci.
- Le chiffre se retrouve par le journal (lignes 269-270) : (254,9 − 113,3) M / 2 950 ≈ 48 k ; (104,9 − 69,8) M / 700 ≈ 50 k.
- **Il est périmé.** Il date du 24 décembre (`c030112`). `b400b58`, le 25, a supprimé un parcours de tous les membres du service à chaque lecture (SR:1105-1115). Le journal ne contient pas de nouvelle mesure. La répartition entre postes n'est pas vérifiée.

### Semantique a preserver

**Toujours atteint**

- Première évaluation en erreur : effet arrêté, erreur relancée au montage. initial-binding-error.spec.ts:50.
- Erreur ultérieure propagée à l'écriture. Même fichier:124.
- Seule la liaison concernée se relance ; elle s'arrête à la destruction. interp:201, 231, 304.
- Résolution de service hors suivi réactif (GR:700). generator-template-tracking.spec.ts:64-104.
- Membres nommés à la première résolution. libs/core/src/lib/craft-service-member-marking.spec.ts:37, 242.
- Service `function` : nouvelle instance à chaque résolution (SR:1067). Même fichier:264 ; light-instance.spec.ts:331.
- Remplacement de service (SR:1033), craft-service-member-marking.spec.ts:80. Membre remplacé par une directive, service-driven-component.spec.ts:79.
- Raccourci lu ou exécuté. service-shortcut-binding.spec.ts:34, 45, 104.
- Étiquettes et numéros d'instance. light-instance.spec.ts:271, 331, 355.
- Garde de cycle (CS:423). craft-signal-cycle.spec.ts:13.
- L'erreur d'une lecture cédée part du pilote : aucun `iterator.throw` ni `return`. Le `catch` ou `finally` du générateur applicatif ne la voit pas. Aucun test trouvé.

**Atteint seulement si une lecture suspend ou lève**

Ordre dans TB:183-225 : reprise SSR ; suspension → `pendingBoundary`, puis `asyncStates`, puis SSR si `loading`, sinon `CraftUnhandledPendingError` ; réponse à distance → `clear`. Pour une exception : libération de `pendingBoundary`, `catchNode`, puis `asyncStates`, sinon `CraftUnhandledExceptionError`.

- `pendingNode` : pending-node.spec.ts:95, 169, 252.
- Exception vers `catchNode` et non vers l'attente : pending-node.spec.ts:292 ; sans frontière : catch-node.spec.ts:213.
- `asyncStates` : async-state-node.spec.ts:57, 131, 499 ; `clear` : async-state-transitions.spec.ts:33.
- Erreur technique jamais traitée comme métier : async-state-transitions.spec.ts:294.
- SSR : async-state-ssr.spec.ts:22, 48 ; ssr-hydration.spec.ts:257, 318.

Après un succès, `resume` et `exceptionBoundaryResolved` libèrent la frontière avec la liaison comme jeton (TB:228-235).

**Atteint seulement si installé**

- Enveloppes de fonction : résolues une fois par ambiant (RC:205). interp:3225.
- Enveloppes de yield de service, relues à chaque requête : craft-register-for.spec.ts:78 ; craft-service-member-marking.spec.ts:440.
- Registre `registerFor`, notifié à chaque lecture : craft-service-member-marking.spec.ts:412.
- Observateurs de lecture : reactive-read.spec.ts:69 ; craft-service-input.spec.ts:15.
- Pont étranger synchrone (GR:426) : aucun test trouvé sous `libs`.
- Trace en développement : enfants, blocs, defer et composants (TB:56, 83, 99), **pas les liaisons**. interp:553, 758.

### Coutures pour un second moteur

- **Aiguillage** : `ambientOf(context)` peut porter un drapeau « rien d'installé » (RC:108). Il existe déjà pour `fnAdapter`, `registry` et `development`. À ajouter : enveloppes de yield, observateurs, registres.
- **Pilote minimal** : appeler la fonction, avancer l'itérateur dans une seule entrée d'`injector.run`. Il reconnaît :
  1. fin immédiate (`done`) ;
  2. `REACTIVE_READ_REQUEST` : `ɵnoticeRawPhaseRead`, puis lecture hors du générateur ;
  3. `SERVICE_YIELD_REQUEST_MARKER` : résolution sous `untracked`, puis reprise avec l'instance.
- **Quand rendre la main** :
  - avant d'appeler la fonction, si `fnAdapter` n'est pas l'identité ;
  - avant la première requête, si une enveloppe, un observateur ou un registre est présent ;
  - à tout autre `yield` : dépendance exposée, dépendances suivies, `onAppStart`, attente, promesse, valeur étrangère. Le pilote actuel garde ainsi ses messages d'erreur.
- **Comment** : `runCraftGenerator` accepte déjà `first`, un résultat obtenu par l'appelant (GR:291, 313). Le relais se fait donc en cours de route, sans rejouer le générateur. La fonction n'est pas exportée par internal.ts ; `ɵexecuteFactoryIn` l'est (ligne 171), mais n'accepte pas `first`.
- **Suspension et exception** ne demandent pas de relais : ce sont des erreurs lancées. Un seul `catch` peut appeler la logique de TB:183-225, extraite en fonction partagée.
- **Effet** : un seul objet peut remplacer `RenderBindingEffect` et `ɵCraftRenderEffect`, s'il garde `report()`, `ɵeffectName()` et le chaînage du registre (CE:162-204).

### Ce qui peut devenir paresseux ou partage

- Les absences (enveloppes, observateurs, registres) : une fois par ambiant.
- L'instance de service, par couple injecteur et requête. La requête sans argument est déjà partagée (SR:781). Exclure `function`, les requêtes avec entrées et les services remplacés. Invalider à la destruction de l'injecteur.
- L'identité de lecture (RR:637) ne sert qu'aux observateurs et au nom du lecteur dans `craftComputed` (craft-computed.ts:185) : une par lecteur suffit.
- Nom de l'effet : à mettre en cache, comme `attributeNames` (EA:530). Il n'est lu que par le rapport et l'erreur de cycle.
- La fermeture `clear` n'est appelée que si une réponse à distance existe.
- Compteur de cycle : déjà paresseux.

### Risques

- **La démo n'est pas dans le cas « rien d'installé », même en production.** apps/demo/src/app/app.config.ts:155 et 176 posent une enveloppe de fonction et le suivi de corrélation, qui en pose une autre (correlation-id-plugin.ts:157). Toutes ses liaisons reviendraient au pilote actuel. Le gain de la page de mesure ne s'y transférerait pas sans un chemin léger pour les enveloppes.
- Une lecture directe à la place d'une lecture cédée lève _dans_ le générateur : un `try/catch` applicatif avalerait `CraftNotSettled`.
- Résoudre un service sans `untracked` abonne la liaison à tout ce que lit sa construction.
- La recherche des étiquettes n'est pas neutre : elle peut tirer le numéro de l'instance (component-host.ts:250-255, RC:141). La sauter peut changer l'ordre des numéros et les étiquettes.
- Un cache de service peut survivre à une route, à un fournisseur placé plus bas ou à un remplacement. Le journal (ligne 287) exige des tests sur ces trois cas.
- `ɵinjectCraftSsrPolicy()` lit l'injecteur ambiant (TB:190). Ce contexte est ouvert au premier passage (CE:186), pas par l'effet lors d'une relance.
- Sans `ɵnoticeRawPhaseRead`, un `asyncStateNode` peut perdre sa source sur une lecture brute. async-state-computed.spec.ts:93.
- Les liaisons n'ont pas l'isolement d'erreurs de `craftWatch` (CS:304, 343). Une erreur tardive peut laisser d'autres effets en attente (CS:87-90). Le modifier change le comportement observable.

## Carte : composant

Lecture seule : rien n'a été exécuté. Abréviations : CRN = `libs/component/src/lib/render/interpreter/component-rendered-node.ts` ; RC, CI, CH, BP = `render-context.ts`, `component-inputs.ts`, `component-host.ts`, `body-passes.ts` (même dossier) ; LI = `light-instance.spec.ts`, IS = `render/interpreter.spec.ts`, BPS = `component-body-passes.spec.ts`, CPS = `component-providers.spec.ts` (`libs/component/src/lib`).

### Ce qui est cree

Cas : sans service, sans composition, une entrée lecteur.

**Avant l'instance**

1. `ɵComponentVNode` (`component.ts:388`), puis contexte de nœud, identité et son tableau de segments (RC:512).

**Constructeur** 2. `ComponentRenderedNode` : 3 tableaux vides et `BodyPasses` (CRN:129-133). 3. `traceState`, `AsyncStateScope` (2 `Set`, 1 `WeakSet`), chaîne `rootScope`, copie de `RenderEnvironment` (21 champs), `RenderContextState` (CRN:162-171, RC:433). 4. Par entrée, `ɵcraftPrivateCell` : boîte, signal, fermeture (`core/src/lib/host/craft-signal.ts:186`). Une cellule de plus pour les propriétés d'hôte, même vides (CRN:191). 5. Tableau et fermeture des coquilles, fonction cible, `Proxy`, `ComponentInputsHandler`, `args` (CRN:197-218). 6. `ComponentScope`, puis injecteur natif. Déclarations partagées par définition (CRN:233-244, CH:268) ; `InjectorExtra` et `DestroyRef` à la demande. 7. `RenderAmbient` (CRN:273). 8. Trace `create`, en développement seulement (CRN:282). 9. Registre : **le numéro est tiré tout de suite** (CRN:798), même sans enveloppe pour lire l'inscription. Sans enveloppe, `ɵregisterCraftTarget` rend une libération vide partagée (`craft-register-for-runtime.ts:198`). 10. `FragmentRenderedNode` à racine unique, sans commentaires si le contenu est un élément (CRN:316). 11. `ɵCraftRenderEffect`, corps, effet du noyau et fermeture d'arrêt (CRN:362, `craft-effect.ts:160`).

**Première passe, dans l'effet** 12. Lecture de la cellule d'hôte, nouveau `RenderContextState`, 5 fermetures environ, injecteur de passe (CRN:384-423, BP:37). 13. À la première lecture de `inputs.x` : fermeture, `Proxy` et `InputShellHandler` (CI:56). Ils sont gardés pour l'instance. 14. Corps, propriétés d'hôte, puis montage des enfants. 15. Après la passe : suivi par le registre d'instantanés (`craft-effect.ts:193`), puis `scope.effect` (CRN:457).

**Destruction** (CRN:1119) : trace, effet, liaisons d'hôte, vue (enfants), injecteur. Ce dernier libère la passe, le `DestroyRef`, les autres rappels, puis `scope.effect`. Toutes les étapes passent, et les erreurs sont regroupées à la fin.

### Semantique a preserver

**Toujours atteints**

- **Mise à jour groupée** : le parent écrit toutes les entrées dans un `ɵcraftBatch`, donc une seule passe de l'enfant (CRN:1038 ; `component-props-batch.spec.ts:23`). Les clés sont figées au montage : une entrée ajoutée ensuite est ignorée, une entrée retirée devient `undefined`. Test : aucun trouvé.
- **Abonnement par accès** : lire `inputs.x` lit la cellule, même sans appel (CI:157). Dans le corps, un nouveau lecteur relance donc le corps ; lu seulement dans une liaison, non (IS:3798, IS:1836).
- **Coquille stable** pour un lecteur ou une primitive. Une fonction ordinaire reçoit une nouvelle enveloppe à chaque accès (CI:30).
- **Propriétés d'hôte** : la comparaison porte sur les valeurs, et une différence relance le corps (CRN:1048 ; IS:3798, IS:3847). Elles vont au premier élément ou composant rendu (`vnode.ts:2246`) ; fusion des classes : IS:1868. Les événements suivent la même voie ; seul leur typage a été vu testé (`host-event-names.spec.ts:80`). À la racine, `HostPropertyBindings` écrit aussi sur l'hôte (CRN:173, 424).
- **Corps rejoué** : pas de comparaison des descriptions. Chaque enfant est repris par position via `patch`, sinon remplacé (`rendered-children.ts:137`). Un composant n'est repris que si composant et injecteur sont les mêmes (CRN:1024).
- **Passe** : la nouvelle s'affiche avant la libération de l'ancienne. Une passe en échec est gardée jusqu'à la suivante (BPS:19, 120, 143, 165).
- **Services** : ils sont créés à la première lecture et gardés d'une passe à l'autre (BPS:94, CPS:35, CPS:116). La liste issue de `componentProviders` est calculée une fois, hors suivi (CRN:223).
- **Ordre des `onDestroy`** : LI:76 (vue), LI:95 (injecteur détruit directement), LI:115, LI:207. Aucune passe ne démarre pendant une destruction (LI:156).
- **Injecteur** : identité stable (LI:440), élément hôte propre (LI:462), lignes isolées (LI:481).
- **Numéros** : parent avant enfants, composant avant ses directives, compteur partagé avec les services (LI:271, LI:331, IS:903).
- **Échec initial** : l'effet est arrêté, puis l'erreur relancée (`render/initial-binding-error.spec.ts:93`).

**Atteints seulement si**

- **Service abstrait fourni** : son exception est levée même s'il n'est jamais lu (CRN:369, CH:61). Test de propagation : CPS:305.
- **Contenu projeté** : il garde l'injecteur et le contexte de son déclarant (IS:933, IS:1118). Ses clés d'hydratation viennent du lieu de montage (`ssr-hydration.spec.ts:719`).
- **Composition autre que fournisseurs seuls** (`catchNode`, erreurs de champ) : chemin séparé (CRN:323, 476 ; BPS:70).
- **Enveloppe de cible** : noms et ordre (LI:303).
- **Observateur du registre** : étiquettes lisibles après destruction (LI:355).
- **Développement** : traces (LI:413, LI:424).
- **Hydratation ou rendu serveur** : bornes en commentaires (`fragment-rendered-nodes.ts:776`).
- **Frontière** : l'exception du corps y remonte et la vue est vidée (CRN:429).

### Coutures pour un second moteur

- `mount-node.ts:149` crée l'instance. `installMountNode` (`rendered-children.ts:77`) remplace l'aiguillage sans toucher aux nœuds actuels.
- **La racine n'y passe pas** : `interpreter.ts:92` et `:142` appellent le constructeur directement. Elle peut rester à l'ancien moteur.
- Contrat à tenir : `RenderedNode`, soit `kind`, `firstNode`, `lastNode`, `patch`, `destroy(detached)` (`rendered-children.ts:27`). `updateProps`, `updateContext` et `locator` ne servent qu'à la racine.
- Tri proposé, une fois par définition (`WeakMap`, comme CH:260) : léger si aucune `composition`, aucun `meta.providers`, aucun `service`, un seul `scopeOwner`. Et selon le contexte : `mode === 'create'` sans `emitHydrationKeys`. Le reste va à l'ancien moteur.
- Un enfant de l'ancien moteur demande un `RenderContext` complet. Une instance légère doit savoir le fabriquer à la demande.

**Minimum par instance**

- composant, contexte parent et contexte de déclaration ;
- props courantes et clés figées ;
- vue ;
- numéro, ou moyen de le retrouver à l'identique ;
- état détruit ;
- objet d'entrées et coquilles stables une fois lus ;
- abonnement du corps s'il a lu un signal.

### Ce qui peut devenir paresseux ou partage

| Élément                  | Lu par                                          | Piste                                                                             |
| ------------------------ | ----------------------------------------------- | --------------------------------------------------------------------------------- |
| Injecteur de passe       | `inject`, primitives et `onDestroy` du corps    | à la première demande ; aucun n'a servi sur la page (`perf-web-decisions.md:215`) |
| Injecteur d'instance     | services, `DestroyRef`, enfants                 | à la demande ; 1 734 sur 1 735 sans fournisseur propre (même fichier, l. 216)     |
| `AsyncStateScope`        | `asyncStateNode`, lectures suspendues           | à la première inscription                                                         |
| Cellule d'hôte           | corps rejoué                                    | seulement s'il existe des propriétés d'hôte, ou à leur apparition                 |
| `Proxy` des entrées      | corps                                           | gestionnaire commun, ou prototype à accesseurs par liste de clés                  |
| Contexte par passe       | `content`, `renderContent`, appels de composant | à la première demande                                                             |
| `resolvedServices`       | erreurs de champ, directives                    | tableau vide partagé avant ajout                                                  |
| `traceState`, nom d'hôte | traces, registre                                | à la lecture                                                                      |
| Effet du corps           | signaux lus                                     | supprimer si aucune dépendance                                                    |

**Avertissement mesuré.** W1 a essayé les entrées sans signal et les effets sans dépendance rendus au noyau. Le remontage est passé de −5,3 % à +2,1 %, et ces étapes ont été retirées (`perf-web-decisions.md`, « W1, étapes 2 et 3 »). Cause supposée, non prouvée : un ensemble de lecteurs par case. Une cellule paresseuse ne doit pas en recréer un.

### Risques

- **Numéros tirés à la demande** : l'ordre changerait, donc les adresses, sans erreur visible. Le rejeu tolère un décalage si l'adresse est unique, et refuse de deviner sinon (`insert-typed-pipes.spec.ts:32`, `:52`). Il faut réserver le numéro au montage.
- **Injecteur créé tard** : il s'ajoute en fin de liste chez son parent. L'ordre de LI:95 changerait, et un enfant créé avant lui aurait un autre parent d'injection.
- **`inject(CraftInjector)` dans le corps** rend l'injecteur de passe, et LI remonte par `ɵparent`. Exécuter le corps dans l'injecteur du parent attacherait effets et `onDestroy` au mauvais propriétaire.
- **Corps sans abonnement** : sans suivi au simple accès `inputs.x`, le corps ne serait plus relancé. Des valeurs resteraient périmées.
- **Suivi qui fuit** : le montage de l'enfant a lieu dans l'effet du parent. Toute lecture non isolée y abonnerait le parent.
- **Effet supprimé faute de dépendance** : `patch` doit encore pouvoir relancer le corps. Le compteur d'effets du registre change aussi, et LI:156 et LI:207 le lisent.
- **Service construit pendant le corps** : ses lectures ne doivent pas abonner l'effet de rendu (`generator-template-tracking.spec.ts:89`).
- **Déclaration non rafraîchie** : `patch` ne met pas à jour `declarationContext`. Test : aucun trouvé.
- **Échec au montage** : le constructeur relance sans détruire son injecteur (CRN:447-450), qui reste attaché au parent. À trancher : reproduire ou corriger.

**Non vérifié** : le coût individuel de chaque objet, l'exécution des tests cités, et le propriétaire exact (passe ou instance) d'un service `providedIn: 'function'`.

## Carte : elements-enfants-controle

Lecture seule, aucun test lancé. Abréviations : `ERN`, `EA`, `RC`, `CF`, `FR`, `RX`, `MN`, `TB` = `element-rendered-node.ts`, `element-attributes.ts`, `rendered-children.ts`, `control-flow-rendered-nodes.ts`, `fragment-rendered-nodes.ts`, `render-context.ts`, `mount-node.ts`, `template-bindings.ts` (tous dans `libs/component/src/lib/render/interpreter/`). Tests : `IS` = `render/interpreter.spec.ts`, `CI` = `render/controlled-inputs.spec.ts`, `EC` = `apps/edge-cases/src/dom/`.

### Ce qui est créé

**Par élément**

1. `ɵElementVNode` (vnode.ts:1880), puis le tableau de `normalizeChildren` (vnode.ts:2266), un par liste d'enfants.
2. Contexte `RenderContextState` à 6 champs, identité et tableau de segments (RX:510-529 ; core `craft-render-identity.ts:143`). Un texte client réutilise le contexte du parent (RX:503-509).
3. Nœud hôte inséré **avant** ses propriétés et ses enfants (MN:116-132).
4. `ElementRenderedNode` : 16 champs, 3 tableaux vides (ERN:421-441).
5. Cible de rejeu : enregistrement chaîné et entrée de `WeakMap` (ERN:452 ; core `craft-replay-target.ts:130`).
6. `patchProperties`, dans l'ordre : attributs, `class`, `style`, événements, directives, `data-craft-name` (ERN:560-773). Deux `Object.keys`, puis un parcours des enfants et une opération de `WeakMap` pour les noms de localisation, même sans nom (ERN:767 ; locator.ts:559-598).
7. Pas de table d'attributs au premier passage, sauf avec `attrs` (ERN:565-605).

**Par liaison d'attribut** : `AttributeBinding`, deux fermetures, une référence `{destroy}` (EA:596-650), `RenderBindingEffect` et `ɵCraftRenderEffect` (TB:131-165). `class` et `style` : quatre fermetures et une entrée `{source, effectRef}` (ERN:607-620, 835-853).

**Par événement** : une `Map` de candidats, une `Map` d'écouteurs, une fermeture, un `renderer.listen` par élément, sans délégation (ERN:671-734). Au déclenchement :

- gestionnaire relu dans `this.props`, puis objet `CraftDomEvent` ;
- hooks résolus par injection ;
- lot, contexte d'injection, hooks, action ;
- resynchronisation après `input`/`change`.

`button('save', {...})` pose `localName` (hyperscript.ts:424-438). Le nom d'interaction joint composant, balise, `localName` et événement (EA:68-77).

**Par `for`** : 2 commentaires (MN:166-167), un signal descripteur, deux créations d'ordonnanceur, une recherche par injection, un effet (CF:143-177). Source lue **au moins deux fois** par passe (CF:159-173).

**Par ligne**

- `traceState`, cellule et lecteur d'index, entrée (CF:285-298) ;
- contexte et identité (CF:299-309), **recréés à chaque rendu de ligne** (CF:468-474) ;
- fragment et 2 commentaires (CF:342-348) ;
- effet `for-item` (CF:419) ;
- lecteur d'item par rendu (CF:451).

**Par `if` ou `match`** : signal descripteur, fragment, 2 commentaires, effet (CF:542-559, 628-638).

**Quand `patch` est-il appelé ?** Jamais pour une liaison simple. Seulement si une fonction rendant des enfants est rejouée :

- corps de composant (component-rendered-node.ts:421) ;
- `if` dont l'effet se relance, même si la condition reste vraie : `whenTrue` est rappelée sans garde booléenne (CF:553-557) ;
- source de `match` (CF:633) ;
- ligne dont l'item, le modèle ou un signal lu dans le modèle change (CF:272-278, 419) ;
- vue `empty` sur nouvelle passe vide (CF:235) ;
- projections, directives, frontières.

La page de mesure ne rejoue aucun corps, selon `runtime-direct.md`.

### Sémantique à préserver

**Toujours**

- Liaison isolée, corps non rejoué : IS:201, 231, 278.
- Nœud gardé quand `if` reste vrai : IS:368. Branche fausse libérée : IS:336, EC `conditional.spec.ts:28`.
- `if` récupérable après une branche qui lance : IS:2208.
- Lignes : seule la ligne modifiée est rejouée : IS:406, 441. Lignes fixes non déplacées : IS:496, 3761. Focus : EC `keyed-list.spec.ts:205`.
- Clé dupliquée : erreur **avant** toute mutation, puis reprise possible (CF:210-219) : IS:3483.
- Lecteur d'index stable par durée de vie de ligne : IS:3338. Déplacement sans rejeu : IS:3278. Modèle lisant l'index rejoué : IS:3372.
- Index et ordre du DOM publiés avant les effets dépendants : IS:3579.
- Changement de `itemTemplate` : toutes les lignes sont rejouées, nœuds gardés : IS:3483.
- Un seul lot par gestionnaire : EC `events.spec.ts:90`, CI:236. Gestionnaire survivant aux rendus : IS:710.
- `value`/`checked` : retour à l'état après refus : CI:24, 45. Composition IME (trois écouteurs, `input`/`textarea` seulement, EA:622-643) : CI:67-224. La resynchronisation exige un gestionnaire `input` ou `change` sur l'élément (ERN:728).
- `select` : réaffecté après les enfants (ERN:480), et mémoire de valeur dans l'adaptateur navigateur pour les options tardives : EC `inputs.spec.ts:147`.
- Dialogue ouvert après les enfants : `dialog-modal.spec.ts:23`, 55.
- Sécurité (EA:375-483) : `srcdoc` et `on*` refusés, `innerHTML` de confiance, URL filtrées, styles contrôlés : `resource-origin-policy.spec.ts`, EC `inputs.spec.ts:250-272`, `svg.spec.ts:88`. Politique relue dans l'injecteur du nœud (EA:155) : `resource-origin-policy.spec.ts:73`.
- SVG et `foreignObject` : `svg.spec.ts:11`, 38.
- Destruction : tout est libéré malgré les erreurs ; les descendants d'un élément retiré ne sont pas détachés un à un : IS:3938.
- Première évaluation qui lance : effet arrêté : `initial-binding-error.spec.ts:50`.

**Seulement si installé**

- Hooks DOM, nom d'interaction, ligne répétée : IS:826 ; `libs/ai/src/lib/debug-session-dom-target.spec.ts:67`, 109.
- Ordonnanceur `frame` ou injecté (l'injecté prime sur la politique, CF:370) : IS:2500, 2621, 3450, 3521, 3551.
- Traces de développement : IS:553.
- Rejeu : l'adresse d'une ligne est instable si `String(key) === String(index)` à sa **création** (CF:304). Le marquage est testé dans core (`craft-replay-target.spec.ts:101`) ; aucun test trouvé du calcul fait par `for`.
- Suspension : liste vidée sans afficher `empty` (CF:176) ; `pending-node.spec.ts:169` porte sur la suspension avant la première ligne.
- `matchNode` marque le code d'exception comme traité (CF:677) : `composition.spec.ts:161`.
- Hydratation : création des lignes dans l'ordre du document (CF:265) : `ssr-hydration.spec.ts`, cas exact non vérifié.

### Coutures pour un second moteur

1. `installMountNode` (RC:77, appelé dans `render/interpreter.ts`). Une répartition alternative traite les nœuds chauds et délègue le reste à `mountNode`. Contrat : `RenderedNode` (RC:27-39).
2. Condition d'entrée : ni `isHydrating`, ni `emitHydrationKeys`, ni `ssr`. Le code actuel a déjà ce raccourci pour les textes et les éléments (MN:58, 77, 115).
3. Déléguer à l'ancien nœud les éléments avec `directives`, `asyncPhase`/`observePhase`, `attrs`, `dialog`, `select`, ou `value` liée.
4. Garder `applyAttribute`, `applyStyles` et `className` : ils ne demandent qu'un contexte et un hôte. Un chemin court est possible pour un nom d'attribut classé sûr une fois pour toutes.
5. Écrire par `context.renderer` : la mémoire du `select` et les hôtes de test ou terminal en dépendent.
6. Pour les nœuds délégués, fournir un vrai `RenderContext`, créé au moment de déléguer.

### Ce qui peut devenir paresseux ou partagé

| Calculé tôt                                                                  | Lu par                                           | Proposition                                                                              |
| ---------------------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Contexte et identité par élément                                             | rejeu, enfants délégués, clés d'hydratation      | parent et position, matérialisés à la demande                                            |
| Cible de rejeu                                                               | capture et résolution (`libs/ai`, `defer`)       | lien élément → nœud, index construit à la demande                                        |
| Noms de localisation                                                         | localisateurs (locator.ts:837)                   | dériver des enfants du vnode                                                             |
| Signal descripteur de `for`/`if`/`match`                                     | `patch` seulement                                | relance explicite de l'effet                                                             |
| Ordonnanceur, `pendingTasks`                                                 | listes progressives                              | instance synchrone partagée                                                              |
| Cellule d'index                                                              | modèle qui lit l'index, hook (via `entry.index`) | créer à la première lecture                                                              |
| Contexte de ligne, double                                                    | modèle, `declarationContext` des enfants         | un seul par ligne ; les deux n'ont pas le même contenu (`repeatedItem` absent du second) |
| `CraftDomEvent`                                                              | hooks                                            | n'allouer que si un hook existe                                                          |
| `containsRenderBinding`, deux fois ou plus par `class`/`style` (ERN:607-656) | `patchProperties`                                | classer une fois                                                                         |

Une source tableau fixe permet de sauter la réconciliation, mais `patch` peut remplacer le descripteur : garder de quoi la reconstruire.

### Risques

- **Commentaires de ligne** : l'actionneur de page lit `craft-for:<clé>:start` (core `dev-tools-page-actor.ts:480`). Les supprimer casse le ciblage par ligne ; son test utilise du HTML écrit à la main et resterait vert.
- **Lecture unique de la source** : une source publiée par un effet vidé en fin de lot serait perdue (CF:160-173). Aucun test dédié trouvé.
- **Autre algorithme de déplacement** : il change les nœuds réinsérés, donc le focus et les iframes. Le parcours actuel va de droite à gauche, sans sous-suite minimale (CF:336-355).
- **Garde booléenne sur `if`** : elle supprime des rappels de `whenTrue` aujourd'hui observables.
- **Effets sans dépendance abandonnés** (choix du prototype) : ils disparaissent du registre des effets actifs (core `craft-effect.ts:193`).
- **Clonage ou montage hors document** : change le moment où un élément personnalisé voit ses attributs et ses enfants.
- **Ordre des attributs et des écouteurs** : l'écouteur IME `input` doit précéder celui de l'application, car la resynchronisation suit le gestionnaire.
- **Remplacement** : le nouveau nœud est monté avant la destruction de l'ancien (RC:141-149) ; les surplus sont détruits en ordre inverse.
- **Différence déjà présente** : au montage, `dialog` et `asyncSlot` donnent un contexte dérivé aux enfants (ERN:461-479) ; au `patch`, les enfants ajoutés reçoivent `this.context` (ERN:548-555). Niveau de titre et placement peuvent donc différer. Lu dans le code, non reproduit.

## Carte : contexte-identite-registre-rejeu

Abréviations : `RC` = `libs/component/src/lib/render/interpreter/render-context.ts`, `CRN` = `component-rendered-node.ts`, `ERN` = `element-rendered-node.ts`, `CF` = `control-flow-rendered-nodes.ts` (même dossier) ; `core/` = `libs/core/src/lib/`. Tout vient de la lecture du code : rien n'a été exécuté.

### Ce qui est cree

**Par instance simple, dans l'ordre**

1. Contexte (6 champs) et identité `[nom, index]` : RC:512-519. L'identité garde parent et segments ; `path` et `hydrationKey` sont calculés à la première lecture (`core/craft-render-identity.ts:77-109`). Seule la validation Unicode est immédiate (`:60`).
2. Second contexte et copie de l'environnement (21 champs) : CRN:163, RC:254-276.
3. `ComponentScope` (identité, élément) : CRN:233. Injecteur : CRN:240. `RenderAmbient` : CRN:273.
4. **Numéro d'ordre tiré tout de suite**, avant le corps : CRN:292 → CRN:797-802 → RC:169.
5. `ɵCraftRenderEffect` « component-render », inscrit au registre **après** sa première passe : CRN:362, `core/craft-effect.ts:186-194`.
6. Un contexte par rendu du corps : CRN:387.

Une composition autre que `componentProviders` seul prend un autre chemin (CRN:323-348).

**Par nœud**

- Un contexte et une identité (RC:495-530). Le texte réutilise le contexte parent hors hydratation (RC:503-509).
- Pour **chaque élément, nommé ou non** : un enregistrement chaîné et une entrée `WeakMap` (ERN:452, `core/craft-replay-target.ts:130-144`). Aucun chemin lu ni haché.
- Ligne de `forNode` : `item:<clé>`, stabilité et `repeatedItem` (CF:299-309), puis une seconde identité pour le gabarit (CF:468-474).

**Par liaison** : `RenderBindingEffect`, une fermeture et un `ɵCraftRenderEffect` (`template-bindings.ts:153-158`). Il reste inscrit même sans dépendance.

### Semantique a preserver

**Toujours atteint**

- Compteur **unique par application**, partagé par composants, directives et services, dans l'ordre de montage : `Page#1, Plain#2, Decorated#3, marked#4, boxed#5, Inner#6` (`light-instance.spec.ts:271`, `:303`) ; services (`:331`). Une application le voit en lisant `HOST_TAG_LIST` (`interpreter.spec.ts:878`, `:903`).
- Étiquettes d'effet lisibles après destruction : `light-instance.spec.ts:355`. Étiquettes de route insérées avant la dernière : `craft-effect.spec.ts:460`.
- Moment du retrait de l'effet de rendu : `light-instance.spec.ts:156`, `:207`.
- Segment Unicode mal formé rejeté à la création : `craft-render-identity.spec.ts:67`.

**Seulement si un consommateur est là**

| Comportement                                   | Lecteur                                                       | Tests                                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Clés `data-craft-hk` et `hk:`                  | rendu serveur, hydratation                                    | `ssr-hydration.spec.ts:63`, `:719`, `:750`, `:866`                                        |
| Adresse capturée ou résolue, ambiguë, instable | sessions, rejeu (`libs/ai`)                                   | `craft-replay-target.spec.ts:10-112`                                                      |
| Ligne répétée et nom d'interaction             | crochets d'événement DOM                                      | `libs/ai/src/lib/debug-session-dom-target.spec.ts:92`, `:114` ; `interpreter.spec.ts:871` |
| Segment `item:` cherché dans `path`            | transfert de valeurs (`core/craft-primitive-registry.ts:568`) | `ssr-hydration.spec.ts:1119`, `:1157`                                                     |
| Nom d'hôte passé aux enveloppes                | `provideCraftTargetWrapper`, `craftRegisterFor`               | `light-instance.spec.ts:303`                                                              |
| Traces de création et de rendu                 | mode développement                                            | `light-instance.spec.ts:413`, `:424`                                                      |
| Rapports d'effets                              | outils de développement (`core/dev-tools-hook.ts:200`)        | `craft-effect.spec.ts:493`                                                                |

**Exception** : `deferNode` lit une adresse à chaque montage (`defer-rendered-node.ts:74-88`). La capture reconstruit l'index, donc calcule le chemin et l'empreinte des cibles vivantes (`craft-replay-target.ts:105`, `:194`).

**Trou de couverture** : je n'ai trouvé aucun test de `libs/component` qui fixe l'adresse de rejeu d'un élément rendu, ni l'instabilité quand `clé === position` (CF:304-306).

`locator.ts` ne dépend ni de l'identité ni du registre. À l'exécution, il lit le DOM, le dernier gabarit et une `WeakMap` de noms de contenu écrite à chaque passe de propriétés (`locator.ts:557`, ERN:767). Il sert aux tests, via `mountInterpretedComponentTemplate`.

### Coutures pour un second moteur

- **Identité** : `CraftRenderIdentity` est une interface `{path, hydrationKey}`. Un enregistrement compact avec deux accesseurs suffit. Piège : `ɵchildCraftRenderIdentity` sur un parent d'une autre classe recopie tout le chemin (`craft-render-identity.ts:148`). Il faut donc étendre la classe existante, ou convertir à la frontière vers l'ancien moteur.
- **Rejeu** : `ɵlinkCraftReplayTarget(element, {path}, stable, tree)` accepte déjà une source paresseuse.
- **Registre** : `ɵtrackActiveEffect` accepte tout objet doté de `report()` (`core/take-app-snapshot.ts:28`). L'objet liaison peut être lui-même la source.
- **Étiquettes** : `RenderAmbient` satisfait `ɵCraftEffectOwner` ; une instance légère peut l'implémenter.
- **Contexte** : `stateOf` accepte un `RenderContext` en données simples (RC:376), utile pour confier un sous-arbre à l'ancien moteur.

**Enregistrement minimal proposé** (déduction, non mesurée)

- Instance : `parent, définition, index, numéro`, plus les étiquettes du parent d'injection s'il n'est pas une instance.
- Ligne : `parent, clé, index courant, stable`, ce dernier figé à la création.
- Élément : `élément, parent, segment`. Le nom et la stabilité se lisent sur le descripteur et la ligne.
- Liaison : `propriétaire, nom`, plus les liens du registre.

**`runtime-only.mjs` n'est pas réutilisable tel quel**

1. **Il doit échouer aujourd'hui, avant toute comparaison.** Il cherche `const injector = ɵinject(CraftInjector);` avec 4 espaces (`:191`) ; la fixture en a 2 (`src/craft/main.ts:71`), donc l'assertion `:181` tombe.
2. Il importe ensuite `ɵcaptureCraftReplayTarget` et `ɵresolveCraftReplayTarget` depuis `@craft-ts/core` (`:187`). Je ne les trouve exportés que par `internal.ts:141-145`.
3. Une variante est une référence git ou `WORKTREE` (`:243-267`) : deux moteurs du même arbre derrière une bascule ne sont pas exprimables. Il faut une option de construction ou une racine, comme `@racine` dans `page-lab.mjs:41`.

Ce qu'il compare, sur 30 lignes, avec et sans index (`:576-601`) :

- après montage : nombre d'effets, empreinte **ordonnée** de `[source, étiquettes]`, adresses et résolution des `[data-row]` ;
- après actions : les mêmes, plus le descripteur de `#rows` et le nombre d'éléments, textes et commentaires ;
- après destruction : zéro ligne, zéro effet, `#rows` non enregistré.

Il ne compare ni le HTML, ni les attributs, ni les cibles internes, ni les clés d'hydratation. Sa fixture n'a ni directive, ni projection, ni `ifNode`, ni `deferNode`.

**Mieux adapté** : `research/compilateur-fusion/verif.mjs`. Il compare deux racines (`RACINE`, `APRES`) sur la page de mesure, au montage puis à chaque étape : DOM, attributs, adresse, stabilité, résolution et noms du localisateur de **chaque élément**. Limite : il ne signale que les effets en trop. Un effet manquant est affiché mais n'échoue pas, et l'ordre n'est pas vérifié. À durcir.

### Ce qui peut devenir paresseux ou partage

- **Déjà paresseux** : chemin, clé, empreinte, liste d'étiquettes d'une instance sans fournisseur, rapports.
- **Encore immédiat, à supprimer** : contexte et identité par élément. L'index de montage reste la position dans la liste (`rendered-children.ts:137-178`), sauf `appendChildren` et `prependChildren`, qui donnent l'identité du parent (`fragment-rendered-nodes.ts:379`, `:390`).
- **Cibles** : l'enregistrement par élément peut disparaître si l'arbre rendu est parcourable à la demande. Il faut garder l'adresse après démontage (`craft-replay-target.ts:92-94`).
- **Numéro d'ordre** : doit rester tiré au montage. Le différer changerait les numéros selon l'ordre de lecture.
- **Double identité de ligne** (CF:300 et CF:470) : partageable.
- **Validation Unicode** : inutile sur les index ; à garder pour clés et noms.

### Risques

- **Numérotation du prototype** : `contrats` compte par définition (`rt.ts.txt`, `mountComponent`), le moteur par application. Les étiquettes différeront. Le coût de 1 à 4 % ne valide donc pas des contrats identiques.
- **Cibles du prototype** : seuls les éléments nommés y sont inscrits. La capture remonterait à un ancêtre et changerait `componentPath` et `localTargetPath` : les sessions enregistrées ne se résoudraient plus.
- **Liaisons sans dépendance** : le prototype en abandonne 730. Elles disparaîtraient des rapports. Garder une inscription légère, ou faire accepter ce changement.
- **Ordre du registre** : enfants avant parents. Un ordre du document change l'empreinte et les suffixes d'identifiants en double des outils.
- **Serveur et client sur deux moteurs** : un ordre de tirage différent décale les adresses des primitives. Pour des instances répétées, les valeurs transférées sont abandonnées avec un avertissement (`core/craft-primitive-registry.ts`, `CRAFT_TRANSFER_PRIMING_UNMATCHED`).
- **Segment `item:` perdu** : une ligne pourrait recevoir l'état d'une autre.
- **Stabilité recalculée à la lecture** au lieu d'être figée : les adresses changeraient de statut après un tri.
- **Segments `for:<source>` et `if:<condition>`** (RC:520-523) : les remplacer par un index casse sessions et hydratation.

## Carte : bascule-et-preuves

Limites : aucune commande de test, lint ou construction n'a été lancée. `20883d4f9` est absent de ce clone superficiel. `432a33313` y est une racine greffée : son `--stat` n'est pas un vrai diff. J'ai lu ses fichiers, et le retrait `c5018d9` comme diff inverse.

### Ce qui est cree

Du démarrage au premier nœud (`I` = `libs/component/src/lib/render/interpreter`) :

1. `bootstrapCraft` (bootstrap.ts:180) crée la plateforme (:181) et l'injecteur (:64), puis `ɵstartCraftApp` (:93) monte tout de suite (:132) ou après l'attente (:148-160).
2. `mountCraftComponent` (bridge.ts:51) appelle `mountInterpretedComponent` (interpreter.ts:60), puis `…WithOptions` (:79).
3. **La racine est un `new ComponentRenderedNode` écrit en dur** (interpreter.ts:92 ; :142 pour les gabarits de test). Elle ne passe pas par `mountNode`.
4. Tous les enfants passent par la liaison `mountNode` (I/rendered-children.ts:72), installée par `installMountNode(mountNode)` (interpreter.ts:37). Appels : rendered-children.ts:142 et :165 ; fragment-rendered-nodes.ts:336, :379, :390.

Autres entrées vers l'interpréteur :

| Entrée            | Lignes                     |
| ----------------- | -------------------------- |
| Hôte personnalisé | bridge.ts:102              |
| Tests             | testing.ts:395, :695, :764 |
| Hydratation       | hydrate.ts:116             |
| Rendu serveur     | server-render.ts:120       |

### Semantique a preserver

Chemins relatifs à `libs/component/src/lib`.

| Comportement                                                       | Test                             | Atteint                       |
| ------------------------------------------------------------------ | -------------------------------- | ----------------------------- |
| Montage synchrone si rien n'attend                                 | app-start-wait.spec.ts:205       | toujours                      |
| Montage retardé, jamais après `destroy`                            | app-start-wait.spec.ts:55, :156  | démarrage asynchrone          |
| Un montage qui lève nettoie l'application                          | app-start-wait.spec.ts:134       | sur erreur                    |
| L'hôte reprend ce qu'il a inséré                                   | render/terminal-host.spec.ts:604 | hôte personnalisé, sur erreur |
| Exception métier non prise : `CraftUnhandledExceptionError`        | catch-node.spec.ts:234           | sur erreur                    |
| Enfants libérés avant les injecteurs                               | light-instance.spec.ts:76        | toujours                      |
| Un ordinal par composant et par directive, dans l'ordre de montage | light-instance.spec.ts:271       | toujours                      |
| Pas de commentaire de borne pour un composant à élément unique     | render/interpreter.spec.ts:3626  | rendu client                  |
| Montage avec les outils de développement                           | bootstrap.spec.ts:37             | outils installés              |

### Coutures pour un second moteur

**1. Forme de la bascule : un module d'installation, jamais importé par `index.ts`.**

- Nouveau dossier `render/direct/`, avec `install.ts` qui exporte `installDirectEngine()`.
- La fonction importe `interpreter.ts`, dont l'évaluation installe le moteur actuel, puis appelle `installMountNode(directMountNode)`.
- `directMountNode` traite ses sortes de nœuds. Il délègue le reste à `mountNode` de `I/mount-node.ts:50`.
- Le défaut ne change pas, et le second moteur n'entre pas dans le bundle par défaut. Le précédent avait ce défaut : `mount-node.ts` importait `compiled-tag.ts` (journal perf-web-decisions.md, W3 étape 3, point 4).
- La racine reste sur le moteur actuel : une instance sur 1 735, acceptable au lot 1. Pour la remplacer, ajouter une liaison installable du même modèle aux lignes 92 et 142.
- À éviter :
  - une option de `bootstrapCraft` ou un fournisseur : `main.ts` fixe `host`, `mode` et `config` ;
  - une variable d'environnement dans la configuration existante : `CRAFT_RELEASE_SKIP_SECURITY_TESTS` est la seule déclarée dans `sharedGlobals` (nx.json), donc le cache Nx confondrait les deux moteurs.

**2. Suite complète avec le second moteur.** `libs/component/vitest.direct.config.ts` :

```ts
import component from './vitest.config.ts';
export default defineConfig({
  ...component,
  cacheDir: '../../node_modules/.vite/libs/component-direct',
  test: {
    ...component.test,
    name: 'craft-ts-component-direct',
    setupFiles: [
      ...component.test.setupFiles,
      '<absolu>/render/direct/engine.vitest-setup.ts',
    ],
  },
});
```

- Le fichier de préparation appelle `installDirectEngine()`. Vitest le charge avant chaque fichier de tests. Il devrait partager le graphe de modules du test, comme `instant-async-timings.vitest-setup.ts`, qui enregistre déjà un état de module (non exécuté ici).
- Aucun `vi.mock` ni `resetModules` dans `src` ou `security`.
- Commande : `node tools/run-lib-vitest.mjs libs/component/vitest.direct.config.ts`.

**3. Banc, sans toucher `page-lab.mjs` ni la page.** `PAGE_VARIANTS` accepte `label=entry@racine` (page-lab.mjs:10-11) et réécrit les alias vers cette racine (:79-97). Un script génère, comme `research/runtime-direct/prepare.mjs`, une racine de façade sous `tmp/` (ignoré par git) :

- `libs/core/src/{index,internal,testing,devtools}.ts` et `libs/style/src/index.ts` réexportent les vraies sources ;
- `libs/component/src/index.ts` réexporte la vraie entrée, importe `installDirectEngine` et **l'appelle**.

Puis : `NODE_ENV=production PAGE_VARIANTS="craft=craft-page,craft-aa=craft-page,direct=craft-page@tmp/perf-lab/moteur-2,solid=solid-page" node apps/framework-benchmark/page-lab.mjs`

Le compteur d'instances reste utilisable : il enveloppe `craftComponent` dans les sources de la page, pas le moteur (page-count.plugin.mjs). `lab.mjs` accepte la même forme de racine.

**4. Précédent `test-compiled`.**

- `libs/compiler/vitest.compiled.config.ts` étalait la configuration du composant, changeait `cacheDir` et `name`, et ajoutait un plugin `transform`.
- La cible Nx avait `cache: true`, des `inputs` explicites et `run-lib-vitest.mjs`.
- La CI ajoutait `test-compiled` à la ligne `nx affected` de ci.yml.
- **À reprendre** : l'étalement, le `cacheDir` et le nom distincts, la cible, la ligne de CI, et la preuve de passage. Faire lever le montage compilé donnait 580 échecs.
- **À ne pas reprendre** : le plugin de transformation, l'import depuis `mount-node.ts`, l'entrée publiée `./compiler-runtime`.

Cible proposée : `test-direct` dans `libs/component/project.json`, `inputs: ["default","^default"]`, `cache: true`. Le greffon Nx ne reconnaît que `{vite,vitest}.config.*` : pas de cible déduite en double.

**5. Garde-fous et commandes.**

| Garde-fou                   | Commande                                                                                                       | Point à respecter                                                       |
| --------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Lint                        | `npx nx lint craft-ts-component` (ou `craft-ts-core`)                                                          | sécurité, globales DOM nues (`parent`, `name`, `event`…), frontières Nx |
| Plafond d'avertissements    | `npm run lint:warnings`                                                                                        | component : 111 variables inutilisées, 11 `!`                           |
| Plafond de conversions      | `npm run unsafe-casts`                                                                                         | component : 744 `any`, 76 `as unknown as`. **Toute hausse échoue**      |
| Types publiés               | `npx nx typecheck craft-ts-component`                                                                          | `erasableSyntaxOnly` : ni enum ni propriété de paramètre                |
| Types des tests             | `npx nx typecheck-spec craft-ts-component`                                                                     | couvre `src/**` seulement                                               |
| Budget de types             | `npm run type-budget`                                                                                          | sans effet attendu si `index.ts` ne change pas                          |
| Dépendances                 | `npm run dependencies:check`                                                                                   | —                                                                       |
| Imports publiés             | `npm run release:check-imports`                                                                                | construit les paquets ; seulement dans `release:preflight`, pas en CI   |
| Format                      | `npx nx format:check --base=origin/main`                                                                       | —                                                                       |
| Frontières de `libs/core`   | `node tools/run-lib-vitest.mjs libs/core/vitest.config.ts src/lib/host src/lib/stream-kernel/layering.spec.ts` | ces tests lisent aussi `libs/component/src` : ni Angular ni rxjs        |
| Frontière de l'interpréteur | `node tools/run-lib-vitest.mjs libs/component/vitest.config.ts src/lib/render/interpreter-boundary.spec.ts`    | ne lit que `interpreter/`, **pas** `render/direct/`                     |

**Exclusion à ajouter** : `libs/component/tsconfig.lib.json:11-18` inclut `**/*.ts` et n'exclut que `vitest.config.ts`. Sans ajout, `vitest.direct.config.ts` et `*.vitest-setup.ts` entreraient dans le contrôle de types et la construction publiée. `libs/core/tsconfig.lib.json` exclut déjà `*.vitest-setup.ts`. Le précédent évitait ce point en vivant dans `libs/compiler`.

### Ce qui peut devenir paresseux ou partage

- **Partagés tels quels** : `ɵstartCraftApp`, `resolveHost`, l'injecteur racine, la reprise de l'hôte (bridge.ts:92-115), l'enveloppe `MountedCraftComponent`.
- **Un repli complet suffit au lot 1** dès que `isHydrating(context)` ou `context.emitHydrationKeys` : `mount-node.ts` teste déjà ces deux cas. Le précédent excluait aussi `context.ssr`.
- `RenderContext`, le reste de l'interpréteur : hors de mon sujet, non mesuré.

### Risques

1. **Suite verte sans second moteur.** Le repli masque une bascule non branchée. Exiger un compteur de nœuds par sorte et un essai où `directMountNode` lève. La racine passe toujours par le moteur actuel : ses tests ne prouvent rien sur le second.
2. **Installation supprimée par le bundler.** Le paquet déclare `sideEffects: false`. `import './install'` seul peut disparaître à la construction et le banc mesurerait deux fois le moteur actuel. Il faut un appel explicite, plus un marqueur vérifié dans la page.
3. **Tests qui n'exercent jamais la bascule** : `built-server.spec.ts` construit son bundle et le lance dans un autre processus ; `declaration-emit.spec.ts` lance les compilateurs. Les compter à part.
4. **Adresses de rejeu.** Un décalage d'index volontaire ne faisait échouer aucun des 1 315 tests de la suite compilée (journal, W3 étape 2, point 3). Il faut une comparaison directe des deux moteurs.
5. **Mélange de nœuds.** Un parent d'un moteur appelle `patch`, `firstNode`, `lastNode` et `destroy(detached)` sur un enfant de l'autre (rendered-children.ts:27-40). Tout nœud du second moteur doit respecter ce contrat.
6. **État global au module.** Une installation vaut pour toutes les applications de la page : deux moteurs ne peuvent pas être comparés dans le même processus.
7. **Garde-fou muet.** `no-angular-imports.spec.ts` lance `rg … || true` : sans `rg`, il passe toujours. `rg` est présent ici.

## Pistes radicales : cinq voies, classées

**Constat de départ.** Un moteur plus léger n'agit que sur le premier rendu et le poids du code. Postes du chargement avec `prebuild` (journal l. 551-637) :

| M d'instructions                  |     `/counter` |     `/herbier` |    Accueil CLI |
| --------------------------------- | -------------: | -------------: | -------------: |
| page seule (HTML, CSS, DOM final) |            324 |            621 |            135 |
| JS téléchargé et compilé          |            152 |            145 |             76 |
| évaluation des modules            |             79 |             85 |             68 |
| démarrage injection + routeur     |            110 |            109 |             91 |
| premier rendu                     |             74 |            135 |            178 |
| **tout sauf la page seule**       | **414 (56 %)** | **474 (43 %)** | **412 (75 %)** |

Solid, page équivalente au contenu figé : 351 M sur `/counter`. La page seule est donc sous Solid.

« Jamais essayé » veut dire : aucune trace dans le journal ni dans les rapports `docs/benchmarks` parcourus par recherche de mots. Aucun gain ci-dessous n'est mesuré : ce sont des bornes.

### 1. Page dormante, application réveillée par le premier geste

**Idée.** La construction rend chaque route en HTML et le navigateur ne reçoit qu'un petit écouteur. Au premier geste, il charge l'application, reprend le DOM par `hydrateCraft`, puis rejoue l'événement sur sa cible. Ce qui bascule : l'application n'est plus le préalable de l'affichage.

**Ce qui existe déjà**

- `renderCraft` rend HTML et instantané d'état (`libs/component/src/lib/server-render.ts:63`).
- Chaque élément rendu porte une clé (`render/interpreter/element-rendered-node.ts:232-249`).
- `startCraft` choisit seul entre montage et reprise (`start.ts:22-37`).
- `apps/docs-herbier` prébâtit toutes ses pages, mais les hydrate dès le chargement (`src/client.ts:31`).

**Pas essayé.** Le plan SSR range l'hydratation partielle dans une phase ultérieure, et la reprise sans réexécution et le rejeu d'événements hors périmètre (`docs/plans/2026-08-20-ssr-hydration-craft-ts.md:476-508, 550-560`). Le journal n'a mesuré la page sans JavaScript que comme témoin.

**Mesure visée.** Le chargement : jusqu'à 414, 474 et 412 M **différés, pas supprimés**. Il faut y ajouter les clés, les marqueurs, l'instantané et l'écouteur, non mesurés. Rien sur le remontage.

**Types et écriture.** Rien pour les composants. À déclarer : les routes à prébâtir. Les routes à paramètres (12 lignes avec `/:` dans `app.routes.ts`) demandent une liste de valeurs ou un serveur. Une page qui agit seule (minuterie, flux, requête) doit se réveiller sans geste.

**Expérience, une journée.** Deux routes de `apps/demo`, `/counter` et `/herbier`, rendues par `renderCraft`, plus un écouteur écrit à la main. Séries séparées : chargement dormant, puis premier clic jusqu'au DOM à jour.

**Abandon si l'un de ces cas se présente**

- moins de 35 % de gain au chargement sur l'une des deux routes, dans une passe ;
- écouteur de plus de 5 ko compressé ;
- premier clic à plus de 200 ms, fichiers déjà en cache, CPU non ralenti ;
- une divergence d'hydratation que l'écriture actuelle ne permet pas d'éviter.

**Plus gros risque.** Le coût se déplace sur le premier clic. S'ajoute `preventDefault`, qui doit être synchrone : la démo l'appelle à 9 endroits, et un formulaire ou un lien part avant le réveil. L'écouteur doit donc retenir ces événements ou laisser le lien naviguer vers la page prébâtie. Le rendu serveur d'`apps/demo` n'est pas vérifié : seuls `demo-ssr` et `docs-herbier` l'exercent.

### 2. Reprise fine : réveiller une liaison sans relancer les composants

**Idée.** La construction extrait chaque gestionnaire et chaque liaison réactive dans un module adressable. Un clic charge le gestionnaire, le service touché et les seules liaisons qui le lisent ; aucun corps de composant n'est réexécuté. Le DOM prébâti devient la source de vérité et le rendu client, une exception.

**Pourquoi CraftTS s'y prête.** Une liaison lit souvent un service par son nom de module : `yield* CounterView.count()` (`apps/demo/src/app/examples/primitives/counter/counter.ts:90`). Elle ne capture alors aucune variable de composant, ce qui la rend extractible. Le registre donne une adresse aux états (`craft-primitive-registry.ts`), et le graphe connaît les relations `reads`, `writes` et `triggers` (`libs/dev-tools/src/scripts/dependency-graph.ts:5379, 5357, 4841`).

**Pas essayé.** Citée seulement comme hors périmètre dans le plan SSR. Elle diffère de la fusion de composants : l'unité est la liaison, et un composant « sans parent » n'est pas un obstacle.

**Mesure visée.** Le coût du réveil de la piste 1 (jusqu'à 414 M) et la mémoire après chargement. Attention : retirer le JS jamais exécuté ne valait que 5,6 %. Le découpage seul ne suffit donc pas, le gain doit venir du code non exécuté.

**Types et écriture.** Les types ne changent pas. Une liaison qui capture une variable locale non sérialisable obligerait à réveiller son composant entier : un repli, pas une erreur.

**Expérience, une journée, sans moteur.** Un script AST classe les liaisons et gestionnaires d'`apps/demo` : captures de module seules, entrées du composant, variables locales. **Abandon si moins de 60 % des liaisons, ou moins de 50 % des gestionnaires, sont extractibles** (module et entrées sérialisables), ou si moins de la moitié des routes le sont entièrement.

**Plus gros risque.** Services fournis par un composant, `forNode` et injection. L'instantané ne transfère pas les états des lignes répétées (`craft-transfer-snapshot.ts:32-37, 109-113`) et retient sur le serveur les noms jugés sensibles.

### 3. Image de démarrage : exécuter l'injection et le routeur à la construction

**Idée.** La construction exécute réellement le démarrage de chaque route et enregistre les fournisseurs résolus, leur ordre et la route retenue. Elle émet ensuite une entrée par route qui construit directement ces services, sans parcourir la configuration. Ce qui bascule : le conteneur d'injection devient un outil de construction, gardé en repli à l'exécution.

**Appui.** `apps/demo/src/app/app.routes.ts` déclare toutes les routes ensemble. L'injecteur racine déroule défauts, configuration et ajouts (`libs/component/src/lib/bootstrap.ts:59-75`). `craftStyle prebuild` évalue déjà des modules dans Node et refuse ceux qu'il ne sait pas figer (`libs/style/src/plugin/prebuild.ts:1-15`).

**Pas essayé.** Les versions `2s`, `2`, `3` et `2+3` (journal l. 595-653) évitaient du travail en double repéré à la lecture : gain nul. Aucune n'a retiré le mécanisme. Le journal conclut que la lecture ne suffit pas à désigner la cause, ce qui plaide pour une trace d'exécution.

**Mesure visée.** Évaluation et démarrage réunis : 190 M sur `/counter` (25,7 %), 194 sur `/herbier` (17,7 %), 159 sur l'accueil CLI (29 %). C'est un plafond : les services utiles restent à créer. Baisse possible du JS compilé, non chiffrée.

**Types et écriture.** Rien : les preuves d'injection restent celles de TypeScript. Un fournisseur qui dépend du navigateur garde le chemin actuel.

**Expérience, une journée.** Écrire à la main l'entrée de `/counter` et de `/herbier` : services construits directement, une seule route connue, même rendu. **Abandon sous 10 % au chargement dans une seule passe, sur l'une des deux.**

**Plus gros risque.** Le coût peut être diffus : le profil ne montre aucune fonction au-dessus de 3 %. Une entrée par route pose aussi la question de la navigation suivante, qui a besoin du vrai routeur.

### 4. Mise en réserve d'instances au lieu du remontage

**Idée.** Quitter une route, un onglet ou un filtre détache la vue et gèle ses effets au lieu de la détruire. Le retour la rattache et ne rejoue que les liaisons périmées.

**Pas essayé.** Aucune mention trouvée. Aujourd'hui le routeur détruit la portée quittée (`libs/core/src/lib/craft-router-outlet.ts:1074`), et le préchargement ne prépare que l'aller (`craft-route-preload.ts`).

**Mesure visée.** Le retour de route (149 M sur `/counter`, 2,0 fois Solid), `tab` et `filter` (5,5 et 3,5 fois Solid avant W1). Rien au chargement, et plus de mémoire retenue. Environ 14 % de l'aller-retour vient des transitions de vue et resterait. **Intérêt réduit si le second moteur aboutit.**

**Types et écriture.** Aucun changement de type, mais un changement de sens : `onDestroy` retardé, état conservé là où il repart de zéro. Sans option explicite, seuls les composants sans service fourni, sans état propre et sans `onDestroy` sont éligibles. `onDestroy` n'apparaît que dans 2 fichiers de `apps/demo/src/app`, mais des primitives s'y inscrivent aussi.

**Expérience, une journée.** Sur la page de mesure, garder et rattacher la vue à la main pour `tab` et `unfilter`, puis sur `/counter`. **Abandon si `tab-back` gagne moins de 50 % ou si l'aller-retour de `/counter` gagne moins de 25 %.** Second relevé : tas après dix routes en réserve, plafond +30 %.

**Plus gros risque.** Des effets « gelés » qui continuent (minuteries, flux, requêtes), et des adresses de registre dédoublées entre vue en réserve et vue active.

### 5. Application dans un worker, DOM piloté par lots

**Idée.** Services, injection, signaux et composants tournent dans un worker ; le fil principal applique des lots d'écritures DOM et renvoie les événements.

**Appui.** Le moteur sait écrire ailleurs que dans le DOM : `CraftHost` (`libs/core/src/lib/host/craft-dom.ts:20-60`), avec des hôtes texte, terminal, test et HTML. Les lectures de structure (`parentOf`, `nextOf`) peuvent être servies par un arbre miroir comme `render/string-dom.ts`.

**Pas essayé.** Aucun rendu dans un worker trouvé. L'étude Rust/WebAssembly mentionne le regroupement d'écritures, sans prototype.

**Mesure visée.** Le temps bloquant du fil principal, dont compilation, évaluation et démarrage (341 M sur `/counter`). **Le total d'instructions ne baisse pas et peut monter.** Rien à attendre sur le poids ni sur la mémoire.

**Types et écriture.** Coût réel : les gestionnaires reçoivent l'événement natif (`element-rendered-node.ts:721`). `preventDefault`, `currentTarget` et les mesures du DOM ne franchissent pas un worker ; il faudrait des types d'événements réduits.

**Expérience, une journée.** `/counter` dans un worker, sans formulaire. **Abandon si le temps bloquant baisse de moins de 40 %, ou si clic jusqu'au DOM dépasse la référence de plus de 8 ms.**

**Plus gros risque.** La synchronisation des champs contrôlés et du focus.

### À essayer en premier : la piste 1

- C'est la seule dont la borne, déjà mesurée, atteint 43 à 75 % du chargement et passe sous Solid.
- Les pièces difficiles existent ; il manque l'écouteur, la reprise d'événement et le choix des routes.
- Elle ne dépend pas du second moteur : elle vaut avec l'actuel, et un moteur plus léger réduirait la part rendu du réveil.
- Son défaut est mesurable dès le premier jour : le coût du premier clic.

**Enchaînement.** Lancer en parallèle le comptage de la piste 2 (lecture seule). Si la piste 1 passe au chargement mais échoue au premier clic, la piste 2 est la suite si son comptage passe ; sinon la piste 3, qui réduit aussi le réveil. Si l'objectif de Romain est surtout le remontage, la piste 1 n'y répond pas : prendre la piste 4, uniquement si le second moteur s'arrête.

**À trancher par Romain** : accepte-t-il qu'une page affichée ne soit pas encore démarrée, donc un premier geste plus lent ? Sans cet accord, commencer par la piste 3.
