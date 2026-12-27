# CraftTS security runtime

Les libs fournissent des garde-fous techniques ; l'application reste
responsable de l'identité, des permissions, des cookies, des origines CORS,
des domaines sortants, du reverse proxy et des secrets.

Trois principes guident ce qui suit :

1. **Le défaut est fermé.** Rien ne se transfère, aucune origine étrangère
   n'écrit, aucune URL de ressource externe ne se charge tant que
   l'application ne l'a pas déclaré.
2. **La frontière de sortie décide.** Les noms de balises et d'attributs sont
   validés au moment de la sérialisation, pas seulement à l'entrée.
3. **Une exception se déclare.** Toute désactivation porte un propriétaire,
   une raison, un risque et une date d'expiration.

## Politique

Une politique est immuable et fournie par requête :

```ts
import {
  provideCraftSecurityPolicy,
  provideCraftCspNonce,
} from '@craft-ts/core';

const providers = [
  provideCraftSecurityPolicy({
    transfer: {
      mode: 'allowlist',
      allow: ['component:App#1 / state:publicMessage#1'],
    },
    dom: {
      allowedResourceOrigins: ['https://cdn.example.com'],
    },
  }),
  provideCraftCspNonce(nonce),
];
```

## Transfert SSR

`transfer.mode` vaut :

| mode            | effet                                                      |
| --------------- | ---------------------------------------------------------- |
| `deny` (défaut) | aucune primitive ne voyage                                 |
| `allowlist`     | seules les adresses listées voyagent                       |
| `legacy`        | tout ce qui est sérialisable voyage — migration uniquement |

Pour connaître les adresses à autoriser, rendre une fois en `legacy` et lire
`snapshot.values` / `snapshot.queries` ; `apps/demo-ssr/src/app/security-policy.ts`
montre le résultat. Une primitive peut aussi refuser le transfert à la source
avec `transfer: false`.

Les numéros `#n` d'une adresse ne comptent pas : ils dépendent de tout ce qui a
été créé avant la primitive, donc de l'environnement d'exécution et de la version
du framework. Une entrée désigne la primitive qui porte cette chaîne d'hôtes et
ce nom. Quand plusieurs instances la partagent, aucune n'est devinée : seule une
adresse exacte la désigne.

Les numéros ne disent pas non plus **quelle** instance est laquelle : un
navigateur qui rend `['x', 'y']` là où le serveur rendait `['b', 'c']` crée les
mêmes adresses. Le navigateur n'amorce donc que ce dont l'identité est certaine,
c'est-à-dire quand les trois conditions sont réunies :

- une seule instance de la déclaration côté serveur (les numéros peuvent
  différer) ;
- une seule côté navigateur ;
- ni l'une ni l'autre dans une ligne de `forNode`, même unique, contenu projeté
  dans une ligne compris.

Le reste n'est **pas amorcé** : un `state` part de son initialiseur, une query ou
une autre ressource recharge, et `CRAFT_TRANSFER_PRIMING_UNMATCHED` le signale,
même quand les deux listes sont identiques. Pour garder le transfert, porter la
donnée dans une seule primitive au-dessus de la partie répétée.

Le serveur n'envoie pas la valeur d'une instance située dans une ligne, même
désignée par son adresse exacte : il la liste dans `untransferred`, avec les
autres instances non envoyées d'une déclaration transférée. Le navigateur s'en
sert pour compter les instances du serveur.

Limite : la règle compte des instances, elle ne compare pas leurs entrées. Hors
`forNode`, deux branches d'un `ifNode` qui rendent le même composant avec des
entrées différentes donnent une instance de chaque côté : si serveur et
navigateur ne prennent pas la même branche, le navigateur reçoit la valeur de
l'autre. Ne pas transférer une telle primitive.

Une entrée qui ne désigne rien alors qu'une primitive de même nom reste sur le
serveur est signalée une fois par `CRAFT_TRANSFER_ALLOWLIST_UNMATCHED`, aussi en
production : la page s'affiche, mais le navigateur recharge la donnée.

### Caviardage

`transfer.redact` associe une adresse à une fonction qui réécrit la valeur avant
sa sérialisation ; retourner `undefined` garde la primitive sur le serveur.

```ts
transfer: {
  mode: 'allowlist',
  allow: ['component:App / state:user'],
  redact: {
    'component:App / state:user': (value, instanceAddress) => ({
      ...(value as User),
      email: undefined,
    }),
  },
},
```

