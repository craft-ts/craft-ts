# Démo e-commerce CraftTS

Application Nx de démonstration : vitrine CraftTS, routes HTTP par ressource (`createHttpServer`, `src/server/routes.ts`) et opérations métier en Promise. Le paiement est fictif et ne demande aucune donnée bancaire.

## Lancer

Pour enregistrer une session et la rejouer, lance les trois processus depuis la racine du dépôt, chacun dans son terminal :

```bash
npm run logs:server
npx nx serve demo-ecommerce --skipSync
npx vite --config apps/debug-session-dashboard/vite.config.ts
```

Ouvrir le dashboard de replay sur [http://localhost:4210](http://localhost:4210), puis connecter la boutique sur [http://localhost:4204](http://localhost:4204) dans son iframe pour enregistrer les parcours. La boutique, le panier, la composition des formules et l’administration sont accessibles depuis sa navigation.

La capture et le pont de replay sont actifs en développement. La capture d’entrées, du stockage navigateur et des arguments de replay est activée uniquement quand le serveur de capture est configuré sur une adresse loopback. Les sessions sont archivées localement par le serveur de logs.

## Routes HTTP

Le client appelle ces routes avec `CraftHttpClient` (`src/client/api.ts`) ; le jeton de session voyage dans `Authorization: Bearer <jeton>`, jamais dans un corps. Une erreur métier répond `{ code, message }` : `STORE_ERROR` (400), `AUTH_REQUIRED` (401) ou `FORBIDDEN` (403), que le client rend en exception typée (`StoreError`, `AuthError`).

| Route                                                                | Rôle                                 |
| -------------------------------------------------------------------- | ------------------------------------ |
| `GET /api/catalog`, `GET /api/catalog/search`                        | Catalogue public ; recherche paginée |
| `POST /api/carts`, `POST /api/carts/:id/lines`, `GET /api/carts/:id` | Panier serveur                       |
| `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`  | Session                              |
| `GET /api/admin/overview`, `POST /api/admin/reset`                   | Administration et réinitialisation   |
| `PUT /api/products/:id`, `DELETE /api/products/:id`                  | Produits (admins)                    |
| `PUT /api/categories/:id`, `DELETE /api/categories/:id`              | Catégories (admins)                  |
| `POST /api/orders`                                                   | Commande fictive                     |

## Contrats codec et scénarios

Les réponses des routes e-commerce sont du texte JSON. `src/shared/scenario-catalog.ts` définit leur codec aller-retour : il valide et décode la valeur métier côté client, puis encode la même valeur au format texte que renvoie la route (et que fournit un mock, qui remplace la réponse sans passer par le décodeur de la requête). Chaque opération du catalogue porte l'`endpoint` (`METHOD /chemin`) de la route qui la sert. Les cas de recette construisent des données métier synthétiques avant cet encodage ; les erreurs Craft et les pannes transport sont décrites séparément d'une réponse de succès.

En développement, le catalogue ciblé est publié sur `GET /__craft/scenarios`. Utilise `?route=/paiement`, `?operationId=ecommerce.catalog.search` ou `?q=product manager` pour une recherche compacte, puis `?operationId=…&scenarioId=…` pour obtenir un scénario et sa réponse au format transport. Le MCP du registre expose les mêmes opérations avec `scenario.search` et `scenario.get` quand l'onglet de la démo est connecté. Les valeurs d'identité du catalogue sont synthétiques et ne permettent pas de se connecter au serveur.

Les routes sont celles de `src/client/app.routes.ts` : `/`, `/catalogue`, `/produit/:productId`, `/formule/:productId`, `/panier`, `/panier-logs`, `/paiement`, `/merci/:orderId`, `/connexion` et `/admin`. Chaque opération garde sa page principale dans `route` et liste dans `routes` toutes les pages qui peuvent l'appeler : le catalogue et la synchronisation du panier servent toute la boutique, la session courante est lue sur chaque page. `?route=` accepte un chemin concret (`/produit/croissant`) et ignore la query string ; il renvoie toutes les opérations qu'une recette simulée doit couvrir sur cette page.

L'histoire du paiement se compose de trois scénarios cohérents :

| Opération                                      | Scénario                                | Ce qu'il simule                                                                                                                                   |
| ---------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ecommerce.catalog`                            | `catalog-with-pastries-promotion`       | La semaine des pâtisseries (−20 %) : le croissant à 2,40 € au lieu de 3,00 €, comme dans l'application réelle, avec la chocolatine de la boutique |
| `ecommerce.cart.get`, `ecommerce.cart.addLine` | `cart-with-croissants-and-coffee-break` | Deux croissants et « La pause café » composée d'un cookie, d'une chocolatine et d'un thé glacé                                                    |
| `ecommerce.checkout`                           | `checkout-out-of-stock`                 | Refus métier `StoreError` : « Stock insuffisant : Croissant pur beurre. »                                                                         |

La promotion simulée se termine le 31 décembre 2099 : la vitrine calcule les prix remisés avec sa propre horloge (`promoNow`), donc la remise reste active quelle que soit la date de la recette. Cette date est fixe, et non relative à maintenant, parce que `catalogVersion` est une empreinte du contenu du catalogue : une date mobile changerait la version à chaque chargement et périmerait les références enregistrées dans les recettes. Le compte à rebours de la bannière affiche donc un très grand nombre de jours.

## Tests E2E avec historique de session

Les tests de `e2e/` importent `test` et `craftSession` depuis `./fixtures`, puis déclarent un identifiant stable avec `annotation: craftSession({ id: '...' })`. Encadre les actions importantes avec `craftSessions.step(...)` ; crée les contextes supplémentaires avec `craftSessions.newContext()` pour qu’ils rejoignent la même session.

Lance la suite avec `npm run e2e:demo-ecommerce`. Avant Playwright, cette commande exécute Oxlint — qui interdit de contourner la fixture — puis le contrôle d’architecture — qui vérifie les annotations, l’unicité des IDs et la cohérence des historiques versionnés. Pour enregistrer volontairement de nouvelles références vertes, utilise `npm run e2e:demo-ecommerce:update`, vérifie le diff de `e2e/__sessions__/`, puis commit les références souhaitées.

## Comptes de démonstration

L’administration demande une session. Les comptes sont affichés sur les pages **Administration** et **Connexion**, avec un bouton de connexion en un clic :

| Compte                | E-mail                 | Mot de passe      | Accès                                |
| --------------------- | ---------------------- | ----------------- | ------------------------------------ |
| Camille, gérante      | `camille@atelier.demo` | `atelier-admin`   | boutique + administration            |
| Inès, product manager | `ines@atelier.demo`    | `atelier-produit` | boutique + administration en lecture |
| Léo, client           | `leo@atelier.demo`     | `atelier-client`  | boutique seule                       |

Le serveur délivre un jeton de session à la connexion et le vérifie dans chaque route d’administration : un compte client ou un jeton inventé reçoit un refus, quoi que dise le navigateur. Seuls les admins ont le droit de modifier un produit : un product manager ouvre l’administration et l’éditeur, mais l’enregistrement lui est refusé. Les sessions vivent en mémoire ; après un redémarrage du serveur, la page d’administration revient à l’écran de connexion avec le message « Session expirée ». Les comptes sont définis dans `src/shared/accounts.ts`.

## Parcours

- **Boutique** : filtres par catégorie ; le bouton « Ajouter » devient un sélecteur de quantité dès que le produit est dans le panier, et le compteur du panier, dans l’en-tête, suit.
- **Fiche produit** (`/produit/:productId`) et **composition de formule** (`/formule/:productId`) : choix par étapes, récapitulatif à jour et bouton actif seulement quand chaque groupe est complet.
- **Panier et paiement** : quantités modifiables sur place ; une fois la commande passée, la route `paiement` mène d’elle-même à `/merci/:orderId` (`navigateWhen`).
- **Administration** : produits (création, modification, suppression, stock ±1 sur la ligne), catégories et commandes. Les groupes d’une formule se règlent par ligne (catégorie, minimum, maximum).

## Données et règles

Le magasin sauvegarde les catégories, les produits et les commandes dans `apps/demo-ecommerce/data/store.json`, créé depuis le catalogue initial au premier démarrage et hors du suivi git ; `CRAFT_DEMO_ECOMMERCE_STORE` le remplace par un autre fichier (les e2e en utilisent un jetable). Le bouton **Réinitialiser la démo** de l’administration réinstalle le catalogue initial défini dans le code et efface les commandes de démonstration. Les produits simples portent le stock; les formules ont un prix propre et consomment les composants choisis à la validation. Le serveur contrôle les groupes, catégories, bornes, choix distincts et quantités disponibles avant d’enregistrer une commande.

La vitrine ne lit que les catégories et les produits ; les commandes ne sont servies qu’à l’administration.

## Vérifications

```bash
npx nx typecheck demo-ecommerce --skipSync
npx nx lint demo-ecommerce --skipSync
npx nx test demo-ecommerce --skipSync
npx nx build demo-ecommerce --skipSync
```

## Session et panier

La session et le panier sont persistés par les insertions Craft. Au démarrage,
`GET /api/auth/me` revalide le jeton restauré : une session expirée ne garde
pas des droits affichés par le navigateur. Le panier serveur est synchronisé
par la mutation `syncServerCart` : les méthodes d’un `state` tournent avec le
pilote synchrone et ne peuvent pas attendre le réseau.
