import { describe, expect, it } from 'vitest';
import { CATALOG_PAGE_SIZE, catalogPageOf } from './catalog-page.ts';
import type { Product } from './model.ts';

const category = { id: 'coffee', name: 'Café', description: '' };
const coffee = (index: number, stock: number): Product => ({
  kind: 'simple',
  id: `coffee-${index}`,
  name: `Café ${index}`,
  description: '',
  categoryId: category.id,
  price: 2,
  stock,
});

describe('catalogPageOf', () => {
  it('moves the sold-out products to the last page before cutting', () => {
    const products = [
      coffee(0, 0),
      ...Array.from({ length: CATALOG_PAGE_SIZE }, (_, index) =>
        coffee(index + 1, 3),
      ),
    ];
    const request = { query: '', category: 'all' };
    const first = catalogPageOf(
      { categories: [category], products },
      { ...request, page: 1 },
    );
    const last = catalogPageOf(
      { categories: [category], products },
      { ...request, page: 2 },
    );
    expect(first.items.map(({ id }) => id)).not.toContain('coffee-0');
    expect(last.items.map(({ id }) => id)).toEqual(['coffee-0']);
  });

  it('serves the first page for a number that is not one', () => {
    const found = catalogPageOf(
      { categories: [category], products: [coffee(1, 1)] },
      { query: '  CAFÉ ', category: 'coffee', page: Number.NaN },
    );
    expect(found).toMatchObject({ page: 1, pageCount: 1, total: 1 });
  });
});
