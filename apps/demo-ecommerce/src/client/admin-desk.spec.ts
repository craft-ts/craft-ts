import { describe, expect, it } from 'vitest';
import { draftFromProduct, isDraftModified } from './admin-desk';
import type { Product } from '../shared/model';

const product: Product = {
  id: 'croissant',
  kind: 'simple',
  name: 'Croissant',
  description: 'Pur beurre.',
  categoryId: 'pastries',
  price: 1.4,
  stock: 12,
};

const emptyDraft = {
  isNew: true,
  id: '',
  kind: 'simple',
  name: '',
  description: '',
  emoji: '',
  categoryId: 'drinks',
  price: '',
  stock: '10',
  groups: [],
} as const;

describe('isDraftModified', () => {
  it('lets an untouched editor be discarded', () => {
    expect(
      isDraftModified(draftFromProduct(product), [product], 'drinks'),
    ).toBe(false);
    expect(isDraftModified(emptyDraft, [product], 'drinks')).toBe(false);
  });

  it('ignores the set-aside mark', () => {
    expect(
      isDraftModified(
        { ...draftFromProduct(product), setAside: false },
        [product],
        'drinks',
      ),
    ).toBe(false);
  });

  it('keeps anything typed', () => {
    expect(
      isDraftModified(
        { ...draftFromProduct(product), price: '1.6' },
        [product],
        'drinks',
      ),
    ).toBe(true);
    expect(
      isDraftModified({ ...emptyDraft, name: 'Kouign' }, [], 'drinks'),
    ).toBe(true);
  });

  it('keeps the draft of a product deleted meanwhile', () => {
    expect(isDraftModified(draftFromProduct(product), [], 'drinks')).toBe(true);
  });
});
