import { describe, expect, it } from 'vitest';
import type { Product, SellerProductInput } from '../src/api/types';
import { variantInput, variantRowsFor } from '../src/components/VariantEditor';
import { en } from '../src/i18n/en';
import { combinations, findVariant, firstChoice, priceRange, productPath, quantityChoices, requestedQuantity } from '../src/variants';
import { combinations as sharedCombinations } from '../../shared/variants';

const suit = {
  price: 40, inventory: 3,
  options: [{ name: 'Size', values: ['S', 'M'] }, { name: 'Colour', values: ['Red', 'Blue'] }],
  variants: [
    { id: 'a', values: ['S', 'Red'], price: 40, inventory: 0 },
    { id: 'b', values: ['S', 'Blue'], price: 40, inventory: 2 },
    { id: 'c', values: ['M', 'Red'], price: 45, inventory: 1 },
    { id: 'd', values: ['M', 'Blue'], price: 45, inventory: 0 },
  ],
} as Product;
const form = { price: 12 } as SellerProductInput;

describe('product variants on the website', () => {
  it('lists combinations in the same order as the API', () => {
    expect(combinations(suit.options)).toEqual(sharedCombinations(suit.options));
    expect(combinations(suit.options).map((values) => values.join('/'))).toEqual(['S/Red', 'S/Blue', 'M/Red', 'M/Blue']);
  });

  it('starts on the first combination in stock and shows the price range', () => {
    expect(firstChoice(suit)).toEqual(['S', 'Blue']);
    expect(findVariant(suit, ['M', 'Red'])?.id).toBe('c');
    expect(priceRange(suit)).toEqual([40, 45]);
    expect(priceRange({ price: 9, variants: [] } as unknown as Product)).toEqual([9, 9]);
  });

  it('starts on the variant a cart or checkout link names, even when sold out', () => {
    expect(productPath('suit', 'c')).toBe('/products/suit?variant=c');
    expect(productPath('suit')).toBe('/products/suit');
    expect(productPath('suit', 'c', 4)).toBe('/products/suit?variant=c&quantity=4');
    expect(productPath('mug', undefined, 2)).toBe('/products/mug?quantity=2');
    expect(productPath('mug', undefined, 1)).toBe('/products/mug');
  });

  it('carries the quantity over, kept to what a cart line allows', () => {
    expect([requestedQuantity('4'), requestedQuantity(null), requestedQuantity('0'), requestedQuantity('2.5'), requestedQuantity('x'), requestedQuantity('500')]).toEqual([4, 1, 1, 1, 1, 99]);
    expect(quantityChoices(1)).toEqual([1, 2, 3]);
    expect(quantityChoices(5)).toEqual([1, 2, 3, 4, 5]);
    expect(firstChoice(suit, 'c')).toEqual(['M', 'Red']);
    expect(firstChoice(suit, 'a')).toEqual(['S', 'Red']);
    expect(firstChoice(suit, 'gone')).toEqual(['S', 'Blue']);
    expect(firstChoice(suit, null)).toEqual(['S', 'Blue']);
  });

  it('turns what the seller typed into variants, keeping known prices and starting new ones at the product price', () => {
    const { rows, cells } = variantRowsFor(suit);
    expect(rows).toEqual([{ name: 'Size', values: 'S, M' }, { name: 'Colour', values: 'Red, Blue' }]);
    const result = variantInput([{ name: ' Size ', values: 'S, M,, L' }, rows[1]], cells, form, en);
    expect(result).toMatchObject({ options: [{ name: 'Size', values: ['S', 'M', 'L'] }, { name: 'Colour', values: ['Red', 'Blue'] }] });
    expect('variants' in result && result.variants?.map(({ values, price, inventory }) => `${values.join('/')} ${price} ${inventory}`))
      .toEqual(['S/Red 40 0', 'S/Blue 40 2', 'M/Red 45 1', 'M/Blue 45 0', 'L/Red 12 0', 'L/Blue 12 0']);
    expect(variantInput([{ name: '', values: '' }], {}, form, en)).toEqual({ options: [], variants: [] });
  });

  it('explains what the seller must fix', () => {
    expect(variantInput([{ name: 'Size', values: ' , ' }], {}, form, en)).toEqual({ problem: en.seller.variantIncomplete });
    expect(variantInput([{ name: '', values: 'S' }], {}, form, en)).toEqual({ problem: en.seller.variantIncomplete });
    expect(variantInput([{ name: 'Size', values: 'S' }, { name: 'size', values: 'M' }], {}, form, en)).toEqual({ problem: en.seller.variantRepeated });
    expect(variantInput([{ name: 'Size', values: 'S, s' }], {}, form, en)).toEqual({ problem: en.seller.variantRepeated });
    const many = Array.from({ length: 11 }, (_, index) => `v${index}`).join(',');
    expect(variantInput([{ name: 'A', values: many }, { name: 'B', values: many }], {}, form, en)).toEqual({ problem: en.seller.tooManyCombinations(121, 100) });
  });
});
