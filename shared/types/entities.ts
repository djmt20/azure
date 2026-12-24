import type { Currency } from '../currency.js';

export type UserRole = 'shopper' | 'seller' | 'admin';
export type OrderStatus = 'pending' | 'processing' | 'shipped' | 'delivered' | 'cancelled';

/** The languages the website and its emails come in. */
export type Language = 'en' | 'fr';

export interface User {
  id: string;
  email: string;
  passwordHash: string;
  displayName: string;
  role: UserRole;
  sellerId?: string;
  /** Set by the website, for emails. */
  language?: Language;
  /** When they typed in a code emailed to this address. Sellers do before their store is created. */
  emailVerifiedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** An emailed 6-digit code. Only its hash is kept. */
export interface EmailVerification {
  id: string;
  userId: string;
  codeHash: string;
  /** Wrong codes typed while this one was the latest. */
  attempts: number;
  expiresAt: string;
  usedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicUser extends Omit<User, 'passwordHash'> {}

/** An emailed link to reset a password. Only a hash of its code is kept. */
export interface PasswordReset {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  /** When the link was used, or made useless by another link being used. */
  usedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminUser {
  id: string;
  email: string;
  passwordHash: string;
  displayName: string;
  language?: Language;
  createdAt: string;
  updatedAt: string;
}

export interface Seller {
  id: string;
  userId: string;
  displayName: string;
  /** The person to contact about the storefront. Empty for sellers who set up before it was asked for. */
  contactName?: string | null;
  bio: string;
  storefrontSlug: string;
  stripeAccountId?: string;
  /** What the seller's prices are in, and what buyers are charged in. */
  currency: Currency;
  /** The share of their product sales the marketplace keeps, set by an admin. Empty means the default. */
  feeRate?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  sellerId: string;
  stripeProductId?: string;
  slug: string;
  name: string;
  /** The long description, shown in the product page's Details tab. */
  description: string;
  /** Shown below the price on the product page. Empty when the seller has not written one. */
  shortDescription?: string;
  /** Translated by the API, like descriptionFr. */
  shortDescriptionFr?: string | null;
  /** Such as Size and Colour. Empty when the product has no variants. */
  optionNames?: string[];
  /** Translated by the API. Empty until then, or when there is no description. */
  descriptionFr?: string | null;
  category: string;
  price: number;
  inventory: number;
  /** The main picture: the one on cards, in the cart and in link previews. */
  imageUrl?: string;
  /** Up to three more pictures, shown after the main one on the product page. */
  extraImageUrls?: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/** One combination of a product's option values, with its own price and stock. */
export interface ProductVariant {
  id: string;
  productId: string;
  /** One value for each of the product's option names, in the same order. */
  optionValues: string[];
  price: number;
  inventory: number;
  position: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Cart {
  id: string;
  userId: string;
  createdAt: string;
  updatedAt: string;
}

export interface CartItem {
  id: string;
  cartId: string;
  productId: string;
  variantId?: string | null;
  quantity: number;
  createdAt: string;
  updatedAt: string;
}

export interface ShippingAddress {
  name: string;
  line1: string;
  line2?: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
}

export interface Order {
  id: string;
  userId: string;
  sellerId: string;
  status: OrderStatus;
  paymentStatus: 'pending' | 'paid' | 'failed' | 'refunding' | 'refunded' | 'refund_failed';
  shippingAddress: ShippingAddress;
  total: number;
  /** The currency of its total and refund, which the buyer was charged in. */
  currency: Currency;
  checkoutSessionId?: string;
  stripePaymentIntentId?: string;
  stripeTransferId?: string;
  payoutStatus: 'pending' | 'transferred' | 'not_required' | 'reversed';
  /** Set while the seller's refund request waits for an admin, and kept once it is approved. */
  refundRequestedAt?: string;
  stripeRefundId?: string;
  /** What the buyer got back, including shipping and tax. */
  refundedTotal?: number;
  trackingNumber?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrderItem {
  id: string;
  orderId: string;
  productId: string;
  productName: string;
  variantId?: string | null;
  /** Such as "Size: M, Colour: Red", as the buyer saw it. */
  variantLabel?: string | null;
  unitPrice: number;
  quantity: number;
}
