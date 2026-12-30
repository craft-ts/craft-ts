import {
  abstract,
  craftAppConfig,
  craftException,
  CraftFieldDirective,
  craftRoute,
  craftRoutes,
  craftService,
  cRequired,
  cValidate,
  insertForm,
  insertFormAttributes,
  insertNoopTypingAnchor,
  insertSelectFormTree,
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
import { fieldErrorNode } from './field-error-node';
import { forNode } from './for-node';
import { button, div, input, li, p, ul } from './hyperscript';

// The error screen of a field is rendered inside the component: what it reads
// has to be provided, even though it only shows once the field is refused.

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

const email = () =>
  state(
    'email',
    '',
    insertForm(insertFormAttributes(() => ({ validators: [cRequired()] }))),
  );

const Exhaustive = craftComponent('Exhaustive', function* () {
  const { form } = yield* email();
  return div([
    input('email', {})
      .pipe(CraftFieldDirective(form))
      .pipe(fieldErrorNode.exhaustive({ required: () => p(source) })),
  ]);
});
const Partial = craftComponent('Partial', function* () {
  const { form } = yield* email();
  return div([
    input('email', {})
      .pipe(CraftFieldDirective(form))
      .pipe(
        fieldErrorNode.partial({
          required: () => [p('Required'), button({ click: source })],
        }),
      ),
  ]).pipe(fieldErrorNode.exhaustive({}));
});
const Grouped = craftComponent('Grouped', function* () {
  const { form } = yield* state(
    'registration',
    { credentials: { password: '' } },
    insertForm(
      insertSelectFormTree(
        'credentials',
        insertNoopTypingAnchor,
        insertFormAttributes(({ field }) => ({
          validators: [
            cValidate({
              name: 'passwordIsLong',
              validWhen: () => field.value().password.length > 8,
              exception: () => craftException({ _tag: 'tooShort' }, undefined),
            }),
          ],
        })),
      ),
    ),
  );
  return div([
    input('password', {}).pipe(
      CraftFieldDirective(form.selectCredentials().password),
    ),
  ]).pipe(
    fieldErrorNode.exhaustive({ credentials: { tooShort: () => p(source) } }),
  );
});
const LoopRow = craftComponent('LoopRow', function* () {
  const { form } = yield* email();
  return ul(
    forNode([{ id: 'p1' }], { track: (item) => item.id }, (row) =>
      li([
        input('email', {})
          .pipe(CraftFieldDirective(form))
          .pipe(
            fieldErrorNode.exhaustive({
              required: () =>
                p(function* () {
                  return (yield* OpenProduct())((yield* row()).id);
                }),
            }),
          ),
      ]),
    ),
  );
});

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

describe('the error screen of a field keeps what it needs', () => {
  it('refuses every page nobody provides, naming its path', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('exhaustive', {
        ...loadCraftComponent(async () => Exhaustive),
      }),
      craftRoute('partial', { ...loadCraftComponent(async () => Partial) }),
      craftRoute('grouped', { ...loadCraftComponent(async () => Grouped) }),
      craftRoute('loop-row', { ...loadCraftComponent(async () => LoopRow) }),
    ]);
    const config = app(pageRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      Missing<'exhaustive' | 'partial' | 'grouped' | 'loop-row'>
    >();
    // @ts-expect-error nobody provides OpenProduct
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('accepts every page once its route provides the service', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('exhaustive', {
        ...loadCraftComponent(async () => Exhaustive),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('partial', {
        ...loadCraftComponent(async () => Partial),
      }).withProviders(() => [provideOpenProduct(() => (id) => id)]),
      craftRoute('grouped', {
        ...loadCraftComponent(async () => Grouped),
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

  it('adds up with the field and its attributes', () => {
    const _Both = craftComponent('Both', function* () {
      const { form } = yield* email();
      return input('email', { title: Label.text })
        .pipe(CraftFieldDirective(form))
        .pipe(fieldErrorNode.exhaustive({ required: () => p(source) }));
    });
    expectTypeOf<NeedsOf<typeof _Both>>().toEqualTypeOf<
      'OpenProduct' | 'Label'
    >();
  });

  it('counts when the component itself carries the error screen', () => {
    const _Whole = craftComponent('Whole', function* () {
      const { form } = yield* email();
      return input('email', { title: Label.text }).pipe(
        CraftFieldDirective(form),
      );
    }).pipe(fieldErrorNode.exhaustive({ required: () => p(source) }));
    expectTypeOf<NeedsOf<typeof _Whole>>().toEqualTypeOf<
      'OpenProduct' | 'Label'
    >();
  });

  it('leaves the needs alone when it reads no service', () => {
    const _Plain = craftComponent('Plain', function* () {
      const { form } = yield* email();
      return input('email', {})
        .pipe(CraftFieldDirective(form))
        .pipe(fieldErrorNode.exhaustive({ required: () => p('Required') }));
    });
    const _Labelled = craftComponent('Labelled', function* () {
      const { form } = yield* email();
      return input('email', { title: Label.text }).pipe(
        CraftFieldDirective(form),
      );
    }).pipe(
      fieldErrorNode.exhaustive({
        required: ({ exception }) => p(exception._tag),
      }),
    );
    expectTypeOf<NeedsOf<typeof _Plain>>().toBeNever();
    expectTypeOf<NeedsOf<typeof _Labelled>>().toEqualTypeOf<'Label'>();
  });
});
