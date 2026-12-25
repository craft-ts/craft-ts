# Collections

`insertEntities` generates typed collection methods — add, remove, update,
upsert — directly on a primitive holding an array of entities, including arrays
nested inside an object.

**Use it when** a state, query or queryParams holds a list you mutate by id.
**Not when** the list is read-only, or when the operation concerns one nested
branch rather than the collection — that is
[`insertSelect`](/guide/state/select).

## Import

```typescript
import { insertEntities } from '@craft-ts/core';
import {
  addOne,
  addMany,
  removeMany,
  setOne,
  setMany,
  setAll,
  updateOne,
  updateMany,
  upsertOne,
  upsertMany,
  removeAll,
} from '@craft-ts/core';
```

## Overview

`insertEntities` bridges entity utility functions with reactive primitives by:

- **Adding methods** - Automatically generates typed methods from entity utilities
- **Path support** - Works with nested properties using dot notation
- **Custom identifiers** - Supports custom ID selectors beyond default `id` property
- **Parallel queries** - Enables entity manipulation in query instances with `select` parameter
- **Type inference** - Full TypeScript support with automatic method name generation

::: warning
This API currently promotes state imperative change. I am planning to improve this in the future, in order to keep state as much as I can declarative.
:::

## Entity Utilities

The following entity utility functions can be used with `insertEntities`:

| Utility      | Description                               |
| ------------ | ----------------------------------------- |
| `addOne`     | Adds a single entity to the end           |
| `addMany`    | Adds multiple entities to the end         |
| `setOne`     | Replaces or adds an entity by ID          |
| `setMany`    | Replaces or adds multiple entities by ID  |
| `setAll`     | Replaces the entire collection            |
| `updateOne`  | Partially updates an entity by ID         |
| `updateMany` | Partially updates multiple entities by ID |
| `upsertOne`  | Updates if exists, otherwise adds         |
| `upsertMany` | Updates multiple if exist, otherwise adds |
| `removeOne`  | Removes a single entity by ID             |
| `removeMany` | Removes multiple entities by ID           |
| `removeAll`  | Clears the entire collection              |

::: warning Types of `removeOne`, `updateOne` and `updateMany`
The generated `removeOne`, `updateOne` and `updateMany` methods run, but their
TypeScript signature currently rejects their `id`, `update` and `updates`
payloads. Until this is fixed, remove with `removeMany({ ids })` and replace an
entity with `setOne({ entity })`.
:::

## Signature

```typescript
function insertEntities<State, K, EntityHelperFns, Path>(config: {
  methods: EntityHelperFns;
  identifier?: IdSelector<Entity, K>;
  path?: Path; // For nested arrays in objects
}): Insertion;
```

## Parameters

### `methods`

Array of entity utility functions to expose as methods on the state/query.

### `identifier` (optional)

Custom function to extract the unique identifier from entities. Defaults to:

- For objects with `id` property: `(entity) => entity.id`
- For primitives (string/number): `(entity) => entity`

### `path` (optional)

Dot-notation path to a nested array property. When provided, method names are prefixed with the camelCase path.

**Example:** `path: 'catalog.products'` → methods like `catalogProductsAddOne()`

## Method Naming

- **Without path**: Method names match utility function names (e.g., `addOne`, `removeMany`)
- **With path**: Method names are prefixed with camelCase path (e.g., `productsAddOne`, `catalogProductsRemoveMany`)

## The common case

```typescript
import {
  state,
  insertEntities,
  addOne,
  addMany,
  removeMany,
} from '@craft-ts/core';

const tags = yield* state(
  'tags',
  [] as string[],
  insertEntities({
    methods: [addOne, addMany, removeMany],
  }),
);

// Add single tag
tags.addOne({ entity: 'typescript' });
console.log(yield* tags()); // ['typescript']

// Add multiple tags
tags.addMany({ newEntities: ['craft', 'signals'] });
console.log(yield* tags()); // ['typescript', 'craft', 'signals']

// Remove tag
tags.removeMany({ ids: ['typescript'] });
console.log(yield* tags()); // ['craft', 'signals']
```

::: details More examples — nested paths, queries, CRUD, URL state

#### Managing objects with default ID

```typescript
import {
  state,
  insertEntities,
  addOne,
  setOne,
  removeMany,
} from '@craft-ts/core';

interface Product {
  id: string;
  name: string;
  price: number;
}

const products = yield* state(
  'products',
  [] as Product[],
  insertEntities({
    methods: [addOne, setOne, removeMany],
  }),
);

// Add product
products.addOne({
  entity: { id: '1', name: 'Laptop', price: 999 },
});

// Replace or update product
products.setOne({
  entity: { id: '1', name: 'Laptop Pro', price: 1299 },
});

console.log(yield* products()); // [{ id: '1', name: 'Laptop Pro', price: 1299 }]

// Remove product
products.removeMany({ ids: ['1'] });
console.log(yield* products()); // []
```

