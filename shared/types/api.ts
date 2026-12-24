import type { Cart, Order, Product, PublicUser, Seller } from './entities.js';

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'BAD_REQUEST'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'PAYMENT_REQUIRED'
  | 'TOO_MANY_REQUESTS'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface ErrorResponse {
  error: {
    code: ErrorCode;
    message: string;
    details: unknown | null;
  };
}

export interface HealthResponse {
  status: 'healthy' | 'degraded' | 'unhealthy';
  services: Record<string, boolean>;
}

export interface RegisterResponse {
  user: PublicUser;
}

export interface LoginResponse {
  user: PublicUser;
  token: string;
  expiresIn: number;
}

export interface CurrentUserResponse {
  user: PublicUser;
}

export interface SellerResponse {
  seller: Seller;
}

export interface ProductListResponse {
  items: Product[];
  total: number;
  facets: {
    categories: string[];
  };
}

export interface ProductDetailResponse {
  product: Product;
  seller: Seller | null;
}

export interface CartResponse {
  cart: Cart & {
    items: Array<{
      product: Product;
      quantity: number;
      lineTotal: number;
    }>;
    total: number;
  };
}

export interface OrderResponse {
  order: Order;
}

export interface OrderListResponse {
  items: Order[];
  total: number;
}
