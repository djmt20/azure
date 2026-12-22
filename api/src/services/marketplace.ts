import { randomUUID } from 'node:crypto';
import type { Currency } from '../../../shared/currency.js';
import type { Cart, CartItem, Order, Product, Seller, User } from '../../../shared/types/entities.js';
import type { IDatabaseService } from './database.js';
import { resolveLine } from './variants.js';

export async function getOrCreateCart(database: IDatabaseService, userId: string): Promise<Cart> {
  const existing = await database.findOne<Cart>('carts', { userId });
  if (existing) return existing;
  const now = new Date().toISOString();
  return database.create<Cart>('carts', { id: randomUUID(), userId, createdAt: now, updatedAt: now });
}

export interface SellerDetails {
  sellerName: string;
  currency: Currency;
}

/** Looks up each seller once: their name, and the currency their prices are in. */
export function sellerDetails(database: IDatabaseService) {
  const known = new Map<string, Promise<SellerDetails>>();
  return (sellerId: string): Promise<SellerDetails> => {
    if (!known.has(sellerId)) {
      known.set(sellerId, database.findById<Seller>('sellers', sellerId).then((seller) => ({
        sellerName: seller?.displayName ?? 'Independent maker',
        currency: seller?.currency ?? 'usd',
      })));
    }
    return known.get(sellerId)!;
  };
}

export async function listCartItems(database: IDatabaseService, cartId: string) {
  const entries = await database.findAll<CartItem>('cartItems', { filter: { cartId } });
  // In the order they were added, so a line keeps its place when its quantity changes.
  entries.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  const items = [];
  const details = sellerDetails(database);
  for (const entry of entries) {
    const product = await database.findById<Product>('products', entry.productId);
    if (!product) continue;
    // A line whose variant was switched off is removed when the seller saves, but it may be read first.
    const line = await resolveLine(database, product, entry.variantId).catch(() => null);
    if (!line) continue;
    // The variant's price and stock stand in for the product's, so pages can use them as before.
    items.push({
      product: { ...product, price: line.price, inventory: line.inventory, ...await details(product.sellerId) },
      variantId: line.variantId,
      variantLabel: line.label,
      quantity: entry.quantity,
      lineTotal: line.price * entry.quantity,
    });
  }
  return items;
}

export async function findSellerForUser(database: IDatabaseService, user: User | { id: string }) {
  return database.findOne<Seller>('sellers', { userId: user.id });
}

export async function findSellerOrders(database: IDatabaseService, sellerId: string) {
  const orders = await database.findAll<Order>('orders', { filter: { sellerId }, orderBy: 'createdAt', orderDirection: 'desc' });
  return orders;
}
