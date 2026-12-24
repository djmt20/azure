import type { Currency, OrderStatus, ProductOption, UserRole } from '@marketplace/shared';

export type { Currency, OrderStatus, ProductOption, UserRole };

/** One combination of a product's option values, such as M and Red, with its own price and stock. */
export interface ProductVariant {
  id: string;
  values: string[];
  price: number;
  inventory: number;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  sellerId: string;
  seller: string;
  price: number;
  /** The seller's: what the price is in, and what the buyer is charged in. */
  currency: Currency;
  /** The main picture. */
  image: string;
  /** Every picture, the main one first. Empty when there is none. */
  images: string[];
  imageAlt: string;
  category: string;
  /** Shown below the price. Empty when the seller has not written one. */
  shortDescription: string;
  shortDescriptionFr?: string;
  /** The long description, shown in the Details tab. */
  description: string;
  descriptionFr?: string;
  /** With variants, the lowest price and the total stock. */
  inventory: number;
  options: ProductOption[];
  variants: ProductVariant[];
}

/** A seller as an admin sees them: the account that owns the storefront. */
export interface AdminSeller {
  id: string;
  name: string;
  email: string;
  storefront: string;
  storefrontSlug: string;
  /** The person to contact about the storefront; null when no one has given it. */
  contactName: string | null;
  /** The share of their product sales the marketplace keeps, such as 0.085. Null means the default. */
  feeRate: number | null;
  createdAt: string;
}

export interface SellerProductInput {
  name: string;
  slug: string;
  shortDescription: string;
  description: string;
  category: string;
  price: number;
  inventory: number;
  imageUrl: string;
  /** Up to three more pictures after the main one. */
  extraImageUrls: string[];
  options: ProductOption[];
  variants: Array<Omit<ProductVariant, 'id'>>;
}

export interface CartItem {
  /** With a variant, its price and stock replace the product's. */
  product: Product;
  variantId?: string;
  /** Such as "Size: M, Colour: Red". */
  variantLabel?: string;
  quantity: number;
  lineTotal: number;
}

export interface Cart {
  id: string;
  items: CartItem[];
  total: number;
}

export interface MarketplaceUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  sellerId?: string;
}

export type OrderLabel = 'Preparing' | 'Shipped' | 'Delivered' | 'Cancelled' | 'Refund requested' | 'Refund pending' | 'Refund rejected' | 'Refunded';

export interface ShopperOrder {
  id: string;
  /** When it was placed, as an ISO timestamp. */
  date: string;
  items: string;
  total: number;
  currency: Currency;
  refundedTotal?: number;
  status: OrderLabel;
}

export interface SellerOrder {
  id: string;
  buyer: string;
  seller: string;
  total: number;
  currency: Currency;
  product: string;
  status: OrderLabel;
  refundedTotal?: number;
}

export interface SellerDashboardData {
  storefront: string;
  /** The seller's own currency; an admin, who sees every seller, has none. */
  currency?: Currency;
  /** The person to contact about the storefront; null when no one has given it. */
  contactName?: string | null;
  /** Paid orders, added up in each currency they were paid in. */
  grossSales: Array<{ currency: Currency; amount: number }>;
  openOrders: number;
  orders: SellerOrder[];
}

export interface SellerPaymentStatus {
  connected: boolean;
  ready: boolean;
  status: string;
  onboardingComplete?: boolean;
  requirementsStatus?: string | null;
}

export type SellerCountry = 'CA' | 'US';

export interface SellerPaymentOnboarding {
  url: string;
  accountId: string;
}

export interface Credentials {
  email: string;
  password: string;
}

export interface CreateAccountInput extends Credentials {
  name: string;
}

export interface CreateSellerInput {
  displayName: string;
  /** The person to contact about the storefront. */
  contactName: string;
  bio?: string;
  storefrontSlug: string;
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

export interface CheckoutInput {
  cartId: string;
  shippingAddress: ShippingAddress;
  /** One payment covers one currency: the cart's items in it. */
  currency?: Currency;
}

export interface CheckoutSessionResult {
  url: string;
  checkoutSessionId: string;
  platformFeeRate: number;
}
