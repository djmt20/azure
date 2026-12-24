import { setCartCount } from '../cartCount';
import type {
  CurrentUserResponse,
  HealthResponse,
  Language,
  LoginResponse,
  Order,
  OrderListResponse,
  Product as EntityProduct,
  ProductDetailResponse,
  ProductListResponse,
  PublicUser,
  RegisterResponse,
  Seller,
  SellerResponse,
} from '@marketplace/shared';
import type {
  Cart,
  CheckoutInput,
  CheckoutSessionResult,
  CreateAccountInput,
  CreateSellerInput,
  Credentials,
  Currency,
  MarketplaceUser,
  OrderLabel,
  Product,
  ProductOption,
  ProductVariant,
  SellerDashboardData,
  SellerCountry,
  SellerPaymentOnboarding,
  SellerPaymentStatus,
  SellerProductInput,
  AdminSeller,
  ShopperOrder,
} from './types';
import { lineName } from '../variants';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '/api';
const TOKEN_KEY = 'hh-marketplace-access-token';
const USER_KEY = 'hh-marketplace-user';
const LANGUAGE_KEY = 'hh-marketplace-saved-language';

interface ApiErrorBody {
  error?: {
    message?: string;
  };
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = sessionStorage.getItem(TOKEN_KEY);
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!response.ok) {
    let message = response.statusText || 'The request could not be completed.';
    try {
      const body = await response.json() as ApiErrorBody;
      message = body.error?.message ?? message;
    } catch {
      // Keep the HTTP status message when the server does not return JSON.
    }
    throw new ApiError(response.status, message);
  }
  if (response.status === 204) return undefined as T;
  return await response.json() as T;
}

function mapUser(user: PublicUser): MarketplaceUser {
  return {
    id: user.id,
    name: user.displayName,
    email: user.email,
    role: user.role,
    ...(user.sellerId ? { sellerId: user.sellerId } : {}),
  };
}

function saveUser(user: MarketplaceUser): void {
  sessionStorage.setItem(USER_KEY, JSON.stringify(user));
}

function getStoredUser(): MarketplaceUser | null {
  const value = sessionStorage.getItem(USER_KEY);
  if (!value) return null;
  try {
    const user: unknown = JSON.parse(value);
    if (
      typeof user === 'object' && user !== null &&
      'id' in user && typeof user.id === 'string' &&
      'name' in user && typeof user.name === 'string' &&
      'email' in user && typeof user.email === 'string' &&
      'role' in user && (user.role === 'shopper' || user.role === 'seller' || user.role === 'admin')
    ) return user as MarketplaceUser;
  } catch {
    // Invalid session metadata is discarded below.
  }
  sessionStorage.removeItem(USER_KEY);
  return null;
}

type ProductWithVariants = EntityProduct & { sellerName?: string; currency?: Currency; options?: ProductOption[]; variants?: ProductVariant[] };

function mapProduct(
  product: ProductWithVariants,
): Product {
  return {
    id: product.id,
    slug: product.slug,
    name: product.name,
    sellerId: product.sellerId,
    seller: product.sellerName ?? product.sellerId,
    currency: product.currency ?? 'usd',
    price: product.price,
    image: product.imageUrl ?? '',
    images: [product.imageUrl ?? '', ...(product.extraImageUrls ?? [])].filter(Boolean),
    imageAlt: product.name,
    category: product.category,
    shortDescription: product.shortDescription ?? '',
    shortDescriptionFr: product.shortDescriptionFr ?? undefined,
    description: product.description,
    descriptionFr: product.descriptionFr ?? undefined,
    inventory: product.inventory,
    options: product.options ?? [],
    variants: product.variants ?? [],
  };
}

/** Amounts in different currencies cannot be added together, so each gets its own total. */
function addUpByCurrency(orders: Array<{ total: number; currency?: Currency }>): Array<{ currency: Currency; amount: number }> {
  const totals = new Map<Currency, number>();
  for (const { total, currency = 'usd' } of orders) totals.set(currency, (totals.get(currency) ?? 0) + total);
  return [...totals].map(([currency, amount]) => ({ currency, amount }));
}

