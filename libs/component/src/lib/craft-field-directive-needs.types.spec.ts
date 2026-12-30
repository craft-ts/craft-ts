import {
  CraftFieldDirective,
  craftExpose,
  insertForm,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  state,
  craftAppConfig,
  craftRoute,
  craftRoutes,
  craftService,
  provideCraftRouter,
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
import { eventAction } from './event-action';
import { forNode } from './for-node';
import { div, input, ul } from './hyperscript';

// A field reached through a service is resolved when the input is mounted: the
// application has to provide that service, as for an attribute reading it.

type Row = { readonly id: string; readonly title: string };

const { Board, provideBoard } = craftService(
  { name: 'Board', providedIn: 'toProvide' },
  function* () {
    const board = yield* state(
      'board',
      { name: 'N', rows: [{ id: 'a', title: 'A' }] as Row[] },
      insertForm(
        insertSelectFormTree('name', insertNoopTypingAnchor),
        insertSelectFormTree(
          'rows',
          insertSelectFormTree<Row[], 'row', string>('row', {
            identifier: ({ item }) => item.id,
          }),
        ),
      ),
    );
    yield* craftExpose('rows', board.form.selectRows());
    yield* craftExpose('nameField', board.form.selectName());
  },
);
const { Label } = craftService(
  { name: 'Label', providedIn: 'toProvide' },
  function* () {
    yield* state('text', 'Name');
  },
);

const Shortcut = craftComponent('Shortcut', () =>
  div([input('name', {}).pipe(CraftFieldDirective(Board.nameField))]),
);
const Root = craftComponent('Root', () =>
  input('name', {}).pipe(CraftFieldDirective(Board.nameField)),
);
const Written = craftComponent('Written', () =>
  input('name', {}).pipe(
    CraftFieldDirective(function* () {
      return yield* Board.nameField();
    }),
  ),
);
const LoopRow = craftComponent('LoopRow', () =>
  ul(
    forNode([{ id: 'a' }], { track: (item) => item.id }, (row) =>
      input('title', {}).pipe(
        CraftFieldDirective(function* () {
          const { id } = yield* row();
          return yield* Board.rows.selectRow(id).title();
        }),
      ),
    ),
  ),
);
const PipedAgain = craftComponent('PipedAgain', () =>
  input('name', {})
    .pipe(CraftFieldDirective(Board.nameField))
    .pipe(eventAction({})),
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
  `Missing provider for the Board service in path: "${Path}". Fix: withProviders(() => [provideBoard()])`;

describe('a bound field keeps the service it is read from', () => {
  it('refuses every page nobody provides, naming its path', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('shortcut', { ...loadCraftComponent(async () => Shortcut) }),
      craftRoute('root', { ...loadCraftComponent(async () => Root) }),
      craftRoute('written', { ...loadCraftComponent(async () => Written) }),
      craftRoute('loop-row', { ...loadCraftComponent(async () => LoopRow) }),
      craftRoute('again', { ...loadCraftComponent(async () => PipedAgain) }),
    ]);
    const config = app(pageRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      Missing<'shortcut' | 'root' | 'written' | 'loop-row' | 'again'>
    >();
    // @ts-expect-error nobody provides Board
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('accepts every page once its route provides the service', () => {
    const { pageRoutes } = craftRoutes('page', [
      craftRoute('shortcut', {
        ...loadCraftComponent(async () => Shortcut),
      }).withProviders(() => [provideBoard()]),
      craftRoute('root', {
        ...loadCraftComponent(async () => Root),
      }).withProviders(() => [provideBoard()]),
      craftRoute('written', {
        ...loadCraftComponent(async () => Written),
      }).withProviders(() => [provideBoard()]),
      craftRoute('loop-row', {
        ...loadCraftComponent(async () => LoopRow),
      }).withProviders(() => [provideBoard()]),
      craftRoute('again', {
        ...loadCraftComponent(async () => PipedAgain),
      }).withProviders(() => [provideBoard()]),
    ]);
    const config = app(pageRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toBeNever();
    const start = () => bootstrapCraft({ config });
    void start;
  });

  it('adds up with what the attributes need', () => {
    const _Both = craftComponent('Both', () =>
      div({ title: Label.text }).pipe(CraftFieldDirective(Board.nameField)),
    );
    expectTypeOf<NeedsOf<typeof _Both>>().toEqualTypeOf<'Board' | 'Label'>();
  });
});

describe('a bound field that needs nothing', () => {
  it('leaves the component without needs, and the element with its own', () => {
    const _Local = craftComponent('Local', function* () {
      const local = yield* state(
        'local',
        { name: '' },
        insertForm(insertSelectFormTree('name', insertNoopTypingAnchor)),
      );
      return div([
        input('name', {}).pipe(CraftFieldDirective(local.form.selectName())),
      ]);
    });
    const _Labelled = craftComponent('Labelled', function* () {
      const local = yield* state('local', '', insertForm());
      return div({ title: Label.text }).pipe(CraftFieldDirective(local.form));
    });
    expectTypeOf<NeedsOf<typeof _Local>>().toBeNever();
    expectTypeOf<NeedsOf<typeof _Labelled>>().toEqualTypeOf<'Label'>();
  });

  it('still refuses what is not a field', () => {
    // @ts-expect-error a text is not a field
    const text = () => CraftFieldDirective('name');
    // @ts-expect-error the selector returns no field
    const selector = () => CraftFieldDirective(Label.text);
    void [text, selector];
  });
});
