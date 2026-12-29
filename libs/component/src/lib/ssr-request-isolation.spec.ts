import {
  withProviders,
  craftComputed,
  CraftFieldDirective,
  craftService,
  cRequired,
  insertForm,
  insertFormAttributes,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  query,
  settled,
  state,
} from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import {
  asyncStateNode,
  craftComponent,
  div,
  fieldErrorNode,
  input,
  p,
  pendingNode,
  provideCraftRootComponent,
  renderCraft,
  span,
  type CraftComponent,
} from '../index';
import { slotted } from './async-slot.fixture';
import { uncheckedAppConfig } from '../../testing/unchecked-app-config';

/**
 * A server renders every request in one process. These renders run side by
 * side, as concurrent requests do: nothing one request builds — ids, global
 * services, query results — may show up in another's HTML.
 */
describe('SSR request isolation', () => {
  function configFor(component: CraftComponent<any>) {
    return uncheckedAppConfig({
      providers: [provideCraftRootComponent(component)],
    });
  }

  function idsOf(html: string): string[] {
    return [...html.matchAll(/craft-field-exception-[\d-]+/g)].map(
      ([id]) => id,
    );
  }

  it('renders the same field exception ids for every request', async () => {
    const { SsrIsolationLogin, provideSsrIsolationLogin } = craftService(
      { name: 'SsrIsolationLogin', providedIn: 'toProvide' },
      function* () {
        yield* state(
          'login',
          { email: '' },
          insertForm(
            insertSelectFormTree(
              'email',
              insertNoopTypingAnchor,
              insertFormAttributes(() => ({ validators: [cRequired()] })),
            ),
          ),
        );
      },
    );
    const LoginForm = craftComponent('SsrIsolationLoginForm', () =>
      input('SsrIsolationEmail', {})
        .pipe(CraftFieldDirective(SsrIsolationLogin.login.form.selectEmail))
        .pipe(
          fieldErrorNode.exhaustive(
            { required: () => p('Required.') },
            { visibility: 'always' },
          ),
        ),
    ).pipe(withProviders(() => [provideSsrIsolationLogin()]));
    const config = configFor(LoginForm);

    const [first, second] = await Promise.all([
      renderCraft({ config }),
      renderCraft({ config }),
    ]);
    const third = await renderCraft({ config });

    // The message's id, and the control's aria-describedby pointing at it.
    expect(idsOf(first.rootHtml)).toEqual([
      'craft-field-exception-0-0',
      'craft-field-exception-0-0',
    ]);
    // The field is bound on the server: its state classes are in the HTML
    // the browser hydrates.
    const classes = /<input[^>]* class="([^"]*)"/.exec(first.rootHtml)?.[1];
    expect(classes?.split(' ')).toEqual(
      expect.arrayContaining([
        'craft-required',
        'craft-invalid',
        'craft-pristine',
        'craft-untouched',
      ]),
    );
    expect(first.rootHtml).toMatch(/<input[^>]* required[ >]/);
    expect(first.rootHtml).toContain('Required.');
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
        const visitor = yield* query('visitor', {
          params: () => true as const,
          loader: () =>
            new Promise<string>((resolve) => {
              releases[request - 1] = () => resolve(`visitor ${request}`);
            }),
        });
        yield* craftComputed('name', function* () {
          return yield* settled(visitor);
        });
      },
    );
    const App = craftComponent('SsrIsolationVisitorApp', function* () {
      const { name, visitor } = yield* SsrIsolationVisitor();
      return div([
        slotted(asyncStateNode(visitor, { loading: () => p('loading') })),
        div([
          span({ class: 'visitor' }, function* () {
            return String(yield* name());
          }),
        ]).pipe(pendingNode({ ssr: 'block' })),
      ]);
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
