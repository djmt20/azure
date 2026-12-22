import { describe, expect, it } from 'vitest';
import type { Cart, Product } from '../src/api/types';
import { byCurrency } from '../src/shipping';

const item = (sellerId: string, currency: 'usd' | 'cad', price: number, quantity = 1): Cart['items'][number] => ({
  product: { id: `${sellerId}-${price}`, sellerId, seller: sellerId, price, currency } as Product,
  quantity,
  lineTotal: price * quantity,
});

describe('a cart in two currencies', () => {
  it('has totals for each, in the order items were added, with shipping in the seller’s currency', () => {
    const groups = byCurrency([item('a', 'cad', 20), item('b', 'usd', 30, 2), item('a', 'cad', 5)]);
    expect(groups.map(({ currency, subtotal, total, items }) => [currency, subtotal, total, items.length])).toEqual([
      ['cad', 25, 31, 2],
      ['usd', 60, 60, 1],
    ]);
    expect(groups[0].shipping).toEqual([{ sellerId: 'a', seller: 'a', currency: 'cad', cost: 6 }]);
    expect(groups[1].shipping).toEqual([{ sellerId: 'b', seller: 'b', currency: 'usd', cost: 0 }]);
  });

  it('is one group when everything is in one currency, and none when empty', () => {
    expect(byCurrency([item('a', 'usd', 10), item('b', 'usd', 10)]).map(({ currency, total }) => [currency, total])).toEqual([['usd', 32]]);
    expect(byCurrency([])).toEqual([]);
  });
});
