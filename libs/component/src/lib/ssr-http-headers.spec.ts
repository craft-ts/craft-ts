import {
  craftComputed,
  craftExpose,
  craftHttpClient,
  craftService,
  query,
  response,
  settled,
} from '@craft-ts/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  asyncStateNode,
  craftComponent,
  div,
  p,
  pendingNode,
  provideCraftRootComponent,
  renderCraft,
  span,
} from '../index';
import { slotted } from './async-slot.fixture';

describe('headers of a named HTTP client during SSR', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('computes them per render and never transfers them', async () => {
    const sent: (string | null)[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        sent.push(new Headers(init.headers).get('x-visitor'));
        return new Response('{"name":"cart"}');
      }),
    );
    let renders = 0;
    const { SsrHeadersVisitor } = craftService(
      { name: 'SsrHeadersVisitor', providedIn: 'global' },
      function* () {
        const secret = `secret-${++renders}`;
        yield* craftExpose('secret', () => secret);
      },
    );
    const { SsrHeadersHttp } = craftHttpClient(
      { name: 'SsrHeadersHttp', baseUrl: 'https://api.example.com' },
      function* () {
        const visitor = yield* SsrHeadersVisitor();
        return { 'X-Visitor': visitor.secret() };
      },
    );
    const { SsrHeadersCart } = craftService(
      { name: 'SsrHeadersCart', providedIn: 'global' },
      function* () {
        const load = yield* SsrHeadersHttp.get(() => ({
          url: '/cart',
          success: response<{ name: string }>(),
        }));
        const cart = yield* query('cart', {
          params: () => true as const,
          loader: async (): Promise<string> => {
            const result = await load();
            return 'name' in result ? result.name : 'failed';
          },
        });
        yield* craftComputed('name', function* () {
          return yield* settled(cart);
        });
      },
    );
    const App = craftComponent('SsrHeadersApp', function* () {
      const { cart, name } = yield* SsrHeadersCart();
      return div([
        slotted(asyncStateNode(cart, { loading: () => p('loading') })),
        div([
          span(function* () {
            return String(yield* name());
          }),
        ]).pipe(pendingNode({ ssr: 'block' })),
      ]);
    });
    const config = { providers: [provideCraftRootComponent(App)] };
    const render = () =>
      renderCraft({ config, securityPolicy: { transfer: { mode: 'legacy' } } });

    const results = await Promise.all([render(), render()]);

    expect(sent.sort()).toEqual(['secret-1', 'secret-2']);
    for (const { html, snapshot } of results) {
      expect(html).toContain('cart');
      expect(html + JSON.stringify(snapshot)).not.toMatch(/secret-|x-visitor/i);
    }
  });
});
