import { combinationKey, combinations, MAX_COMBINATIONS, MAX_OPTIONS, MAX_VALUES } from '../variants.js';
import { z } from 'zod';
import { CURRENCIES } from '../currency.js';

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

/** Asks for an emailed link to reset a password, in the language the person is reading the site in. */
export const passwordResetRequestSchema = z.object({
  email: emailSchema,
  language: z.enum(['en', 'fr']).optional(),
}).strict();

/** The code from the emailed link, and the new password, which follows the same rule as a new account's. */
/** The 6-digit code emailed to confirm an address. */
export const emailCodeSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code'),
}).strict();

export const passwordResetSchema = z.object({
  token: z.string().min(20).max(200),
  password: registerSchema.shape.password,
}).strict();

const contactNameSchema = z.string().trim().max(100);

export const createSellerSchema = z.object({
  displayName: z.string().trim().min(1).max(100),
  /** The person to contact about the storefront. */
  contactName: contactNameSchema.min(1),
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

const optionText = z.string().trim().min(1).max(40);
const productOptionSchema = z.object({
  name: z.string().trim().min(1).max(30),
  values: z.array(optionText).min(1).max(MAX_VALUES),
}).strict();
const productVariantInputSchema = z.object({
  values: z.array(optionText).min(1).max(MAX_OPTIONS),
  price: z.coerce.number().finite().min(0).max(1000000),
  inventory: z.coerce.number().int().min(0).max(1000000),
}).strict();
const lower = (text: string) => text.toLocaleLowerCase();
const hasRepeats = (texts: string[]) => new Set(texts.map(lower)).size !== texts.length;

/** A product has its main picture and up to this many more. */
export const MAX_EXTRA_IMAGES = 3;
const imageUrlSchema = z.string().trim().url().max(2048);

export const sellerProductSchema = z.object({
  name: z.string().trim().min(1).max(200),
  slug: slugSchema,
  shortDescription: z.string().trim().max(300).default(''),
  description: z.string().trim().max(5000).default(''),
  category: z.string().trim().min(1).max(100),
  price: z.coerce.number().finite().min(0).max(1000000),
  inventory: z.coerce.number().int().min(0).max(1000000),
  imageUrl: imageUrlSchema.optional().or(z.literal('')),
  /** Up to three more pictures after the main one. Empty boxes are left out. */
  extraImageUrls: z.array(imageUrlSchema.or(z.literal(''))).max(MAX_EXTRA_IMAGES).default([]),
  /** Optional. With options, there must be exactly one variant for every combination of their values. */
  options: z.array(productOptionSchema).max(MAX_OPTIONS).default([]),
  variants: z.array(productVariantInputSchema).max(MAX_COMBINATIONS).default([]),
}).strict().superRefine(({ options, variants }, context) => {
  const problem = (message: string) => context.addIssue({ code: 'custom', message, path: ['variants'] });
  if (hasRepeats(options.map(({ name }) => name))) problem('Each variant needs a different name');
  if (options.some(({ values }) => hasRepeats(values))) problem('A variant lists the same value twice');
  const expected = combinations(options);
  if (options.length === 0) {
    if (variants.length) problem('Variants need names and values');
    return;
  }
  if (expected.length > MAX_COMBINATIONS) return problem(`There can be at most ${MAX_COMBINATIONS} combinations`);
  const given = new Set(variants.map(({ values }) => combinationKey(values)));
  if (variants.length !== expected.length || given.size !== variants.length || expected.some((values) => !given.has(combinationKey(values)))) {
    problem('Give a price and stock for every combination');
  }
});

export const addCartItemSchema = z.object({
  productId: z.string().uuid(),
  /** Required for a product with variants. */
  variantId: z.string().uuid().optional(),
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
  /** One Stripe payment covers one currency: the cart's items in it. Needed when the cart has more than one. */
  currency: z.enum(CURRENCIES).optional(),
}).strict();

/** A percentage of a seller's product sales, to two decimal places, or null for the platform's default. */
export const sellerFeeSchema = z.object({
  feePercent: z.number().min(0).max(99.99).refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, 'Use at most two decimal places').nullable(),
}).strict();
/** Empty clears it. */
export const sellerContactSchema = z.object({ contactName: contactNameSchema }).strict();
export const sellerIdParamsSchema = z.object({ id: z.string().uuid() });

export const sellerCurrencySchema = z.object({ currency: z.enum(CURRENCIES) }).strict();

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
export type PasswordResetInput = z.infer<typeof passwordResetSchema>;
export type CreateSellerInput = z.infer<typeof createSellerSchema>;
export type ProductSearchInput = z.infer<typeof productSearchSchema>;
export type AddCartItemInput = z.infer<typeof addCartItemSchema>;
export type UpdateCartItemInput = z.infer<typeof updateCartItemSchema>;
export type CheckoutInput = z.infer<typeof checkoutSchema>;
export type SellerCurrencyInput = z.infer<typeof sellerCurrencySchema>;
export type SellerOnboardingInput = z.infer<typeof sellerOnboardingSchema>;
export type UpdateOrderInput = z.infer<typeof updateOrderSchema>;
