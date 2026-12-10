import Stripe from 'stripe';
import { PaymentRequiredError } from '../errors/errorTypes.js';

let client: Stripe | undefined;

function requirePaymentSetting(name: string): string {
  const value = process.env[name];
  if (!value) throw new PaymentRequiredError('Stripe payments are not configured yet');
  return value;
}

export function getStripeClient(): Stripe {
  if (!client) {
    client = new Stripe(requirePaymentSetting('STRIPE_SECRET_KEY'), {
      apiVersion: '2026-11-18.endive',
    });
  }
  return client;
}

export function getWebhookSecret(): string {
  return requirePaymentSetting('STRIPE_WEBHOOK_SECRET');
}

export function getPublicAppUrl(): string {
  return requirePaymentSetting('PUBLIC_APP_URL').replace(/\/$/, '');
}

export async function stripeOperation<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    const statusCode = typeof error === 'object' && error !== null && 'statusCode' in error
      ? Number(error.statusCode)
      : undefined;
    if (statusCode === 401 || statusCode === 403) {
      throw new PaymentRequiredError('Stripe payout setup is not available yet');
    }
    throw error;
  }
}

export function getPlatformFeeRate(): number {
  const configured = process.env.STRIPE_PLATFORM_FEE_RATE ?? '0.10';
  const rate = Number(configured);
  if (!Number.isFinite(rate) || rate < 0 || rate >= 1) {
    throw new Error('STRIPE_PLATFORM_FEE_RATE must be between 0 and 1');
  }
  return rate;
}
