import { describe, expect, it } from 'vitest';
import type { Product } from '../src/api/types';
import { matchesSearch } from '../src/productSearch';

const mug: Product = {
  id: '1', slug: 'mug', name: 'Riverstone Mug', sellerId: 's', seller: 'Fieldwork Studio', price: 38, image: '', images: [], imageAlt: '',
  category: 'Ceramics', shortDescription: 'Holds a pint.', shortDescriptionFr: 'Contient une pinte.', description: 'A hand-thrown stoneware mug.', descriptionFr: 'Tasse en grès tournée à la main.', inventory: 3,
};

describe('product search', () => {
  it.each(['', '  ', 'mug', 'MUG', 'ceramic', 'fieldwork', 'stoneware', 'mug river', 'grès', 'gres', 'tournee', 'pint', 'pinte'])('finds the mug with "%s"', (search) => {
    expect(matchesSearch(mug, search)).toBe(true);
  });
  it.each(['candle', 'mug candle'])('does not find it with "%s"', (search) => {
    expect(matchesSearch(mug, search)).toBe(false);
  });
});
