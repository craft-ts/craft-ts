import {
  craftComponent,
  heading,
  headingSection,
  p,
  section,
  span,
} from '@craft-ts/component';
import {
  craftMethod,
  craftService,
  state,
  withProviders,
} from '@craft-ts/core';
import { componentUi } from './component-demos.style';
import { DataTable } from './generic-data-table';

interface Person {
  readonly id: string;
  readonly name: string;
  readonly role: string;
}

interface Product {
  readonly id: string;
  readonly name: string;
  readonly price: number;
}

const PEOPLE: readonly Person[] = [
  { id: 'ada', name: 'Ada', role: 'Mathematician' },
  { id: 'grace', name: 'Grace', role: 'Rear admiral' },
];

const PRODUCTS: readonly Product[] = [
  { id: 'loom', name: 'Loom', price: 120 },
  { id: 'card', name: 'Punched card', price: 2 },
];

const { GenericTableDemoView, provideGenericTableDemoView } = craftService(
  { name: 'GenericTableDemoView', providedIn: 'toProvide' },
  function* () {
    yield* state('people', PEOPLE);
    yield* state('products', PRODUCTS);
    yield* state('role', 'nobody yet', function* ({ set }) {
      yield* craftMethod('pick', (person: Person) => set(person.role));
    });
    yield* state('price', 0, function* ({ set }) {
      yield* craftMethod('pick', (product: Product) => set(product.price));
    });
  },
);

export const genericTableDemo = craftComponent('genericTableDemo', () =>
  section({ class: componentUi.list }, [
    heading('craftGenericComponent: one table, two row types'),
    p(
      'Both tables are the same component. Each call infers its own row type, so picking a row hands back a person or a product.',
    ),
    p([
      'Picked role: ',
      span({ 'data-testid': 'picked-role' }, GenericTableDemoView.role),
    ]),
    p([
      'Picked price: ',
      span({ 'data-testid': 'picked-price' }, GenericTableDemoView.price),
    ]),
    headingSection([
      DataTable({
        'data-table': 'people',
        tableTitle: function* () {
          return 'People';
        },
        rows: GenericTableDemoView.people,
        picked: function* (person: Person) {
          const view = yield* GenericTableDemoView();
          yield* view.role.pick(person);
        },
      }),
      DataTable({
        'data-table': 'products',
        tableTitle: function* () {
          return 'Products';
        },
        rows: GenericTableDemoView.products,
        picked: function* (product: Product) {
          const view = yield* GenericTableDemoView();
          yield* view.price.pick(product);
        },
      }),
    ]),
  ]),
).pipe(withProviders(() => [provideGenericTableDemoView()]));
