import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

/**
 * A rule that finds components by name is silent on one it does not know. Each
 * case here is refused on `craftComponent`, and has to stay refused, with the
 * same messages, once written with `craftGenericComponent`.
 */
const require = createRequire(import.meta.url);

interface Refused {
  readonly rule: string;
  readonly code: string;
  readonly messages: readonly string[];
  readonly filePath?: string;
  readonly options?: readonly unknown[];
}

const lint = ({ rule, code, filePath, options = [] }: Refused) =>
  new RuleLinter({
    plugins: {
      'craft-ts': { rules: { [rule]: require(`./${rule}.cjs`) } },
    },
    rules: { [`craft-ts/${rule}`]: ['error', ...options] },
  })
    .lintText(code, filePath)[0]
    .messages.map((message) => message.messageId);

const REFUSED: readonly Refused[] = [
  {
    rule: 'max-craft-component-lines',
    code: `
      import { craftGenericComponent } from '@craft-ts/component';

      export const Widget = craftGenericComponent('Widget', () => [
  // line 0
  // line 1
  // line 2
  // line 3
  // line 4
  // line 5
  // line 6
  // line 7
  // line 8
  // line 9
  // line 10
  // line 11
  // line 12
  // line 13
  // line 14
  // line 15
  // line 16
  // line 17
  // line 18
  // line 19
      ]);
    `,
    messages: ['tooManyLines'],
    filePath: 'input.ts',
    options: [{ max: 10 }],
  },
  {
    rule: 'max-craft-declarations-per-file',
    code: `
      import { craftGenericComponent, craftDirective } from '@craft-ts/component';
      import { craftService } from '@craft-ts/core';

      craftGenericComponent('ComponentOne', () => []);
      craftGenericComponent('ComponentTwo', () => []);
      craftGenericComponent('ComponentThree', () => []);
      craftDirective('DirectiveOne', {}, () => ({}), () => []);
      craftDirective('DirectiveTwo', {}, () => ({}), () => []);
      craftDirective('DirectiveThree', {}, () => ({}), () => []);
      craftService({ name: 'ServiceOne', scope: 'global' }, () => ({}));
      craftService({ name: 'ServiceTwo', scope: 'global' }, () => ({}));
      craftService({ name: 'ServiceThree', scope: 'global' }, () => ({}));
    `,
    messages: ['tooMany', 'tooMany', 'tooMany'],
    filePath: 'input.ts',
  },
  {
    rule: 'no-component-primitive-read',
    code: `
      import { craftGenericComponent, p } from '@craft-ts/component';
      import { query } from '@craft-ts/core';
      craftGenericComponent('Users', function* () {
        const users = yield* query('users', config);
        const status = yield* users.status();
        return p(status);
      });
    `,
    messages: ['readInBinding'],
  },
  {
    rule: 'no-component-service-binding',
    code: `
      import * as component from '@craft-ts/component';
      import { Service } from './service';

      component.craftGenericComponent('Demo', function* () {
        const service = yield* Service();
        return div(service);
      });
    `,
    messages: ['readAtUse'],
  },
  {
    rule: 'no-craft-component-return-type',
    code: `
      import { craftGenericComponent } from '@craft-ts/component';

      const ProductPage: ReturnType<typeof craftGenericComponent> = craftGenericComponent(
        'ProductPage', () => null,
      );
    `,
    messages: ['forbidden'],
  },
  {
    rule: 'no-craft-computed-in-component',
    code: `
      import * as component from '@craft-ts/component';
      import * as core from '@craft-ts/core';

      component.craftGenericComponent('Demo', () =>
        core.craftComputed('label', () => 'items'),
      );
    `,
    messages: ['moveToService'],
  },
  {
    rule: 'no-craft-service-component-same-file',
    code: `
      import { craftGenericComponent as createComponent } from '@craft-ts/component';
      import * as core from '@craft-ts/core';

      const service = core.craftService({ name: 'Service', scope: 'global' }, () => ({}));
      const component = createComponent('Component', () => []);
    `,
    messages: ['separateFiles', 'separateFiles'],
    filePath: 'input.ts',
  },
  {
    rule: 'no-craft-use-in-template',
    code: `
      import { craftUse as read } from '@craft-ts/core';
      declare function craftGenericComponent(...args: unknown[]): unknown;
      declare const value: () => string;

      craftGenericComponent('Demo', () => read(value()));
    `,
    messages: ['forbidden'],
  },
  {
    rule: 'no-dom-closest-in-template-handler',
    code: `
      import { craftGenericComponent } from '@craft-ts/core';

      declare function toolbarAction(...args: unknown[]): unknown;

      craftGenericComponent('Bar', () => toolbarAction({
        trigger: function* (event: Event) {
          (event.currentTarget as Element).closest('li');
        },
      }));
    `,
    messages: ['closest'],
  },
  {
    rule: 'no-ephemeral-template-form-state',
    code: `
      
  declare function craftGenericComponent(...args: unknown[]): unknown;
  declare function craftDirective(...args: unknown[]): unknown;
  declare function div(children?: unknown): unknown;
  declare function input(options?: object): unknown;
  declare function button(options?: object): unknown;
  declare function forNode(...args: unknown[]): unknown;


      craftGenericComponent('Demo', () => {
        const { title } = { title: 'x' };
        return div(title);
      });
    `,
    messages: ['useStatePattern'],
  },
  {
    rule: 'no-explicit-craft-template-return-type',
    code: `
      declare function craftGenericComponent(...args: unknown[]): unknown;
      declare function p(...args: unknown[]): unknown;

      craftGenericComponent('Outer', () => p({
        fallback: (): string => 'wrong',
      }));

      craftGenericComponent('Inner', (): string => 'wrong');
    `,
    messages: ['explicit', 'explicit'],
  },
  {
    rule: 'no-extracted-craft-component-parts',
    code: `
      import * as component from '@craft-ts/component';
      const template = () => [];

      component.craftGenericComponent('Demo', template);
    `,
    messages: ['template'],
  },
  {
    rule: 'no-heading-level-skip',
    code: `craftGenericComponent('Page', () => [h1('A'), h3('C')]);
import { h1, h3 } from '@craft-ts/component';
`,
    messages: ['skip'],
  },
  {
    rule: 'no-imperative-template-action-chain',
    code: `
      import { craftGenericComponent } from '@craft-ts/core';

      declare const createMutation: { mutate(value: string): Generator };
      declare const todosQuery: { call(value: string): Generator };
      declare const setTitle: (value: string) => Generator;
      declare function button(...args: unknown[]): unknown;

      craftGenericComponent('TodoPage', () => button({
        *click() {
          yield* createMutation.mutate('todo');
          yield* setTitle('');
          yield* todosQuery.call('all');
        },
      }));
    `,
    messages: ['chain'],
  },
  {
    rule: 'no-render-writes',
    code: `
      craftGenericComponent('Counter', function* () {
        const { count } = yield* CounterView();
        count.set(1);
        return p(() => {
          count.update(value => value + 1);
          return count();
        });
      });
    `,
    messages: ['renderWrite', 'renderWrite'],
  },
  {
    rule: 'no-reserved-component-input-name',
    code: `
      import { craftGenericComponent, span, type Input } from '@craft-ts/component';

      export const Field = craftGenericComponent(
        'Field',
        (inputs: {
          title: Input<string>;
          id: Input<string>;
          slot: Input<string>;
          'data-state': Input<string>;
          'aria-label': Input<string>;
          error: Input<string>;
          input: Input<string>;
          onClick: () => void;
          label: Input<string>;
        }) => span(inputs.label),
      );
    `,
    messages: [
      'reserved',
      'reserved',
      'reserved',
      'reserved',
      'reserved',
      'reserved',
      'reserved',
      'reserved',
    ],
  },
  {
    rule: 'no-sequential-primitive-actions',
    code: `import { craftService, craftMethod, craftExpose, state, query } from '@craft-ts/core';
      import { craftGenericComponent, button } from '@craft-ts/component';
      import { mutation as makeMutation } from '@craft-ts/core';
      const { TodoView } = craftService({ name: 'todoView', providedIn: 'global' }, function* () {
        yield* makeMutation('save', { method: (title: string) => title, loader: saveTitle });
        yield* state('draft', '', function* ({ set }) {
          yield* craftMethod('clear', () => set(''));
        });
      });
      function* submitTitle() {
        const view = yield* TodoView();
        yield* view.save.mutate('todo');
        yield* view.draft.clear();
      }
      craftGenericComponent('Todo', () => button({ click: submitTitle }, 'Save'));`,
    messages: ['writeAfterMutation'],
  },
  {
    rule: 'no-type-assertions-in-template',
    code: `
      declare function craftGenericComponent(...args: unknown[]): unknown;
      declare function p(...args: unknown[]): unknown;
      declare const value: unknown;

      craftGenericComponent('Demo', () => p(<string>value));
    `,
    messages: ['forbidden'],
  },
  {
    rule: 'prefer-craft-template-blocks',
    code: `
      const Demo = craftGenericComponent(
        'Demo',
        ({ value }) => div([value ? p('yes') : p('no')]),
      );
    `,
    messages: ['ternary'],
  },
  {
    rule: 'prefer-deep-yieldable-for-item',
    code: `
      declare function craftGenericComponent(...args: unknown[]): unknown;
      declare function forNode(...args: unknown[]): unknown;
      declare function div(...args: unknown[]): unknown;
      declare const catalog: { categories: unknown };

      craftGenericComponent('Catalog', () =>
        div(forNode(catalog.categories, {}, (category) =>
          forNode(category.products, {}, (product) => div([
            div(function* () { return (yield* product()).name; }),
            div(function* () { return (yield* product()).sku; }),
          ])),
        )),
      );
    `,
    messages: ['preferDeep'],
  },
  {
    rule: 'prefer-direct-yieldable-callback',
    code: `
      declare function craftGenericComponent(...args: unknown[]): unknown;
      declare function button(...args: unknown[]): unknown;
      declare const press: () => Generator<unknown, void, unknown>;

      craftGenericComponent('Demo', () =>
        button({ *click() {
          yield* press();
        } }),
      );
    `,
    messages: ['preferDirect'],
  },
  {
    rule: 'prefer-dot-notation-in-event-binding',
    code: `
      declare function craftGenericComponent(...args: unknown[]): unknown;
      declare function button(props: unknown): unknown;
      declare const CounterView: { addOne: () => void };

      craftGenericComponent('Counter', () =>
        button({ click: CounterView.addOne() }),
      );
    `,
    messages: ['preferDot'],
  },
  {
    rule: 'require-craft-computed-for-dynamic-template-lookup',
    code: `
      declare function craftGenericComponent(...args: unknown[]): unknown;
      declare function span(...args: unknown[]): unknown;
      declare const labels: Record<string, string>;

      craftGenericComponent(
        'Status',
        function* ({ status: resourceStatus }) { return span(labels[yield* resourceStatus()]); },
      );
    `,
    messages: ['moveToComputed'],
  },
  {
    rule: 'require-form-for-input-action',
    code: `
      import { button, craftGenericComponent, div, input } from '@craft-ts/component';

      craftGenericComponent('Demo', ({ query }) => div([
        input({ value: query }),
        button({ click: () => searchProcess.method({ query: query() }) }),
      ]));
    `,
    messages: ['requireForm'],
  },
  {
    rule: 'require-outlet-heading-section',
    code: `craftGenericComponent('Layout', () => headingSection([CraftRouterOutlet()]));`,
    messages: ['layoutHeading'],
  },
  {
    rule: 'require-primitive-derived-property',
    code: `import { craftGenericComponent, craftComputed, query } from '@craft-ts/core';

        const Demo = craftGenericComponent('Demo', function* () {
          const userQuery = yield* query('userQuery', {});
          const total = yield* craftComputed('total', () => userQuery.value()?.length ?? 0);
          return null;
        });
      `,
    messages: ['deriveOnPrimitive'],
    filePath: 'src/app/demo.ts',
  },
  {
    rule: 'require-settled-template-read',
    code: `
  import { craftGenericComponent as component, p, button, ifNode, forNode, pendingNode, asyncStateNode } from '@craft-ts/component';
  import { query as load, mutation, asyncProcess } from '@craft-ts/core';
  component('Example', function* () {
    const users = yield* load('users', {});
    const save = yield* mutation('save', {});
    const sync = yield* asyncProcess('sync', {});
    const internal = yield* users.value();
    return p(users.value);
  });
`,
    messages: ['rawResult'],
    filePath: 'feature.ts',
  },
  {
    rule: 'template-element-name-unique',
    code: `
      const name = 'save';
      const component = craftGenericComponent('Demo', () => button(name, {}, 'save'));
    
import { button } from '@craft-ts/component';
`,
    messages: ['literal'],
  },
  {
    rule: 'actions-only-from-gestures',
    code: `
      import { craftGenericComponent, callProps } from '@craft-ts/component';
      import { craftService, state } from '@craft-ts/core';
      const { View } = craftService({ name: 'view' }, function* () {
        const count = yield* state('count', 0);
      });
      const Table = craftGenericComponent('Table', <T,>(inputs) => {
        count.set(1);
        return div();
      }, callProps());
    `,
    messages: ['action'],
  },
  {
    rule: 'craft-component-name-match',
    code: `
      import { craftGenericComponent, callProps } from '@craft-ts/component';
      const Table = craftGenericComponent('Grid', <T,>(inputs) => div(), callProps());
    `,
    messages: ['mismatchedName'],
  },
  {
    rule: 'no-implicit-craft-state',
    code: `
      import { craftGenericComponent as table } from '@craft-ts/core';
      import { scan } from '@craft-ts/stream';
      const Table = table('Table', <T,>(inputs) => {
        const total = inputs.rows.pipe(scan(reduce, 0));
        return div(total);
      });
    `,
    messages: ['scan'],
  },
  {
    rule: 'require-direct-craft-component-template',
    code: `
      import { craftGenericComponent, callProps } from '@craft-ts/component';
      const Table = craftGenericComponent('Table', <T,>(inputs) => {
        return div();
      }, callProps());
    `,
    messages: ['direct'],
  },
  {
    rule: 'require-listener-cleanup',
    code: `
      import { craftGenericComponent, callProps } from '@craft-ts/component';
      const Table = craftGenericComponent('Table', <T,>(inputs) => {
        window.addEventListener('resize', onResize);
        return div();
      }, callProps());
    `,
    messages: ['notRemoved'],
  },
  {
    rule: 'require-primitive-context',
    code: `
      import { craftGenericComponent, callProps } from '@craft-ts/component';
      import { state } from '@craft-ts/core';
      const Table = craftGenericComponent('Table', function* <T>(inputs) {
        const count = yield* state('count', 0);
        return div(count);
      }, callProps());
      const orphan = state('orphan', 0);
    `,
    messages: ['primitiveContext'],
  },
  {
    rule: 'no-imported-state-actions',
    code: `
      import { craftGenericComponent, callProps } from '@craft-ts/component';
      import { CartView } from './cart-view';
      const Table = craftGenericComponent('Table', <T,>(inputs) =>
        button({ *click() { yield* CartView.items.add('one'); } }, 'Add'), callProps());
    `,
    messages: [],
  },
  {
    rule: 'require-fixed-component-provider-list',
    code: `
      import { craftGenericComponent, callProps } from '@craft-ts/component';
      const Table = craftGenericComponent('Table', <T,>(inputs) => div(), callProps(), {
        providers: (inputs) => (inputs.compact ? [provideCompact()] : []),
      });
    `,
    messages: ['fixedList'],
  },
];