Comme pour `allow`, les numéros `#n` d'une clé ne comptent pas. Une clé
s'applique à **toutes** les instances qui partagent la chaîne d'hôtes et le nom ;
`instanceAddress`, numéros compris, permet de les distinguer pendant ce rendu.

Une clé qui ne désigne aucune primitive alors qu'une primitive de même nom part
sans caviardage est signalée une fois par `CRAFT_TRANSFER_REDACT_UNMATCHED`. Une
primitive renommée n'est pas détectée.

L'ancienne forme `redact: (address, value) => …` comparait des adresses à
numéros et cessait de caviarder sans le dire. Elle est refusée par
`CRAFT_SECURITY_POLICY_INVALID` : remplacer chaque adresse comparée par une clé.

### Filet sur les noms : ce n'est pas une protection

Ce qui protège un secret, dans l'ordre : `mode: 'deny'` (le défaut, rien ne
part), une allowlist qui ne liste que ce qui peut être public, puis
`transfer.redact` pour ce qu'une primitive listée ne doit pas envoyer.

En dernier recours seulement, un filtre intégré retient certaines primitives
**d'après leur nom ou celui d'une clé** de leur valeur. Il ne cherche pas de
secret dans les valeurs : un secret rangé sous `value`, `data`, `userPass`,
`accesstoken`, `otp` ou dans une chaîne de texte part dans le HTML.

| Retenu                                                                                                                                                           | Transmis                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| noms finissant par `password(s)`, `passwd`, `passcode`, `pwd`, `secret(s)`, `jwt`, `credential(s)`, `cookie`, `token` (`accessToken`, `clientSecret`, `userJWT`) | un mot _sur_ un secret (`tokenExpiresAt`, `tokenId`, `passwordPolicy`, `secretQuestion`, `cookieConsent`) |
| les mêmes suivis de `answer`, `confirm(ation)`, `digest`, `hash`, `header`, `string`, `value` (`passwordHash`)                                                   | curseurs, annulation, design (`nextPageToken`, `cancellationToken`, `colorToken`)                         |
| `authTokens`, `accessTokens`, `refreshTokens`, `apiTokens`, `bearerTokens`, `idTokens`, `sessionTokens`                                                          | `tokens` seul, `designTokens`, `maxTokens`                                                                |
| `apiKey(s)`, `privateKey`, `secretKey`, `secretAccessKey`, `signingKey`, `encryptionKey`                                                                         | `publicKey`, `accessKey`, `sessionKey`, `passKey`                                                         |
| `authorization`, `proxyAuthorization`                                                                                                                            | `paymentAuthorization`                                                                                    |
| `pass`, `secret`, `token`, `session`, `cookie`… seuls ou délimités par `_`, `-`, `:` (`session_id`)                                                              | `sessionId`, `userSession`, `currentSession`, `boardingPass`, `cookies`                                   |

Le verdict nom par nom est figé dans
`libs/core/src/lib/craft-transfer-snapshot.spec.ts`. Pour un nom reconnu par ses
seuls mots (et non par la dernière ligne du tableau), un booléen ou `null` part
quand même (`showPassword: true`).

**Le même concept reçoit deux verdicts selon son écriture** : `session_id` est
retenu, `sessionId` est transmis. Dans une application à session par cookie,
`sessionId` **est** le secret : ne pas lister la primitive qui le porte, ou le
retirer avec `transfer.redact`.

Une clé retenue, à n'importe quelle profondeur, garde **toute la primitive** sur
le serveur : un objet envoyé sans l'un de ses champs paraîtrait complet, et le
navigateur ne le rechargerait pas. La primitive n'est pas amorcée : un `state`
part de son initialiseur, une ressource recharge.

Chaque retenue est signalée par `CRAFT_TRANSFER_SENSITIVE_WITHHELD`, qui nomme
la primitive et, le cas échéant, la clé, sans la valeur ; une fois et non à
chaque rendu, en `allowlist` comme en `legacy`.

**Si le filtre retient un champ qui n'est pas secret, le renommer : il n'y a pas
d'exception par nom.** `transfer.redact` s'applique après le filtre et ne peut
pas faire partir une primitive retenue. Les noms d'hôtes d'une adresse
(`component:password-reset`) ne sont examinés que sur la forme délimitée, et
retiennent alors tout ce qu'ils contiennent.

