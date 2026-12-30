import {
  abstract,
  craftAppConfig,
  craftRoute,
  craftRoutes,
  craftService,
  provideCraftRouter,
  state,
  withProviders,
  type ComponentDepsOf,
  type CraftAppMissing,
  type CraftCompiledRoute,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { bootstrapCraft } from './bootstrap';
import { loadCraftComponent, provideCraftRootComponent } from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { forNode } from './for-node';
import { area, button, div, img, li, textarea, ul } from './hyperscript';

// An element without children, in a list of siblings, needs what its attributes
// and its events read, exactly like one that has children.

const { OpenProduct, provideOpenProduct } = craftService(
  { name: 'OpenProduct', providedIn: 'abstract' },
  abstract<(productId: string) => string>(),
);
const { Label } = craftService(
  { name: 'Label', providedIn: 'toProvide' },
  function* () {
    yield* state('text', '');
  },
);

const source = function* () {
  return (yield* OpenProduct())('p1');
};

const Picture = craftComponent('Picture', () =>
  div([img({ alt: '', src: source })]),
);
const Named = craftComponent('Named', () =>
  div([img('cover', { alt: '', src: source })]),
);
const Text = craftComponent('Text', () =>
  div([textarea({ value: source }), 'after']),
);
const Click = craftComponent('Click', () => div([button({ click: source })]));
const LoopRow = craftComponent('LoopRow', () =>
  ul(
    forNode([{ id: 'p1' }], { track: (item) => item.id }, (row) =>
      li([
        img({
          alt: '',
          src: function* () {
            return (yield* OpenProduct())((yield* row()).id);
          },
        }),
      ]),
    ),
  ),
);

type NeedsOf<Component> =
  ComponentDepsOf<Component> extends { readonly missingProvider: infer Missing }
    ? keyof Missing
    : never;

const App = craftComponent('App', () => div([CraftRouterOutlet()]));

function app<const Routes extends readonly CraftCompiledRoute[]>(
  routes: Routes,
) {
  return craftAppConfig().pipe(
    withProviders(() => [
      provideCraftRootComponent(App),
      provideCraftRouter(routes),
    ]),
  );
}

type Missing<Path extends string> =
  `Missing provider for the OpenProduct service in path: "${Path}"`;

describe('an element without children keeps what it needs', () => {
  it('refuses every page nobody provides, naming its path', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('picture', { ...loadCraftComponent(async () => Picture) }),
      craftRoute('named', { ...loadCraftComponent(async () => Named) }),
      craftRoute('text', { ...loadCraftComponent(async () => Text) }),
      craftRoute('click', { ...loadCraftComponent(async () => Click) }),
      craftRoute('loop-row', { ...loadCraftComponent(async () => LoopRow) }),
    ]);
    const config = app(pageRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      Missing<'picture' | 'named' | 'text' | 'click' | 'loop-row'>
    >();
    // @ts-expect-error nobody provides OpenProduct
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('accepts every page once its route provides the service', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('picture', {
        ...loadCraftComponent(async () => Picture),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('named', {
        ...loadCraftComponent(async () => Named),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('text', {
        ...loadCraftComponent(async () => Text),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('click', {
        ...loadCraftComponent(async () => Click),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('loop-row', {
        ...loadCraftComponent(async () => LoopRow),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
    ]);
    const config = app(pageRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toBeNever();
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('adds up with the children, for an area too', () => {
    const _Zone = craftComponent('Zone', () =>
      div([
        area('zone', { alt: 'Zone', title: Label.text }),
        img({ alt: Label.text, src: '/logo.png' }),
        button({ click: source }, Label.text),
      ]),
    );
    expectTypeOf<NeedsOf<typeof _Zone>>().toEqualTypeOf<
      'OpenProduct' | 'Label'
    >();
  });

  it('leaves the component without needs when it reads no service', () => {
    const _Plain = craftComponent('Plain', () =>
      div([
        img({ alt: 'Logo', src: '/logo.png' }),
        img('logo', { alt: '', src: '/logo.png' }),
        textarea({ value: 'text' }),
        button({ click: () => undefined }),
        div(),
      ]),
    );
    expectTypeOf<NeedsOf<typeof _Plain>>().toBeNever();
  });
});
