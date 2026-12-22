import { app } from '@azure/functions';
import { CURRENCIES, CURRENCY_COUNTRY, type Currency } from '../../../shared/currency.js';
import { emptyQuerySchema, sellerOnboardingSchema } from '../../../shared/schemas/validation.js';
import type { Seller } from '../../../shared/types/entities.js';
import { ForbiddenError, ValidationError } from '../errors/errorTypes.js';
import { requireUser } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateBody, validateQuery } from '../middleware/validateRequest.js';
import { getServices } from '../services/registry.js';
import { findSellerForUser } from '../services/marketplace.js';
import { getPublicAppUrl, getStripeClient, stripeOperation } from '../services/payments.js';

app.http('sellerPaymentStatus', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'seller/payments/status',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const { auth, database } = getServices();
    const user = requireUser(request, auth);
    if (user.role === 'admin') {
      return { status: 200, jsonBody: { connected: false, ready: false, status: 'admin_global' } };
    }
    const seller = await findSellerForUser(database, user);
    if (!seller) throw new ForbiddenError('A seller profile is required');
    if (!seller.stripeAccountId) {
      return { status: 200, jsonBody: { connected: false, ready: false, status: 'not_started' } };
    }
    const account = await stripeOperation(() => getStripeClient().v2.core.accounts.retrieve(seller.stripeAccountId!, {
      include: ['configuration.recipient', 'requirements'],
    }));
    const transferCapability = account.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers;
    const requirementsStatus = account.requirements?.summary?.minimum_deadline?.status;
    return {
      status: 200,
      jsonBody: {
        connected: true,
        ready: transferCapability?.status === 'active',
        status: transferCapability?.status ?? 'pending',
        requirementsStatus: requirementsStatus ?? null,
        onboardingComplete: requirementsStatus !== 'currently_due' && requirementsStatus !== 'past_due',
      },
    };
  }),
});

app.http('createSellerPaymentOnboarding', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'seller/payments/onboarding',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const { auth, database } = getServices();
    const user = requireUser(request, auth);
    if (user.role === 'admin') throw new ForbiddenError('Admin accounts cannot create seller Stripe accounts');
    const { country } = await validateBody(request, sellerOnboardingSchema);
    const seller = await findSellerForUser(database, user);
    if (!seller) throw new ForbiddenError('A seller profile is required');

    let accountId = seller.stripeAccountId;
    if (!accountId) {
      // Stripe does not let an account change country later, so never assume one.
      if (!country) throw new ValidationError('Choose the country where your business is based.');
      // The idempotency key prevents a retry from creating a second account for this seller.
      // Change its suffix whenever the request body changes: Stripe rejects a reused key with new parameters.
      const account = await stripeOperation(() => getStripeClient().v2.core.accounts.create({
        contact_email: user.email,
        display_name: seller.displayName,
        identity: { country: country.toLowerCase() },
        dashboard: 'express',
        defaults: {
          responsibilities: {
            fees_collector: 'application',
            losses_collector: 'application',
          },
        },
        configuration: {
          // Sellers only receive transfers, but Stripe rejects stripe_transfers for this platform
          // unless card_payments is requested too.
          merchant: {
            capabilities: {
              card_payments: { requested: true },
            },
          },
          recipient: {
            capabilities: {
              stripe_balance: {
                stripe_transfers: { requested: true },
              },
            },
          },
        },
      }, { idempotencyKey: `seller-account-${seller.id}-merchant-${country}` }));
      accountId = account.id;
      // Prices start in the Stripe account's own currency. The seller can change it on the dashboard.
      await database.update<Seller>('sellers', seller.id, { stripeAccountId: accountId, currency: accountCurrency(account, country) });
    }

    const appUrl = getPublicAppUrl();
    const link = await stripeOperation(() => getStripeClient().v2.core.accountLinks.create({
      account: accountId,
      use_case: {
        type: 'account_onboarding',
        account_onboarding: {
          refresh_url: `${appUrl}/seller/dashboard?payments=refresh`,
          return_url: `${appUrl}/seller/dashboard?payments=complete&accountId=${encodeURIComponent(accountId)}`,
        },
      },
    }));

    return { status: 200, jsonBody: { url: link.url, accountId } };
  }),
});

/** The account's default currency when the marketplace supports it, otherwise the currency of its country. */
function accountCurrency(account: { defaults?: { currency?: string | null } | null }, country: string): Currency {
  const currency = account.defaults?.currency?.toLowerCase();
  if ((CURRENCIES as readonly string[]).includes(currency ?? '')) return currency as Currency;
  return CURRENCIES.find((code) => CURRENCY_COUNTRY[code] === country.toUpperCase()) ?? 'usd';
}