Le snapshot est validé strictement côté client : version, champs de tête,
forme des entrées, statuts, adresses, profondeur et taille. Avec une politique,
les erreurs de query ne sont jamais transférées, et l'échappement
anti-`</script>` est conservé.

## Enregistrements de session et agents

`@craft-ts/ai` retient, d'après leur nom, les mêmes valeurs que le transfert SSR
dans les enregistrements et dans `app.state` / `app.diff`, masque les JSON Web
Tokens, et le signale par `CRAFT_RECORDING_SENSITIVE_WITHHELD`. C'est le même
filet : un secret sous un autre nom, dans un texte libre ou en argument
positionnel est enregistré et lu par l'agent.

**Les points de reprise de la reprise guidée gardent l'état et le stockage en
clair**, sur le disque, pour pouvoir les restaurer.

**Les outils `registry.*` montrent l'état en clair, par conception.** Ils
n'atteignent une application que si elle importe `@craft-ts/core/devtools`
(l'entrée principale ne le charge pas, un test l'atteste) : ne pas les brancher
sur un build de production qui porte de vrais secrets.

**Si une session a été enregistrée avec la 0.13 ou avant**, elle garde ses
secrets : la mise à jour ne réécrit rien.

- Supprimer `<DEBUG_SESSION_DIR>` (`.debug-sessions` par défaut), les sessions
  exportées et les enregistrements `__sessions__`.
- Renouveler tout secret parti chez un agent ou dans un dépôt : un fichier commité
  reste dans son historique.

## DOM et HTML

- `safeUrl(value, options?)` — relatif, `http(s)`, `mailto:`, `tel:`.
  Refuse `javascript:`, `data:`, `vbscript:`, `file:`, `blob:` et les URLs
  protocol-relative (`//host`).
