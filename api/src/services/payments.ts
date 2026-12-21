import Stripe from 'stripe';
import { BadRequestError, PaymentRequiredError } from '../errors/errorTypes.js';

let client: Stripe | undefined;

function requirePaymentSetting(name: string): string {
  const value = process.env[name];
  if (!value) throw new PaymentRequiredError(`Stripe payments are not configured: set ${name}`);
  return value;
}

export function getStripeClient(): Stripe {
  if (!client) {
    // Set STRIPE_SECRET_KEY to a restricted Stripe API key in the server environment.
    client = new Stripe(requirePaymentSetting('STRIPE_SECRET_KEY'));
  }
  return client;
}

export function getWebhookSecret(): string {
  return requirePaymentSetting('STRIPE_WEBHOOK_SECRET');
}

export function getConnectWebhookSecret(): string {
  // Set STRIPE_CONNECT_WEBHOOK_SECRET to the signing secret for the thin-event destination.
  return requirePaymentSetting('STRIPE_CONNECT_WEBHOOK_SECRET');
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

/** True when an object is not in this Stripe account, for example because it was made in an earlier sandbox. */
export function isMissingInStripe(error: unknown, object: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'resource_missing'
    && error instanceof Error && error.message.includes(`No such ${object}`);
}

/** Turns Stripe Tax setup and address failures into errors the buyer or operator can act on. */
export async function stripeTaxOperation<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await stripeOperation(operation);
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
    if (code === 'customer_tax_location_invalid' || code === 'invalid_tax_location') {
      throw new BadRequestError('We could not calculate tax for this delivery address. Please check it and try again.');
    }
    if (code === 'stripe_tax_inactive') {
      throw new PaymentRequiredError('Tax calculation is not configured: activate Stripe Tax for the platform account');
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
