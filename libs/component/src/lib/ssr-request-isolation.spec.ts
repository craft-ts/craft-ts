// @vitest-environment jsdom
import {
  craftComputed,
  craftPrivate,
  craftService,
  cRequired,
  insertForm,
  insertFormAttributes,
  query,
  settled,
  state,
} from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import {
  craftComponent,
  div,
  fieldErrorNode,
  p,
  pendingNode,
  provideCraftRootComponent,
  renderCraft,
  span,
  type CraftComponent,
  withProviders,
} from '../index';

/**
 * A server renders every request in one process. These renders run side by
 * side, as concurrent requests do: nothing one request builds — ids, global
 * services, query results — may show up in another's HTML.
 */
describe('SSR request isolation', () => {
  function configFor(component: CraftComponent<any>) {
    return { providers: [provideCraftRootComponent(component)] };
  }

  function idsOf(html: string): string[] {
    return [...html.matchAll(/craft-field-exception-[\d-]+/g)].map(
      ([id]) => id,
    );
  }

  it('renders the same field exception ids for every request', async () => {
    // The string DOM of a server render cannot host CraftFieldDirective, so
    // no field is bound: the boundary reads the form from the component's
    // services, which the component type does not track (hence the cast).
    const { SsrIsolationLogin, provideSsrIsolationLogin } = craftService(
      { name: 'SsrIsolationLogin', providedIn: 'toProvide' },
      function* () {
        yield* state(
          'email',
          '',
          insertForm(
            insertFormAttributes(() => ({ validators: [cRequired()] })),
          ),
        );
      },
    );
    const LoginForm = craftComponent('SsrIsolationLoginForm', function* () {
      yield* SsrIsolationLogin();
      return p('Email');
    })
      .pipe(withProviders([provideSsrIsolationLogin()]))
      .pipe(
        fieldErrorNode.partial(
          { required: () => p('Required.') },
          { visibility: 'always' },
        ) as never,
      );
    const config = configFor(LoginForm);

    const [first, second] = await Promise.all([
      renderCraft({ config }),
      renderCraft({ config }),
    ]);
    const third = await renderCraft({ config });

    expect(idsOf(first.rootHtml)).toEqual(['craft-field-exception-0-0']);
    expect(second.rootHtml).toBe(first.rootHtml);
    expect(third.rootHtml).toBe(first.rootHtml);
  });

  it('keeps global services and query results per request while requests interleave', async () => {
    let builds = 0;
    const releases: Array<() => void> = [];
    const { SsrIsolationVisitor } = craftService(
      { name: 'SsrIsolationVisitor', providedIn: 'global' },
      function* () {
        const request = ++builds;
        const visitor = yield* craftPrivate(
          query('visitor', {
            params: () => true,
            loader: () =>
              new Promise<string>((resolve) => {
                releases[request - 1] = () => resolve(`visitor ${request}`);
              }),
          }),
        );
        yield* craftComputed('name', function* () {
          return yield* settled(visitor);
        });
      },
    );
    const App = craftComponent('SsrIsolationVisitorApp', function* () {
      const { name } = yield* SsrIsolationVisitor();
      return div([
        span({ class: 'visitor' }, function* () {
          return String(yield* name());
        }),
      ]).pipe(pendingNode({ ssr: 'block', fallback: () => p('loading') }));
    });
    const config = configFor(App);
    const legacyTransfer = { transfer: { mode: 'legacy' } } as const;

    const first = renderCraft({ config, securityPolicy: legacyTransfer });
    const second = renderCraft({ config, securityPolicy: legacyTransfer });
    await waitUntil(() => releases.length === 2);
    // The request that started last settles first.
    releases[1]!();
    const secondHtml = (await second).rootHtml;
    releases[0]!();
    const firstHtml = (await first).rootHtml;

    expect(builds).toBe(2);
    expect(firstHtml).toContain('visitor 1');
    expect(firstHtml).not.toContain('visitor 2');
    expect(secondHtml).toContain('visitor 2');
    expect(secondHtml).not.toContain('visitor 1');
  });
});

async function waitUntil(condition: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100 && !condition(); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  expect(condition()).toBe(true);
}
