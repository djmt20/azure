import { randomUUID } from 'node:crypto';
import type { Cart, CartItem, Order, Product, Seller, User } from '../../../shared/types/entities.js';
import type { IDatabaseService } from './database.js';

export async function getOrCreateCart(database: IDatabaseService, userId: string): Promise<Cart> {
  const existing = await database.findOne<Cart>('carts', { userId });
  if (existing) return existing;
  const now = new Date().toISOString();
  return database.create<Cart>('carts', { id: randomUUID(), userId, createdAt: now, updatedAt: now });
}

export async function listCartItems(database: IDatabaseService, cartId: string) {
  const entries = await database.findAll<CartItem>('cartItems', { filter: { cartId } });
  const items = [];
  for (const entry of entries) {
    const product = await database.findById<Product>('products', entry.productId);
    if (product) items.push({ product, quantity: entry.quantity, lineTotal: product.price * entry.quantity });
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
