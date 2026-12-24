import { describe, expect, it } from 'vitest';
import { createSellerSchema, productSearchSchema, registerSchema, updateCartItemSchema } from '../../shared/schemas/validation.js';

describe('shared request schemas', () => {
  it('normalizes email and applies seller defaults', () => {
    expect(registerSchema.parse({
      email: 'SHOPPER@EXAMPLE.TEST',
      password: 'a-strong-password-123',
      displayName: 'Shopper',
    }).email).toBe('shopper@example.test');
    expect(createSellerSchema.parse({
      displayName: 'Maker',
      contactName: 'Ana Ruiz',
      storefrontSlug: 'north-shore',
    }).bio).toBe('');
    // Sellers give the person to contact when they set up their store.
    expect(createSellerSchema.safeParse({ displayName: 'Maker', storefrontSlug: 'north-shore' }).success).toBe(false);
    expect(createSellerSchema.safeParse({ displayName: 'Maker', contactName: '   ', storefrontSlug: 'north-shore' }).success).toBe(false);
  });

  it('rejects weak passwords and bounds product pagination', () => {
    expect(registerSchema.safeParse({
      email: 'shopper@example.test',
      password: 'short',
      displayName: 'Shopper',
    }).success).toBe(false);
    expect(productSearchSchema.safeParse({ limit: '1000' }).success).toBe(false);
    expect(productSearchSchema.parse({}).limit).toBe(20);
  });

  it('accepts cart quantities from 1 to 99 only', () => {
    expect(updateCartItemSchema.parse({ quantity: 3 }).quantity).toBe(3);
    expect(updateCartItemSchema.safeParse({ quantity: 0 }).success).toBe(false);
    expect(updateCartItemSchema.safeParse({ quantity: 100 }).success).toBe(false);
  });
});