describe('rules on a generic component', () => {
  it.each(REFUSED)('$rule refuses it', (refused) => {
    expect(lint(refused)).toEqual(refused.messages);
  });
});

describe('the providers option of a generic component', () => {
  it('counts as providing the service declared beside the component', () => {
    expect(
      lint({
        rule: 'no-craft-service-component-same-file',
        code: `
          import { craftGenericComponent, callProps } from '@craft-ts/component';
          import { craftService } from '@craft-ts/core';
          const { DemoView, provideDemoView } = craftService({ name: 'demoView', providedIn: 'toProvide' }, function* () {});
          const Table = craftGenericComponent('Table', <T,>(inputs) => div(), callProps(), {
            providers: () => [provideDemoView()],
          });
        `,
        messages: [],
      }),
    ).toEqual([]);
  });

  // The equivalence relation is shared by rules: it follows a method through
  // what a component returns, which is not a second call site.
  it('lets a method be followed through what the component returns', () => {
    expect(
      lint({
        rule: 'no-reused-primitive-method',
        code: `
          import { craftMethod, queryParams } from '@craft-ts/core';
          import { craftGenericComponent, callProps } from '@craft-ts/component';
          const pagination = queryParams('pagination', {}, function* ({ patch }) {
            yield* craftMethod('nextPage', () => patch({ page: 2 }));
          });
          craftGenericComponent('Table', <T,>(inputs) => ({ next: pagination.nextPage }), callProps());
          button({ click: pagination.nextPage });
        `,
        messages: [],
      }),
    ).toEqual([]);
  });

  it.each(['shared', '{ ...shared }', '{ providers: makeProviders }'])(
    'is refused when its list cannot be read: %s',
    (options) => {
      const rule = 'require-fixed-component-provider-list';
      expect(
        lint({
          rule,
          code: `
            import { craftGenericComponent, callProps } from '@craft-ts/component';
            craftGenericComponent('Table', <T,>(inputs) => div(), callProps(), ${options});
          `,
          messages: [],
        }),
      ).toEqual(['fixedList']);
    },
  );
});