const cartLinePath = (productId: string, variantId?: string) =>
  `/cart/items/${encodeURIComponent(productId)}${variantId ? `?variantId=${encodeURIComponent(variantId)}` : ''}`;

type OrderLine = { productName: string; variantLabel?: string | null; quantity: number };
const describeLines = (items: OrderLine[]) => items.map((item) => `${lineName(item.productName, item.variantLabel)} × ${item.quantity}`).join(', ');

function mapStatus({ status, paymentStatus, refundRequestedAt }: Order): OrderLabel {
  if (paymentStatus === 'refunded') return 'Refunded';
  if (paymentStatus === 'refunding') return 'Refund pending';
  if (paymentStatus === 'paid' && refundRequestedAt) return 'Refund requested';
  if (paymentStatus === 'refund_failed') return 'Refund rejected';
  if (status === 'shipped') return 'Shipped';
  if (status === 'delivered') return 'Delivered';
  if (status === 'cancelled') return 'Cancelled';
  return 'Preparing';
}

function mapCart(response: {
  cart: {
    id: string;
    total: number;
    items: Array<{
      product: ProductWithVariants;
      variantId?: string | null;
      variantLabel?: string | null;
      quantity: number;
      lineTotal: number;
    }>;
  };
}): Cart {
  setCartCount(response.cart.items.reduce((sum, item) => sum + item.quantity, 0));
  return {
    id: response.cart.id,
    total: response.cart.total,
    items: response.cart.items.map((item) => ({
      product: mapProduct(item.product),
      variantId: item.variantId ?? undefined,
      variantLabel: item.variantLabel ?? undefined,
      quantity: item.quantity,
      lineTotal: item.lineTotal,
    })),
  };
}

