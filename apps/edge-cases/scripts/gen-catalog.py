#!/usr/bin/env python3
"""Régénère CATALOG.md à partir des titres des specs + des entrées sans test.
Usage : python3 apps/edge-cases/scripts/gen-catalog.py  (depuis la racine du repo)."""
import re, pathlib, collections
root = pathlib.Path(__file__).resolve().parent.parent
FRICTION = {'REACT-17':'F-02','REACT-28':'F-03','REACT-29':'F-01','REACT-30':'F-04','LIST-07':'F-05',
 'INPUT-04':'F-07','INPUT-06':'F-07','INPUT-05':'F-06','INPUT-08':'F-08','EVENT-07':'F-09','ASYNC-14':'F-10',
 'LOAD-03':'F-15','BLOCK-01':'F-11','SCROLL-01':'F-12','PRELOAD-01':'F-13','FORM-03':'F-16','KS-07':'F-18'}
PARTIAL = {'TYPE-08':'F-17'}  # preuve de type OK, mais révèle une friction
CATS = [('REACT','Réactivité (noyau)'),('LIST','Rendu — listes à clé (js-framework-benchmark)'),
 ('INPUT','Rendu — champs contrôlés'),('ATTR','Rendu — attributs vs propriétés'),('EVENT','Rendu — événements'),
 ('COND','Rendu — montage conditionnel, fragments'),('PORTAL','Rendu — portails'),('LIFE','Cycle de vie'),
 ('ASYNC','Asynchrone — requêtes'),('MUT','Asynchrone — mutations'),('TASK','Asynchrone — tâches interruptibles'),
 ('ROUTE','Routage — correspondance et search typé'),('GUARD','Routage — guards'),('NAV','Routage — navigation'),
 ('LOAD','Routage — loaders / pending'),('BLOCK','Routage — blocage'),('SCROLL','Routage — scroll'),
 ('PRELOAD','Routage — préchargement'),('KS','Port — kitchen-sink TanStack Router'),
 ('FORM','Formulaires'),('TODO','Port — TodoMVC'),('SSR','SSR / hydratation'),('TYPE','Types — code interdit'),
 ('HN','Port — Hacker News (SolidStart)'),('EUI','Ports — exemples effect/ui')]
