import { z } from 'zod';

const slugSchema = z.string().trim().min(2).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const emailSchema = z.string().trim().email().max(254).transform((value) => value.toLowerCase());

export const registerSchema = z.object({
  email: emailSchema,
  password: z.string().min(12).max(128),
  displayName: z.string().trim().min(1).max(100),
}).strict();

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
}).strict();

export const languageSchema = z.object({ language: z.enum(['en', 'fr']) }).strict();

export const createSellerSchema = z.object({
  displayName: z.string().trim().min(1).max(100),
  bio: z.string().trim().max(2000).default(''),
  storefrontSlug: slugSchema,
}).strict();

export const productSearchSchema = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.string().trim().max(100).optional(),
  sellerId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
}).strict();
export const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
}).strict();

export const productSlugParamsSchema = z.object({ slug: slugSchema });
export const productIdParamsSchema = z.object({ id: z.string().uuid() });

export const sellerProductSchema = z.object({
  name: z.string().trim().min(1).max(200),
  slug: slugSchema,
  description: z.string().trim().max(5000).default(''),
  category: z.string().trim().min(1).max(100),
  price: z.coerce.number().finite().min(0).max(1000000),
  inventory: z.coerce.number().int().min(0).max(1000000),
  imageUrl: z.string().trim().url().max(2048).optional().or(z.literal('')),
}).strict();

export const addCartItemSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.number().int().min(1).max(99),
}).strict();

export const updateCartItemSchema = z.object({
  quantity: z.number().int().min(1).max(99),
}).strict();

export const shippingAddressSchema = z.object({
  name: z.string().trim().min(1).max(100),
  line1: z.string().trim().min(1).max(200),
  line2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1).max(100),
  region: z.string().trim().min(1).max(100),
  postalCode: z.string().trim().min(1).max(20),
  country: z.string().trim().length(2).transform((value) => value.toUpperCase()),
}).strict();

export const checkoutSchema = z.object({
  cartId: z.string().uuid(),
  shippingAddress: shippingAddressSchema,
}).strict();

export const updateOrderSchema = z.object({
  status: z.enum(['processing', 'shipped', 'delivered']),
  trackingNumber: z.string().trim().max(100).optional(),
}).strict();

export const orderIdParamsSchema = z.object({ id: z.string().uuid() });
export const sellerOnboardingSchema = z.object({
  country: z.enum(['CA', 'US']).optional(),
}).strict();
export const emptyQuerySchema = z.object({}).strict();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type CreateSellerInput = z.infer<typeof createSellerSchema>;
export type ProductSearchInput = z.infer<typeof productSearchSchema>;
export type AddCartItemInput = z.infer<typeof addCartItemSchema>;
export type UpdateCartItemInput = z.infer<typeof updateCartItemSchema>;
export type CheckoutInput = z.infer<typeof checkoutSchema>;
export type SellerOnboardingInput = z.infer<typeof sellerOnboardingSchema>;
export type UpdateOrderInput = z.infer<typeof updateOrderSchema>;