- `safeResourceUrl(value)` — pour `src`, `poster`, `data`, `manifest` :
  relatif ou `http(s)`, jamais un autre schéma. Il ne déclare **aucune
  origine** : la politique injectée est la seule source de vérité, et le
  renderer y confronte chaque attribut de ressource (`src`, `srcset`,
  `poster`, `url()` d'un style…). Une origine absente de
  `dom.allowedResourceOrigins` n'est jamais écrite dans le DOM ni dans le HTML
  serveur. La suite dépend de l'élément :

  | Élément                                                         | Attributs                  | Origine refusée                                      |
  | --------------------------------------------------------------- | -------------------------- | ---------------------------------------------------- |
  | `img`, `source`                                                 | `src`, `srcset`            | attribut retiré, `console.warn`                      |
  | `video`                                                         | `src`, `poster`            | attribut retiré, `console.warn`                      |
  | `audio`, `track`, `input`                                       | `src`                      | attribut retiré, `console.warn`                      |
  | tout élément                                                    | `background`               | attribut retiré, `console.warn`                      |
  | tout élément                                                    | `url()` d'un style         | propriété ou attribut `style` retiré, `console.warn` |
  | `script`, `iframe`, `frame`, `embed`, `object`, balise inconnue | `src`, `data`, `manifest`… | erreur `CRAFT_DOM_RESOURCE_ORIGIN_BLOCKED`           |

  Une seule origine refusée retire toute la liste d'un `srcset`. Les schémas
  interdits et les URLs `//host` lèvent une erreur partout.
  L'avertissement ne cite que l'origine.

  Une entrée de `allowedResourceOrigins` est une origine exacte, ou un motif de
  sous-domaines `https://*.domaine[:port]` :

  | Règle         | Définition                                                                                                                                    |
  | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
  | Schéma        | `https` seulement, dans le motif comme dans l'URL                                                                                             |
  | Sous-domaines | un ou plusieurs niveaux : `cdn.example.com`, `a.b.example.com`                                                                                |
  | Domaine nu    | `example.com` n'est pas couvert : l'ajouter à part                                                                                            |
  | Port          | absent : 443 seulement ; présent : ce port exact                                                                                              |
  | Écriture      | minuscules ASCII, au moins deux parties ; punycode (`xn--…`) pour un domaine accentué                                                         |
  | Portée        | ressources passives du tableau ci-dessus ; `script`, `iframe` et les autres éléments actifs exigent une origine exacte, comme `sanitizedHtml` |

  Toute autre entrée contenant `*` est refusée à la création de la politique
  (`CRAFT_SECURITY_POLICY_INVALID`).

  **Un motif fait confiance à tous les sous-domaines, y compris ceux loués à
  des tiers.** Craft ne connaît pas la liste des suffixes publics : il accepte
  donc `https://*.co.uk` ou `https://*.github.io`, à ne pas utiliser.

- **Images locales** (aperçu d'un fichier choisi, image déjà en base64) :
  fermé par défaut, ouvert par la politique.

  ```ts
  provideCraftSecurityPolicy({ dom: { allowLocalImages: true } });
  // côté serveur, pour que la CSP laisse charger `blob:`
  createSecurityMiddleware({ allowLocalImages: true });
  ```

  Seul `<img src>` change : il accepte une URL `blob:` et une URL
  `data:image/(png|jpeg|gif|webp|avif);base64,…`. SVG, autre type `data:`,
  `data:` sans base64 ou avec des paramètres : toujours refusés. `srcset`,
  `source`, `video`, `input`, `iframe`, `object`, `embed`, `a[href]`,
  `use[href]`, `url()` d'un style, `safeResourceUrl` et `sanitizedHtml` ne
  changent pas.

  **Le contenu d'une URL `blob:` ne peut pas être vérifié.** Il peut s'agir
  d'un SVG : dans `<img>` il n'exécute rien, mais ouvert seul dans un onglet il
  exécute ses scripts avec l'origine de l'application. Ne créer une URL que pour
  un fichier dont le type a été accepté (`file.type` dans la liste ci-dessus),
  et la libérer avec `URL.revokeObjectURL`.

- `safeUrlList(value, resource, options?)` — `srcset`, `ping`. Comme
  `safeResourceUrl`, une liste de ressources laisse la politique juger l'origine.
- `sanitizedHtml(value, options?)` — fragment de présentation, allowlist fixe
  de balises et d'attributs. Le HTML est **tokenisé puis reconstruit** : rien
  n'est retiré d'une chaîne existante, parce que supprimer un motif peut
  assembler une balise à partir de ses voisins. `id` et `name` sont refusés
  (DOM clobbering), un `target="_blank"` reçoit `rel="noopener noreferrer"`.
  Pour du contenu riche, préférer un sanitizer approuvé par le projet
  (DOMPurify au navigateur, pipeline à parseur au serveur) derrière une
  exception `unsafeHtml` auditée.

### Ce qu'un template ne peut pas écrire

- **Un nœud vient toujours d'une fabrique** (`div`, `h`, `ifNode`…). Un objet
  écrit à la main, `{ kind: 'element', tag: 'script' }`, est refusé à la
  compilation et affiché comme du texte à l'exécution : la même forme peut
  arriver dans une réponse JSON, alors que la marque posée par les fabriques
  est un symbole, que JSON ne transporte pas.
- `<base>` : erreur `CRAFT_DOM_BASE_BLOCKED`. Il redirigerait toutes les URLs
  relatives de la page.
- `http-equiv` : erreur `CRAFT_DOM_HTTP_EQUIV_BLOCKED`. Ces réglages passent par
  les en-têtes de la réponse.
- `animate` et `set` SVG dont `attributeName` vise une URL ou un attribut `on*` :
  erreur `CRAFT_DOM_ANIMATED_URL_BLOCKED`. L'animation écrirait la valeur après
  le contrôle des URLs.

### Origines des ressources : une seule déclaration

L'origine d'une ressource distante se déclare **une fois**, là où l'application
se configure, jamais dans un template.

Avant — la même liste, deux fois, et l'oubli de la seconde bloquait au rendu :

```ts
img({
  src: safeResourceUrl(user.avatar, {
    allowedOrigins: ['https://avatars.githubusercontent.com'],
  }),
});
provideCraftSecurityPolicy({
  dom: { allowedResourceOrigins: ['https://avatars.githubusercontent.com'] },
});
```

Après — le helper valide la forme, la politique juge l'origine :

```ts
img({ src: safeResourceUrl(user.avatar) });
provideCraftSecurityPolicy({
  dom: { allowedResourceOrigins: ['https://avatars.githubusercontent.com'] },
});
```

`allowedSchemes` de `safeUrl` (navigation) n'est pas concerné. `sanitizedHtml`
garde `allowedOrigins` : son résultat est posé comme balisage et le renderer ne
le relit pas, la liste ne peut donc pas vivre ailleurs.

Le renderer refuse les attributs `on*`, `srcdoc`, les CSS exécutables, et les
noms de balises ou d'attributs invalides — côté navigateur comme dans le HTML
sérialisé par le SSR.

## SSR et server functions

Chaque appel à `renderCraft` crée son injecteur, son registre de primitives et
son signal d'annulation, propagé aux ressources ; l'annulation nettoie les
timers du coordinateur. Le HTML, le body, l'output et la durée sont bornés par
la politique effective.

Le protocole HTTP des server functions refuse par défaut :

- un corps qui n'est pas `application/json` (415) — ce qui écarte les
  « simple requests » d'un formulaire tiers ;
- une origine étrangère ou un `Sec-Fetch-Site` cross-site (403) ;
- un corps plus grand que la limite, mesuré **au fil du flux** (413).

Seules les fonctions déclarées `exposure: 'client'` sont servies en HTTP :
`createServer` refuse au démarrage toute autre entrée de `functions`. Celles
que seul le processus serveur appelle vont dans `internalFunctions`, que seul
`invoke` exécute.

Une fonction inconnue (ou interne) répond comme une requête invalide, pour que
le catalogue ne s'énumère pas. Les erreurs ordinaires renvoient un 500 générique. Le
`multipart/form-data` n'est accepté que par une fonction qui déclare des
`files` ; les autres le refusent même avec `mode: 'off'`.

Un envoi de fichier exige une origine : sans `Origin` ni `Sec-Fetch-Site`, il
est refusé. Origine, permissions et place libre sont vérifiées avant le premier
octet, puis les octets sont comptés au fil du flux. `mode: 'off'` retire le
contrôle d'origine, pas les limites. `declaredName` et `declaredType` viennent de
l'expéditeur : Craft n'en tire ni chemin, ni en-tête, ni décision, et `accept`
n'est qu'un premier filtre. Le fichier est gardé en mémoire pendant l'appel (de
l'ordre de trois à quatre fois sa taille au pic). Détails dans
`apps/docs/guide/app/file-uploads.md`.

Une limite plus grande se donne fonction par fonction (`bodyLimits`), jamais à
tout le registre. Elle ne vaut que pour un appel qui désigne sa fonction avant
la lecture (en-tête `x-craft-function-id` ou `?craft-function=`) : origine puis
permissions sont vérifiées avant le premier octet, le corps doit désigner la
même fonction, et ces appels sont bornés en nombre et en durée (`uploads`).
Sur `createHttpServer`, une route dont `maxBodyBytes` dépasse la limite du
serveur ne donne que les en-têtes à la résolution d'identité, exige `auth` et
`csrf` avant la lecture, et refuse un corps non JSON sans `Origin` ni
`Sec-Fetch-Site`. Le mode d'emploi est dans
`apps/docs/guide/app/server-functions.md`.

Les traces HTTP ne gardent d'un fichier ou d'un binaire que la taille et le
type déclaré ; son nom est masqué. Les réponses binaires ne le sont pas.

```ts
createServer({
  functions,
  runtimeOptions: { timeoutMs: 15_000, maxBodyBytes: 1_048_576 },
  security: { allowedOrigins: ['https://app.example.com'] },
});
```

Chaque server function doit déclarer explicitement sa politique d’erreurs HTTP
après son handler. Même une fonction qui ne publie aucune erreur doit appeler
`.exposeErrors({})` :

```ts
const listUsers = serverFunction(/* ... */)
  .handler(/* ... */)
  .exposeErrors({
    UsersNotFound: (errorPayload) => ({
      code: 'USERS_NOT_FOUND',
      status: 404,
      payload: { filter: errorPayload.filter },
    }),
  });
```

Le callback contrôle explicitement les propriétés qui franchissent la frontière
HTTP ; une erreur taguée absente de cette projection reste interne. La
résolution directe et le SSR conservent l'erreur métier originale.

## Formulaires sans JavaScript

`createServerForms` n'expose que les fonctions déclarées par `serverForm`. Un
post traverse, dans l'ordre : méthode, fonction connue, type de contenu, origine
(`Origin` ou `Sec-Fetch-Site: same-origin` obligatoire), présence du cookie,
taille annoncée, permissions et place libre, lecture bornée, jeton, champs
déclarés.

Avec `createHttpServer`, la route donne `refuseBeforeBody:
forms.refuseBeforeBody`. L'ordre réel est alors : contrôles jusqu'à la taille
annoncée (rien n'est lu, aucune place d'envoi prise), gardes du serveur (hôte,
taille, origine, CSRF), identité pour un envoi, middlewares de l'application,
puis `forms.handle`, qui refait les premiers contrôles. Sans
`refuseBeforeBody`, le serveur lit le corps d'un formulaire ordinaire, ou prend
une place d'envoi, avant que `handle` ne le refuse. Ces contrôles n'arrêtent
pas un client qui forge un cookie et envoie lentement : limiter la durée et le
nombre de requêtes par client au proxy.

Le jeton est un HMAC-SHA-256 sur `JSON.stringify(['craft-form', 'v2', cookie,
session ou null, fonction, chemin de retour, chemin de la page, expiration])`,
vérifié en temps
constant par Web Crypto avant toute exécution. Le cookie est
`__Host-craft-form`, `HttpOnly; Secure; SameSite=Lax`. Le secret vient de
l'application (32 octets au moins, sinon échec au démarrage) ;
`previousSecrets` ne sert qu'à vérifier. `rotate()` change le cookie à la
connexion. `sessionId` est obligatoire : une fonction, ou `'none'`, et dans ce
cas un jeton pris avant la connexion reste valable après tant que le cookie n'a
pas changé. Le jeton n'est pas à usage unique. Le jeton s'ajoute au contrôle d'origine ; `mode: 'off'` retire ce
dernier, ni le jeton, ni les types de contenu, ni le chemin de retour.

Le retour est un `303` vers le chemin de retour signé, et un refus rend la page
signée. Les deux chemins suivent la même règle : un seul `/` initial, sans
`\` ni caractère de contrôle, vérifié avant et après résolution. Une page qui
porte un jeton sort en `private, no-store`. Le dépôt n'a ni cache SSR ni moteur
de prérendu ; un rendu sans contexte de requête d'une telle page échoue avec
`CRAFT_FORM_CONTEXT_MISSING`, et signer après `page.headers()` échoue avec
`CRAFT_FORM_HEADERS_READ`. Fichiers et valeurs des champs `'password'` ne sont
pas réaffichés ; un message qui cite un mot de passe, sans égard à la casse ni
aux espaces, est remplacé, ce qui ne couvre pas toute transformation. Le jeton n'entre ni dans le snapshot de transfert ni dans les
journaux. Un échec inattendu est journalisé (`craft.form.failed` : fonction et
nom de l'erreur, jamais son message). Les textes refusés voyagent dans la page (`__CRAFT_FORM__`).

Détails dans `apps/docs/guide/app/forms-without-javascript.md`.

## Serveur HTTP et adapters

```ts
createHttpServer({
  trustedHosts: ['app.example.com'],
  allowedOrigins: ['https://app.example.com'],
  maxConcurrentRequests: 64,
  middleware: [
    createRateLimitMiddleware({ limit: 60, windowMs: 60_000, key: ipOf }),
    createCsrfMiddleware(),
    createSecurityMiddleware({ forceHttps: true }),
  ],
});
```

- `trustedHosts` est le réglage qui rend les contrôles CSRF fiables :
  l'origine d'une requête est déduite de son en-tête `Host`, que le client
  écrit. Même exigence sur `createCraftLambdaFetch(app, { trustedHosts })`.
- Les gardes d'entrée passent **avant** la résolution de session, et une
  session illisible produit une réponse d'erreur propre.
- `createRateLimitMiddleware` exige une `key` explicite.
- `createSecurityMiddleware` émet une CSP avec le nonce de la requête
  (`context.cspNonce`), `form-action`, COOP/CORP, et redirige le trafic clair
  quand `forceHttps` est actif.

## CSP et Trusted Types

Le nonce circule de bout en bout :

```ts
const nonce = createCspNonce();            // ou context.cspNonce
renderCraft({ config, url, cspNonce: nonce });
response.setHeader('content-security-policy', contentSecurityPolicy(nonce));
```

Les styles SSR et les feuilles injectées par le renderer le portent, la CSP
n'a donc pas besoin de `'unsafe-inline'`. `apps/demo-ssr/src/production-server.ts`
montre le câblage complet.

La politique de base exige Trusted Types : le navigateur refuse toute simple
chaîne écrite comme HTML, ou comme texte ou adresse d'un script, d'où qu'elle
vienne. La lib écrit par trois politiques, jamais exportées :

| Politique          | Ce qu'elle écrit                                                  | Admise d'office |
| ------------------ | ----------------------------------------------------------------- | --------------- |
| `craft-ts`         | HTML de `sanitizedHtml`, adresse d'un `<script>` d'origine admise | oui             |
| `craft-ts#json-ld` | JSON-LD de la page ; n'accepte que du JSON                        | oui             |
| `craft-ts#unsafe`  | HTML de `unsafeHtml`                                              | non             |

`directives` ajoute des sources, et `false` retire une directive :

```ts
contentSecurityPolicy(nonce, { 'trusted-types': ['craft-ts#unsafe'] });
contentSecurityPolicy(nonce, {
  'require-trusted-types-for': false,
  'trusted-types': false,
});
```

jsdom ignore Trusted Types : `apps/demo-ssr/e2e/trusted-types.spec.ts` vérifie
dans Chromium que rien de ce que la lib écrit n'est refusé. Toute nouvelle
écriture de HTML ou de texte de script doit passer par une de ces politiques.

Détails dans `apps/docs/guide/app/content-security-policy.md`.

## Vérification

```bash
npm run security:check
npm run security:test
```

`craft security check --strict` signale l'absence de politique, les limites
manquantes, les catalogues d'erreurs vides ou absents, le stockage de tokens,
le HTML brut, l'évaluation dynamique, les forwarded headers, `unsafe-inline`,
le mode de transfert `legacy` et les exceptions expirées. Un `craft-security.json`
à la racine permet d'exclure des chemins et de rétrograder un code en
avertissement ; une occurrence isolée s'exempte avec
`// craft-security-ignore <CODE>` sur la ligne concernée ou juste au-dessus.

Les fichiers `security-other-frameworks.spec.ts` (`libs/component/security`) et
`security-navigation.spec.ts` (`libs/core/security`) rejouent des attaques
couvertes par les suites publiques d'autres frameworks ; chaque titre cite sa
source.

Les deux commandes tournent dans `production-readiness.yml` et dans
`npm run release:preflight`.

## Règles ESLint

Le préréglage sécurité est **inclus dans `recommended` et dans `effect`** : il
s'applique donc à tout projet CraftTS, y compris ceux créés par `craft new`,
sans réglage supplémentaire. `craftRules.configs.security` permet de l'appliquer
seul, sur une lib ou un dossier d'outillage qui ne prend pas `recommended`.

| Règle                             | Ce qu'elle attrape                                                                                                |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `no-raw-user-url`                 | URL dynamique posée dans `href`/`src`/`srcset`… d'un template, sans `safeUrl`                                     |
| `no-unsafe-html`                  | `innerHTML`/`outerHTML`/`srcdoc`, `insertAdjacentHTML`, `eval`, `document.write`, `unsafeHtml` sans exception     |
| `no-unsafe-transfer-state`        | `renderCraft` ou `captureCraftTransferSnapshot` sans politique                                                    |
| `require-server-function-timeout` | registre de server functions sans `timeoutMs`/`maxBodyBytes`                                                      |
| `require-route-security-policy`   | route sans politique `ssr` **dans un fichier qui en déclare déjà** (option `mode: 'required' \| 'auto' \| 'off'`) |
| `no-trust-forwarded-headers`      | `x-forwarded-*` lu hors du module de frontière proxy (option `allowIn`)                                           |
| `no-auth-token-in-local-storage`  | jeton d'authentification persisté dans le navigateur                                                              |

Deux choix limitent volontairement le bruit : la règle d'URL ne regarde que
les objets d'attributs passés à un helper d'élément (pas un champ métier
nommé `href`), et la règle de route reste silencieuse tant que l'application
ne rend rien côté serveur. Chaque règle a ses tests dans
`libs/dev-tools/src/eslint-rules/security.spec.ts`.

## Exceptions

```ts
allowUnsafe('raw-html', {
  owner: 'frontend-team',
  reason: 'Contenu sanitizé par le backend',
  risk: 'XSS stockée si le backend régresse',
  expires: '2026-12-31',
});
```

`unsafeHtml()` sans exception dans le fichier est une erreur de lint, et une
exception expirée fait échouer `craft security check`.