#### Using custom identifier

```typescript
import { state, insertEntities, setOne, removeMany } from '@craft-ts/core';

interface User {
  uuid: string;
  name: string;
  email: string;
}

const users = yield* state(
  'users',
  [] as User[],
  insertEntities({
    methods: [setOne, removeMany],
    identifier: (user) => user.uuid,
  }),
);

users.setOne({
  entity: { uuid: 'abc-123', name: 'Alice', email: 'alice@example.com' },
});

users.setOne({
  entity: { uuid: 'abc-123', name: 'Alice Smith', email: 'alice@example.com' },
});

console.log(yield* users());
// [{ uuid: 'abc-123', name: 'Alice Smith', email: 'alice@example.com' }]

users.removeMany({ ids: ['abc-123'] });
console.log(yield* users()); // []
```

#### Working with nested arrays using path

```typescript
import { state, insertEntities, addMany, removeMany } from '@craft-ts/core';

interface Catalog {
  total: number;
  products: Array<{ id: string; name: string }>;
}

const catalog = yield* state(
  'catalog',
  {
    total: 0,
    products: [],
  } as Catalog,
  insertEntities({
    methods: [addMany, removeMany],
    path: 'products',
  }),
);

// Methods are prefixed with "products"
catalog.productsAddMany({
  newEntities: [
    { id: '1', name: 'Item 1' },
    { id: '2', name: 'Item 2' },
  ],
});

console.log(yield* catalog());
// { total: 0, products: [{ id: '1', name: 'Item 1' }, { id: '2', name: 'Item 2' }] }

catalog.productsRemoveMany({ ids: ['1'] });
console.log(yield* catalog());
// { total: 0, products: [{ id: '2', name: 'Item 2' }] }
```

#### Deep nested path with dot notation

```typescript
import { state, insertEntities, addMany } from '@craft-ts/core';

interface State {
  catalog: {
    featured: {
      products: Array<{ id: string; name: string }>;
    };
  };
}

const store = yield* state(
  'store',
  {
    catalog: {
      featured: {
        products: [],
      },
    },
  } as State,
  insertEntities({
    methods: [addMany],
    path: 'catalog.featured.products',
  }),
);

// Method is prefixed with camelCase: catalogFeaturedProducts
store.catalogFeaturedProductsAddMany({
  newEntities: [{ id: '1', name: 'Featured Item' }],
});

console.log((yield* store()).catalog.featured.products);
// [{ id: '1', name: 'Featured Item' }]
```

#### Using with query primitive

```typescript
import {
  CraftHttpClient,
  addMany,
  insertEntities,
  query,
  removeMany,
} from '@craft-ts/core';

interface Product {
  id: string;
  name: string;
}

const productsQuery = yield* query(
  'productsQuery',
  {
    params: () => 'all',
    loader: function* () {
      return yield* CraftHttpClient.get(({ response }) => ({
        url: '/api/products',
        success: response<Product[]>(),
      }));
    },
  },
  insertEntities({
    methods: [addMany, removeMany],
  }),
);

// The query loads by itself; once it has, manipulate the cached data.

// Add optimistic product
productsQuery.addMany({
  newEntities: [{ id: 'temp-1', name: 'New Product' }],
});

// Remove product from cache
productsQuery.removeMany({ ids: ['temp-1'] });
```

#### Working with parallel queries

```typescript
import { CraftHttpClient, addOne, insertEntities, query } from '@craft-ts/core';

type Post = { id: string; title: string };

const userQuery = yield* query(
  'userQuery',
  {
    params: () => 'userId',
    identifier: (params) => params, // Track multiple query instances
    loader: function* ({ params }) {
      return yield* CraftHttpClient.get(({ response }) => ({
        url: `/api/users/${params}/posts`,
        success: response<Post[]>(),
      }));
    },
  },
  insertEntities({
    methods: [addOne],
  }),
);

// Manipulate specific query instance with select parameter
userQuery.addOne({
  select: 'user-123', // Target specific query instance
  entity: { id: 'post-1', title: 'New Post' },
});
```

#### Update operations

At runtime only for now: see the warning on their types above.