# (id, description, source, statut, note) — entrées SANS test (❌ non couvert / ➖ non applicable)
EXTRA = [
 ('REACT-38','Proxies réactifs profonds / stores (mutation d’objet imbriqué)','vue core `reactivity/__tests__/reactive.spec.ts` ; solid `createStore`','➖','CraftTS n’a pas de proxy : l’état est un signal de valeurs immuables (`state` + `update`). Le besoin « mutation fine » se traite par `equal` personnalisé (REACT-08).'),
 ('REACT-39','`readonly` / `toRaw` / `markRaw`','vue core `reactivity/__tests__/readonly.spec.ts`','➖','Sans proxy, ces utilitaires n’ont pas d’objet.'),
 ('REACT-40','Phases de flush des effets (`pre` / `post` / `sync`, render-effect vs effect)','vue core `runtime-core/__tests__/apiWatch.spec.ts` « flush » ; solid `createRenderEffect`','❌','Un seul ordre (création). Voir F-14.'),
 ('REACT-41','Reprise du propriétaire dans un callback asynchrone (`runWithOwner`, `getOwner`)','solid `test/owner.spec.ts`','❌','Dépend de l’arbre d’ownership absent du noyau. Voir F-01.'),
 ('ASYNC-15','Rechargement périodique (`refetchInterval`) et pause onglet masqué','query `packages/query-core/src/tests/queryObserver.test.tsx` « refetchInterval »','❌','Pas de primitive. Contournement : `craftWatch` + `craftSleep` + `reload()`. Voir F-20.'),
 ('ASYNC-16','Rechargement au retour de focus / à la reconnexion','query `queryClient.test.tsx` « focusManager / onlineManager »','❌','Aucun gestionnaire de focus ou de réseau. Voir F-21.'),
 ('ASYNC-17','Requêtes infinies (`useInfiniteQuery`, pages cumulées, `fetchNextPage`)','query `packages/query-core/src/tests/infiniteQueryBehavior.test.tsx`','❌','Pas de primitive ; on cumule à la main dans un `state`. Voir F-22.'),
 ('ASYNC-18','Ramasse-miettes des requêtes inactives (`gcTime`)','query `queryCache.test.tsx` « gc »','❌','Il n’y a pas de cache en mémoire par clé (ASYNC-14, F-10).'),
 ('ASYNC-19','File de mutations hors ligne, reprise à la reconnexion (`networkMode`)','query `mutations.test.tsx` « paused »','❌','Voir F-23.'),
 ('ASYNC-20','Devtools de requêtes','query `packages/query-devtools`','➖','Hors périmètre du noyau ; `@craft-ts/core/devtools` existe mais n’est pas évalué ici.'),
 ('LIST-15','Variante non keyée (rendu par index) du benchmark','js-framework-benchmark `frameworks/non-keyed`','➖','`forNode` exige `track` : pas de mode non keyé, c’est voulu.'),
 ('LIST-16','Virtualisation de très longues listes','TanStack Virtual','➖','Hors périmètre d’un framework de rendu.'),
 ('EVENT-12','Délégation d’événements au niveau du document (perf. et ordre)','solid `dom-expressions` délégation','➖','CraftTS lie un écouteur par élément ; l’ordre de propagation est celui du DOM (EVENT-02).'),
 ('INPUT-10','Édition riche `contenteditable` (sélection, historique)','react `ReactDOMInput` / ProseMirror','➖','Hors périmètre.'),
 ('ROUTE-04','Masquage de route (`mask`) et réécriture d’URL','router `packages/router-core/tests/` « mask »','➖','Aucun équivalent ni besoin identifié.'),
 ('ROUTE-05','Génération de routes par fichiers','router `@tanstack/router-generator`','➖','Les routes sont du code (`craftRoutes`).'),
 ('ROUTE-06','Conservation des paramètres de recherche entre navigations (`retainSearchParams`, `stripSearchParams`)','router `search-middleware` docs / tests','❌','Pas de middleware de recherche. Voir F-24.'),
 ('HN-01','Port Hacker News (liste paginée, fil de commentaires récursif, SSR)','solid-start `examples/hackernews`','❌','Port non réalisé dans cette passe (voir « Reste à faire »).'),
 ('EUI-01','Ports counter / counters (effect/ui)','effect-smol `ui-examples`','❌','Port non réalisé ; les mécanismes sous-jacents sont couverts par REACT-* et LIST-*.'),
 ('EUI-02','Port uploads interruptibles complet (effect/ui)','effect-smol `ui-examples`','❌','Port non réalisé ; l’annulation/relance est couverte par TASK-01..03.'),
 ('EUI-03','Ports snake / file-preview / auth (effect/ui)','effect-smol `ui-examples`','❌','Port non réalisé.'),
]
REPOS = [('solid','solidjs/solid','408c35380adc44ceb0aad7fa011ab8421b040be6'),
 ('vue core','vuejs/core','c38f697f17840716c2ce6cdaba26ed7853b1c1e3'),
 ('preact signals','preactjs/signals','d02daec302161c6d5abff4cc8cee0abb912799d7'),
 ('tanstack query','TanStack/query','d6d7b71140662bfc6e9f5c7ea75028a6e55f4f92'),
 ('tanstack router','TanStack/router','fa877e3b188994d902421407c71db3dca2c65c68'),
 ('todomvc','tastejs/todomvc','ff43b02e59dfa604386bb382034b2cd07c2bcd8a'),
 ('js-framework-benchmark','krausest/js-framework-benchmark','6f78e67416fbdd6b7b014323059cb3cab42e545e'),
 ('solid-start','solidjs/solid-start','bd18300ce2bc69aeab427378798443ed3125f94a'),
 ('effect-smol','Effect-TS/effect-smol','3a1128c7684e04d34d9f541f77adaac38a513056'),
 ('sigil','neolectron/sigil','756f666de0c501d12f3df645979938a969c368f8')]
