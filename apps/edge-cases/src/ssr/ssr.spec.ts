/**
 * SSR et hydratation : HTML déterministe, réutilisation du DOM, désaccord
 * serveur/client, isolation des requêtes, transfert des données.
 * Sources : solid-js packages/solid/test/{client-hydration,hydration-*}.spec.ts,
 * vuejs/core packages/vue/__tests__/ssrHydrate.spec.ts (« hydration mismatch »),
 * React ReactDOMFizzServer-test / ReactDOMHydrationDiff-test.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { ssrFeedback } from './ssr-feedback.style';
import {
  asyncStateNode,
  button,
  craftComponent,
  div,
  forNode,
  hydrateCraft,
  li,
  p,
  pendingNode,
  provideCraftRootComponent,
  renderCraft,
  span,
  ul,
  type CraftComponent,
} from '@craft-ts/component';
import { uncheckedAppConfig } from '@craft-ts/component/testing';
import {
  craftComputed,
  craftService,
  craftSignal,
  query,
  settled,
  withProviders,
} from '@craft-ts/core';

// The component type is erased here, so the check cannot read the app.
const configFor = (component: CraftComponent<any>) =>
  uncheckedAppConfig({
    providers: [provideCraftRootComponent(component)],
  });

beforeEach(() => {
  document.head.replaceChildren();
  document.body.replaceChildren();
});

describe('[SSR] rendu serveur et hydratation', () => {
  it('[SSR-01] le texte dynamique est échappé dans le HTML serveur — react ReactDOMFizzServer « escapes text » / vue ssr « escape »', async () => {
    const dangerous = '<img src=x onerror=alert(1)> & "quotes"';
    const App = craftComponent('EdgeSsrEscape', () =>
      p({ class: 'out' }, dangerous),
    );
    const rendered = await renderCraft({ config: configFor(App) });
    expect(rendered.rootHtml).not.toContain('<img');
    expect(rendered.rootHtml).toContain('&lt;img');
  });

  it('[SSR-02] deux rendus identiques produisent le même HTML (déterminisme) — react Fizz « deterministic ids »', async () => {
    const App = craftComponent('EdgeSsrDeterministic', () =>
      div([span({ class: 'a' }, 'x'), span({ class: 'b' }, 'y')]),
    );
    const first = await renderCraft({ config: configFor(App) });
    const second = await renderCraft({ config: configFor(App) });
    expect(second.html).toBe(first.html);
  });

  it('[SSR-03] l’hydratation réutilise les nœuds serveur, sans désaccord ni rechargement — solid client-hydration.spec / vue ssrHydrate « should not warn on matching DOM »', async () => {
    let loads = 0;
    const { EdgeSsrQuery, provideEdgeSsrQuery } = craftService(
      { name: 'edgeSsrQuery', providedIn: 'toProvide' },
      function* () {
        const users = yield* query('users', {
          params: () => true,
          loader: async () => {
            loads += 1;
            await Promise.resolve();
            return [{ name: 'Ada' }];
          },
        });
        yield* craftComputed('firstName', function* () {
          return (yield* settled(users))[0].name;
        });
      },
    );
    const App = craftComponent('EdgeSsrApp', function* () {
      const { firstName, users } = yield* EdgeSsrQuery();
      return div({ class: ssrFeedback.slot }, [
        asyncStateNode(users, { busy: () => p('loading') }),
        div([
          span({ class: 'name' }, firstName),
          button({ class: 'action', click: () => undefined }, 'go'),
        ]).pipe(pendingNode({ ssr: 'block' })),
      ]);
    }).pipe(withProviders(() => [provideEdgeSsrQuery()]));
    const config = configFor(App);
    const rendered = await renderCraft({
      config,
      securityPolicy: { transfer: { mode: 'legacy' } },
    });
    expect(rendered.rootHtml).toContain('Ada');
    document.body.innerHTML = rendered.html;
    const host = document.querySelector('craft-root')!;
    const name = host.querySelector('.name');
    const action = host.querySelector('.action');
    const hydrated = hydrateCraft({ config, host });
    await Promise.resolve();
    expect(host.querySelector('.name')).toBe(name);
    expect(host.querySelector('.action')).toBe(action);
    expect(hydrated.mismatches).toEqual([]);
    expect(loads).toBe(1);
    hydrated.destroy();
  });

  it('[SSR-04] désaccord de balise : seul le sous-arbre fautif est remonté, les frères sont conservés — vue ssrHydrate « tag mismatch » / react ReactDOMHydrationDiff', async () => {
    const App = craftComponent('EdgeSsrMismatch', () =>
      div([
        p({ class: 'replace-me' }, 'server value'),
        button({ class: 'keep-me' }, 'keep'),
      ]),
    );
    const config = configFor(App);
    const rendered = await renderCraft({ config });
    document.body.innerHTML = rendered.html;
    const host = document.querySelector('craft-root')!;
    const expected = host.querySelector('.replace-me')!;
    const wrong = document.createElement('em');
    for (const attribute of [...expected.attributes])
      wrong.setAttribute(attribute.name, attribute.value);
    wrong.textContent = expected.textContent;
    expected.replaceWith(wrong);
    const sibling = host.querySelector('.keep-me');
    const hydrated = hydrateCraft({ config, host });
    expect(host.querySelector('.replace-me')?.tagName).toBe('P');
    expect(host.querySelector('.keep-me')).toBe(sibling);
    expect(hydrated.mismatches).toHaveLength(1);
    expect(hydrated.mismatches[0].reason).toBe('tag-mismatch');
    hydrated.destroy();
  });

  it('[SSR-05] désaccord de texte : le client corrige le contenu sans perdre l’élément — vue ssrHydrate « text mismatch » / solid hydration-latch', async () => {
    const App = craftComponent('EdgeSsrText', () =>
      p({ class: 'greeting' }, 'bonjour'),
    );
    const config = configFor(App);
    const rendered = await renderCraft({ config });
    document.body.innerHTML = rendered.html.replace('bonjour', 'hello');
    const host = document.querySelector('craft-root')!;
    const node = host.querySelector('.greeting');
    const hydrated = hydrateCraft({ config, host });
    expect(host.querySelector('.greeting')).toBe(node);
    expect(host.querySelector('.greeting')!.textContent).toBe('bonjour');
    hydrated.destroy();
  });

  it('[SSR-06] liste à clé hydratée : les lignes sont déplacées en place, pas recréées — solid hydration « For » / vue « v-for hydration »', async () => {
    const items = craftSignal<readonly number[]>([1, 2, 3]);
    const App = craftComponent('EdgeSsrKeyed', () =>
      ul(
        forNode(items, { track: (n: number) => n }, (n) =>
          li(
            {
              'data-item': function* () {
                return String(yield* n());
              },
            },
            function* () {
              return String(yield* n());
            },
          ),
        ),
      ),
    );
    const config = configFor(App);
    const rendered = await renderCraft({ config });
    document.body.innerHTML = rendered.html;
    const host = document.querySelector('craft-root')!;
    const before = Array.from(host.querySelectorAll('li'));
    const hydrated = hydrateCraft({ config, host });
    items.set([3, 1, 2]);
    await Promise.resolve();
    const after = Array.from(host.querySelectorAll('li'));
    expect(after.map((n) => n.textContent)).toEqual(['3', '1', '2']);
    expect(after[0]).toBe(before[2]);
    expect(after[1]).toBe(before[0]);
    hydrated.destroy();
  });

  it('[SSR-07] requêtes concurrentes : l’état d’une requête ne fuit pas dans une autre — react Fizz « concurrent requests » / solid « multiple-instances.spec »', async () => {
    const makeApp = (label: string) =>
      craftComponent(`EdgeSsrIso${label}`, () => p({ class: 'who' }, label));
    const [a, b] = await Promise.all([
      renderCraft({ config: configFor(makeApp('Alice')) }),
      renderCraft({ config: configFor(makeApp('Bob')) }),
    ]);
    expect(a.rootHtml).toContain('Alice');
    expect(a.rootHtml).not.toContain('Bob');
    expect(b.rootHtml).toContain('Bob');
    expect(b.rootHtml).not.toContain('Alice');
  });

  it('[SSR-08] une source async sans politique SSR déclarée est refusée explicitement (pas de blocage silencieux) — vue « Suspense on server » / react Fizz « missing boundary »', async () => {
    const { EdgeSsrFallback, provideEdgeSsrFallback } = craftService(
      { name: 'edgeSsrFallback', providedIn: 'toProvide' },
      function* () {
        const slow = yield* query('slow', {
          params: () => true,
          loader: () => new Promise<string>(() => undefined),
        });
        yield* craftComputed('value', function* () {
          return yield* settled(slow);
        });
      },
    );
    const App = craftComponent('EdgeSsrFb', function* () {
      const { value, slow } = yield* EdgeSsrFallback();
      return div({ class: ssrFeedback.slot }, [
        asyncStateNode(slow, {
          busy: () => p({ class: 'fb' }, 'chargement'),
        }),
        div([
          span({ class: 'v' }, function* () {
            return String(yield* value());
          }),
        ]).pipe(pendingNode()),
      ]);
    }).pipe(withProviders(() => [provideEdgeSsrFallback()]));
    await expect(renderCraft({ config: configFor(App) })).rejects.toThrow(
      /without a pendingNode or route SSR policy/,
    );
  });

  it('[SSR-09] `ssr: client` : le serveur rend le repli sans attendre la source, qui reste côté client — react Suspense « client-only boundary »', async () => {
    const { EdgeSsrClient, provideEdgeSsrClient } = craftService(
      { name: 'edgeSsrClient', providedIn: 'toProvide' },
      function* () {
        const slow = yield* query('slow', {
          params: () => true,
          loader: () => new Promise<string>(() => undefined),
        });
        yield* craftComputed('value', function* () {
          return yield* settled(slow);
        });
      },
    );
    const App = craftComponent('EdgeSsrClientOnly', function* () {
      const { value, slow } = yield* EdgeSsrClient();
      return div({ class: ssrFeedback.slot }, [
        asyncStateNode(slow, {
          busy: () => p({ class: 'fb' }, 'chargement'),
        }),
        div([
          span({ class: 'v' }, function* () {
            return String(yield* value());
          }),
        ]).pipe(pendingNode({ ssr: 'client' })),
      ]);
    }).pipe(withProviders(() => [provideEdgeSsrClient()]));
    const rendered = await renderCraft({ config: configFor(App) });
    expect(rendered.rootHtml).toContain('chargement');
  });
});