```typescript
import { state, insertEntities, updateOne, updateMany } from '@craft-ts/core';

interface Todo {
  id: string;
  title: string;
  completed: boolean;
}

const todos = yield* state(
  'todos',
  [
    { id: '1', title: 'Learn Craft', completed: false },
    { id: '2', title: 'Build app', completed: false },
  ] as Todo[],
  insertEntities({
    methods: [updateOne, updateMany],
  }),
);

// Update single todo
todos.updateOne({
  update: {
    id: '1',
    changes: { completed: true },
  },
});

console.log((yield* todos())[0]?.completed); // true

// Update multiple todos
todos.updateMany({
  updates: [
    { id: '1', changes: { title: 'Learn Craft Signals' } },
    { id: '2', changes: { completed: true } },
  ],
});
```

#### Upsert operations

```typescript
import { state, insertEntities, upsertOne, upsertMany } from '@craft-ts/core';

interface Settings {
  key: string;
  value: string;
}

const settings = yield* state(
  'settings',
  [{ key: 'theme', value: 'dark' }] as Settings[],
  insertEntities({
    methods: [upsertOne, upsertMany],
    identifier: (setting) => setting.key,
  }),
);

// Updates existing or adds new
settings.upsertOne({
  entity: { key: 'theme', value: 'light' },
});

console.log(yield* settings());
// [{ key: 'theme', value: 'light' }]

settings.upsertMany({
  newEntities: [
    { key: 'theme', value: 'auto' },
    { key: 'language', value: 'en' },
  ],
});

console.log(yield* settings());
// [
//   { key: 'theme', value: 'auto' },
//   { key: 'language', value: 'en' }
// ]
```

#### Complete CRUD example

```typescript
import {
  state,
  insertEntities,
  addOne,
  setOne,
  removeMany,
  setAll,
} from '@craft-ts/core';

interface Task {
  id: string;
  title: string;
  completed: boolean;
  priority: 'low' | 'medium' | 'high';
}

const tasks = yield* state(
  'tasks',
  [] as Task[],
  insertEntities({
    methods: [addOne, setOne, removeMany, setAll],
  }),
);

// Create
tasks.addOne({
  entity: {
    id: '1',
    title: 'Review code',
    completed: false,
    priority: 'high',
  },
});

// Read - `yield* tasks()` gives the array

// Update or replace
tasks.setOne({
  entity: {
    id: '1',
    title: 'Review and merge code',
    completed: true,
    priority: 'high',
  },
});

// Delete
tasks.removeMany({ ids: ['1'] });

// Replace all
tasks.setAll({
  newEntities: [
    { id: '2', title: 'New task', completed: false, priority: 'medium' },
  ],
});
```

#### Using with queryParams

```typescript
import {
  addOne,
  insertEntities,
  queryParamCodec,
  queryParams,
  removeMany,
} from '@craft-ts/core';

const filters = yield* queryParams(
  'filters',
  {
    state: {
      selectedIds: {
        fallbackValue: [] as string[],
        codec: queryParamCodec.arrayOf(queryParamCodec.string()),
      },
    },
  },
  insertEntities({
    methods: [addOne, removeMany],
    path: 'selectedIds',
  }),
);

// Methods update queryParams state and URL
filters.selectedIdsAddOne({ entity: 'item-1' });
// URL: ?selectedIds=item-1

filters.selectedIdsAddOne({ entity: 'item-2' });
// URL: ?selectedIds=item-1,item-2

filters.selectedIdsRemoveMany({ ids: ['item-1'] });
// URL: ?selectedIds=item-2
```

:::

## Pitfalls

**Declaring every utility "just in case".** `methods` decides the generated API;
listing all twelve gives every consumer twelve methods to ignore. List what you
use.

**Picking the wrong operation.** `add` appends blindly, `set` replaces by id,
`upsert` does whichever applies. Choosing `addOne` where you meant `upsertOne`
produces duplicates that only show up with real data.

**Mutating the array directly.** The generated methods are immutable updates;
bypassing them breaks change detection.

**Deep `path` values.** If the path is getting long, the state shape is probably
the problem — consider flattening it.

## Type Safety

`insertEntities` provides full type inference:

```typescript
interface Product {
  id: string;
  name: string;
  price: number;
}

const products = yield* state(
  'products',
  [] as Product[],
  insertEntities({
    methods: [addOne, removeMany],
  }),
);

// ✅ TypeScript knows entity must be Product
products.addOne({ entity: { id: '1', name: 'Item', price: 100 } });

// ❌ TypeScript error - missing required properties
products.addOne({ entity: { id: '1' } });

// ✅ TypeScript knows ids is a list of identifiers
products.removeMany({ ids: ['1'] });

// ❌ TypeScript error - an identifier is a string or a number
products.removeMany({ ids: [{ id: '1' }] });
```

## See Also

- [Collection utilities](/guide/state/collections-utils) — the underlying functions
- [Selecting a sub-state](/guide/state/select) — for one branch rather than the list
- [Insertions](/guide/concepts/insertions)