def repo_url(src):
    s=src.lower()
    table=[('sigil','neolectron/sigil'),('preact','preactjs/signals'),('vue','vuejs/core'),('solid-start','solidjs/solid-start'),
      ('solid','solidjs/solid'),('todomvc','tastejs/todomvc'),('js-framework','krausest/js-framework-benchmark'),
      ('webdriver-ts','krausest/js-framework-benchmark'),('tanstack/router','TanStack/router'),('router','TanStack/router'),
      ('tanstack/query','TanStack/query'),('tanstack','TanStack/query'),('query','TanStack/query'),('effect','Effect-TS/effect-smol')]
    for k,v in table:
        if k in s:
            sha=[r[2] for r in REPOS if r[1]==v][0]
            return f'https://github.com/{v}/tree/{sha}'
    return None
rows=collections.defaultdict(list)
for f in sorted(root.glob('src/**/*.spec.ts')):
    for m in re.finditer(r"\b(?:it|proof)(\.fails|\.todo)?\(\s*'\[([A-Z]+)-(\d+)\]\s*((?:[^'\\]|\\.)*)'", f.read_text()):
        kind,cat,num,title=m.groups(); i=f'{cat}-{num}'
        desc,_,src=title.partition(' — ')
        if not src:
            desc,_,src=title,'','(sans source publique : cas dérivé du comportement attendu)'
        if cat=='TODO': src='tastejs/todomvc `cypress/e2e/spec.cy.js`'; desc=desc
        if cat=='KS' and not src: src='TanStack/router `examples/react/kitchen-sink`'
        if kind=='.fails': st=f'❌ `it.fails` — {FRICTION[i]}'
        elif kind=='.todo': st=f'❌ `it.todo` — {FRICTION[i]}'
        elif i in PARTIAL: st=f'🟡 {f.stem}.spec — {PARTIAL[i]}'
        else: st='✅ '+str(f.relative_to(root))
        rows[cat].append((i,desc.replace('|','\\|'),src.replace('|','\\|').replace('\\\'',"'"),st))
for i,d,s,st,n in EXTRA:
    cat=i.split('-')[0]; rows[cat].append((i,d,s,f'{st} — {n}'))
out=['# Catalogue des cas limites','',
'> Fichier généré par `scripts/gen-catalog.py` à partir des titres des specs : ne pas l’éditer à la main (les entrées sans test sont dans le script).','',
'Légende : ✅ couvert par un test qui passe · 🟡 couvert partiellement · ❌ non pris en charge (test `it.fails` / `it.todo`, ou entrée sans test) · ➖ non applicable (justifié).','',
'## Sources de référence (commits figés)','','| Dépôt | Commit |','|---|---|']
for n,r,s in REPOS: out.append(f'| [{n}](https://github.com/{r}/tree/{s}) | `{s[:10]}` |')
out+=['','Les liens de la colonne « Source » pointent vers l’arbre du dépôt au commit figé ci-dessus ; le nom du fichier/test d’origine est donné en texte. '
'Les cas empruntés à React, Vue `runtime-dom`, TanStack Form et react-hook-form citent le titre usuel du test mais n’ont **pas** été vérifiés contre un clone : à confirmer avant de les citer ailleurs.','']
counts=collections.OrderedDict(); tot=collections.Counter()
for cat,label in CATS:
    rs=sorted(rows.get(cat,[]),key=lambda r:int(r[0].split('-')[1]))
    if not rs: continue
    out+=[f'## {label} (`{cat}-*`)','','| Id | Cas limite | Source | Statut CraftTS |','|---|---|---|---|']
    c=collections.Counter()
    for i,d,s,st in rs:
        u=repo_url(s); srctxt=f'[{s}]({u})' if u and not s.startswith('(') else s
        out.append(f'| {i} | {d} | {srctxt} | {st} |')
        k={'✅':'✅','🟡':'🟡','❌':'❌','➖':'➖'}[st[0]]; c[k]+=1; tot[k]+=1
    counts[label]=c; out.append('')
out+=['## Synthèse','','| Catégorie | ✅ | 🟡 | ❌ | ➖ | Total |','|---|---|---|---|---|---|']
for l,c in counts.items(): out.append(f'| {l} | {c["✅"]} | {c["🟡"]} | {c["❌"]} | {c["➖"]} | {sum(c.values())} |')
out.append(f'| **Total** | {tot["✅"]} | {tot["🟡"]} | {tot["❌"]} | {tot["➖"]} | {sum(tot.values())} |')
(root/'CATALOG.md').write_text('\n'.join(out)+'\n')
print(dict(tot), sum(tot.values()))