export const liveClient = {
  getCurrentUser(): MarketplaceUser | null {
    return getStoredUser();
  },

  async restoreSession(): Promise<MarketplaceUser | null> {
    if (!sessionStorage.getItem(TOKEN_KEY)) return null;
    try {
      const response = await request<CurrentUserResponse>('/auth/me');
      const user = mapUser(response.user);
      saveUser(user);
      return user;
    } catch {
      this.logout();
      return null;
    }
  },

  async health(): Promise<HealthResponse> {
    return request<HealthResponse>('/health');
  },

  async login(credentials: Credentials): Promise<MarketplaceUser> {
    const response = await request<LoginResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
    sessionStorage.setItem(TOKEN_KEY, response.token);
    const user = mapUser(response.user);
    saveUser(user);
    return user;
  },

  /** Asks for an emailed link to reset the password. The answer is the same whether or not the account exists. */
  async requestPasswordReset(email: string, language: Language): Promise<void> {
    await request<{ sent: boolean }>('/auth/password-reset', {
      method: 'POST',
      body: JSON.stringify({ email, language }),
    });
  },

  /** Sets a new password with the code from the emailed link, and signs in with it. */
  async resetPassword(token: string, password: string): Promise<MarketplaceUser> {
    const response = await request<LoginResponse>('/auth/password-reset/confirm', {
      method: 'POST',
      body: JSON.stringify({ token, password }),
    });
    sessionStorage.setItem(TOKEN_KEY, response.token);
    const user = mapUser(response.user);
    saveUser(user);
    return user;
  },

  async createAccount(input: CreateAccountInput): Promise<MarketplaceUser> {
    const body = {
      email: input.email,
      password: input.password,
      displayName: input.name,
    };
    const response = await request<RegisterResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    return this.login({ email: response.user.email, password: input.password });
  },

  /** Emails use the language the reader last used here. Tells the API only when that changes. */
  async saveLanguage(userId: string, language: Language): Promise<void> {
    const saved = `${userId}:${language}`;
    if (sessionStorage.getItem(LANGUAGE_KEY) === saved) return;
    await request<{ language: Language }>('/auth/language', { method: 'PUT', body: JSON.stringify({ language }) });
    sessionStorage.setItem(LANGUAGE_KEY, saved);
  },

  logout(): void {
    sessionStorage.removeItem(LANGUAGE_KEY);
    setCartCount(0);
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
  },

  async getProducts(): Promise<Product[]> {
    const products: Product[] = [];
    let total: number;
    do {
      const response = await request<ProductListResponse & {
        items: ProductWithVariants[];
      }>(`/products?limit=100&offset=${products.length}`);
      products.push(...response.items.map(mapProduct));
      total = response.total;
      if (response.items.length === 0) break;
    } while (products.length < total);
    return products;
  },

  async getProduct(slug: string): Promise<Product | undefined> {
    try {
      const response = await request<ProductDetailResponse & {
        product: ProductWithVariants;
      }>(`/products/${encodeURIComponent(slug)}`);
      return mapProduct(response.product);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return undefined;
      throw error;
    }
  },

  async getCart(): Promise<Cart> {
    const response = await request<{ cart: Parameters<typeof mapCart>[0]['cart'] }>('/cart');
    return mapCart(response);
  },

  async addToCart(product: Product, quantity: number, variantId?: string): Promise<Cart> {
    const response = await request<{ cart: Parameters<typeof mapCart>[0]['cart'] }>('/cart/items', {
      method: 'POST',
      body: JSON.stringify({ productId: product.id, variantId, quantity }),
    });
    return mapCart(response);
  },

  async updateCartItemQuantity(productId: string, variantId: string | undefined, quantity: number): Promise<Cart> {
    const response = await request<{ cart: Parameters<typeof mapCart>[0]['cart'] }>(
      cartLinePath(productId, variantId),
      { method: 'PUT', body: JSON.stringify({ quantity }) },
    );
    return mapCart(response);
  },

  async removeFromCart(productId: string, variantId?: string): Promise<Cart> {
    const response = await request<{ cart: Parameters<typeof mapCart>[0]['cart'] }>(
      cartLinePath(productId, variantId),
      { method: 'DELETE' },
    );
    return mapCart(response);
  },

  async checkout(input: CheckoutInput): Promise<CheckoutSessionResult> {
    return request<CheckoutSessionResult>('/checkout', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async getOrders(): Promise<ShopperOrder[]> {
    const response = await request<Omit<OrderListResponse, 'items'> & {
      items: Array<Order & { items: OrderLine[] }>;
    }>('/orders');
    return response.items.map((order) => ({
      id: order.id,
      date: order.createdAt,
      items: describeLines(order.items),
      total: order.total,
      currency: order.currency ?? 'usd',
      refundedTotal: order.refundedTotal,
      status: mapStatus(order),
    }));
  },

  async createSeller(input: CreateSellerInput): Promise<Seller> {
    const response = await request<SellerResponse>('/sellers', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    const currentUser = getStoredUser();
    if (currentUser) saveUser({ ...currentUser, role: 'seller', sellerId: response.seller.id });
    return response.seller;
  },

  /** Sets what the seller's prices are in. Their prices keep their numbers. */
  async saveSellerCurrency(currency: Currency): Promise<Currency> {
    const response = await request<{ seller: { currency: Currency } }>('/seller/currency', {
      method: 'PUT',
      body: JSON.stringify({ currency }),
    });
    return response.seller.currency;
  },

  /** Whether the account's email address is confirmed, which a new seller needs before their store is created. */
  async getSellerEmailVerification(): Promise<{ email: string; verified: boolean }> {
    return request<{ email: string; verified: boolean }>('/seller/email-verification');
  },

  /** Emails a 6-digit code to the account's address. */
  async sendSellerEmailCode(): Promise<{ email: string; verified: boolean; expiresInMinutes?: number }> {
    return request<{ email: string; verified: boolean; expiresInMinutes?: number }>('/seller/email-verification/send', { method: 'POST', body: '{}' });
  },

  /** Confirms the account's email address with the code from the latest email. */
  async confirmSellerEmailCode(code: string): Promise<void> {
    await request<{ verified: boolean }>('/seller/email-verification/confirm', { method: 'POST', body: JSON.stringify({ code }) });
  },

  /** Sets the person to contact about the seller's own storefront; empty clears it. */
  async saveSellerContact(contactName: string): Promise<string | null> {
    const response = await request<{ seller: { contactName: string | null } }>('/seller/contact', {
      method: 'PUT',
      body: JSON.stringify({ contactName }),
    });
    return response.seller.contactName;
  },

  /** An admin sets the person to contact about any storefront; empty clears it. */
  async saveAdminSellerContact(sellerId: string, contactName: string): Promise<AdminSeller> {
    const response = await request<{ seller: AdminSeller }>(`/manage/sellers/${encodeURIComponent(sellerId)}/contact`, {
      method: 'PUT',
      body: JSON.stringify({ contactName }),
    });
    return response.seller;
  },

  async getSellerPaymentStatus(): Promise<SellerPaymentStatus> {
    return request<SellerPaymentStatus>('/seller/payments/status');
  },

  async createSellerPaymentOnboarding(country?: SellerCountry): Promise<SellerPaymentOnboarding> {
    return request<SellerPaymentOnboarding>('/seller/payments/onboarding', {
      method: 'POST',
      body: JSON.stringify({ country }),
    });
  },

  /** Every seller, for an admin, with the fee that applies when a seller has none of their own. */
  async getAdminSellers(): Promise<{ sellers: AdminSeller[]; defaultFeeRate: number }> {
    const response = await request<{ items: AdminSeller[]; defaultFeeRate: number }>('/manage/sellers');
    return { sellers: response.items, defaultFeeRate: response.defaultFeeRate };
  },

  /** Sets a seller's fee as a percentage, or back to the default with null. It applies from their next checkout. */
  async saveSellerFee(sellerId: string, feePercent: number | null): Promise<AdminSeller> {
    const response = await request<{ seller: AdminSeller }>(`/manage/sellers/${encodeURIComponent(sellerId)}/fee`, {
      method: 'PUT',
      body: JSON.stringify({ feePercent }),
    });
    return response.seller;
  },

  async getSellerProducts(): Promise<Product[]> {
    const response = await request<{ items: ProductWithVariants[] }>('/seller/products');
    return response.items.map(mapProduct);
  },

  async createSellerProduct(input: SellerProductInput): Promise<Product> {
    const response = await request<{ product: ProductWithVariants }>('/seller/products', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return mapProduct(response.product);
  },

  async updateSellerProduct(id: string, input: SellerProductInput): Promise<Product> {
    const response = await request<{ product: ProductWithVariants }>(`/seller/products/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
    return mapProduct(response.product);
  },

  async deleteSellerProduct(id: string): Promise<void> {
    await request<void>(`/seller/products/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async getSellerDashboard(): Promise<SellerDashboardData> {
    const response = await request<Omit<OrderListResponse, 'items'> & {
      items: Array<Order & {
        buyerName: string;
        sellerName: string;
        items: OrderLine[];
      }>;
      storefrontName: string;
      storefrontCurrency: Currency | null;
      storefrontContactName: string | null;
    }>('/seller/orders?limit=100');
    const orders = response.items.map((order) => ({
      id: order.id,
      buyer: order.buyerName,
      seller: order.sellerName,
      total: order.total,
      currency: order.currency ?? 'usd',
      product: describeLines(order.items),
      status: mapStatus(order),
      refundedTotal: order.refundedTotal,
    }));
    return {
      storefront: response.storefrontName,
      currency: response.storefrontCurrency ?? undefined,
      contactName: response.storefrontContactName,
      grossSales: addUpByCurrency(response.items.filter((order) => order.paymentStatus === 'paid')),
      openOrders: response.items.filter((order) => order.status === 'pending' || order.status === 'processing').length,
      orders,
    };
  },

  async updateSellerOrder(id: string, status: 'processing' | 'shipped' | 'delivered', trackingNumber?: string): Promise<Order> {
    const response = await request<{ order: Order }>(`/seller/orders/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, ...(trackingNumber ? { trackingNumber } : {}) }),
    });
    return response.order;
  },

  async refundSellerOrder(id: string): Promise<Order> {
    const response = await request<{ order: Order }>(`/seller/orders/${encodeURIComponent(id)}/refund`, { method: 'POST' });
    return response.order;
  },

  async cancelRefundRequest(id: string): Promise<void> {
    await request<{ order: Order }>(`/seller/orders/${encodeURIComponent(id)}/refund`, { method: 'DELETE' });
  },

  async settleRejectedRefund(id: string): Promise<Order> {
    const response = await request<{ order: Order }>(`/seller/orders/${encodeURIComponent(id)}/refund/settled`, { method: 'POST' });
    return response.order;
  },
};

export type ApiClient = typeof liveClient;
