import { app } from '@azure/functions';
import { emptyQuerySchema } from '../../../shared/schemas/validation.js';
import type { Seller, User } from '../../../shared/types/entities.js';
import { ForbiddenError } from '../errors/errorTypes.js';
import { requireUser } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateQuery } from '../middleware/validateRequest.js';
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
      include: ['configuration.recipient'],
    }));
    const transferCapability = account.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers;
    return {
      status: 200,
      jsonBody: {
        connected: true,
        ready: transferCapability?.status === 'active',
        status: transferCapability?.status ?? 'pending',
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
    const seller = await findSellerForUser(database, user);
    if (!seller) throw new ForbiddenError('A seller profile is required');

    let accountId = seller.stripeAccountId;
    if (!accountId) {
      const account = await stripeOperation(() => getStripeClient().v2.core.accounts.create({
        contact_email: user.email,
        display_name: seller.displayName,
        dashboard: 'express',
        defaults: {
          currency: 'usd',
          responsibilities: {
            fees_collector: 'application',
            losses_collector: 'application',
          },
        },
        configuration: {
          recipient: {
            capabilities: {
              stripe_balance: {
                stripe_transfers: { requested: true },
              },
            },
          },
        },
        metadata: {
          marketplace_seller_id: seller.id,
          marketplace_user_id: (user as User).id,
        },
      }));
      accountId = account.id;
      await database.update<Seller>('sellers', seller.id, { stripeAccountId: accountId });
    }

    const appUrl = getPublicAppUrl();
    const link = await stripeOperation(() => getStripeClient().v2.core.accountLinks.create({
      account: accountId,
      use_case: {
        type: 'account_onboarding',
        account_onboarding: {
          refresh_url: `${appUrl}/seller/dashboard?payments=refresh`,
          return_url: `${appUrl}/seller/dashboard?payments=complete`,
          collection_options: { fields: 'eventually_due' },
        },
      },
    }));

    return { status: 200, jsonBody: { url: link.url, accountId } };
  }),
});
