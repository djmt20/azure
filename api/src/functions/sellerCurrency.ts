import { app } from '@azure/functions';
import { emptyQuerySchema, sellerContactSchema, sellerCurrencySchema } from '../../../shared/schemas/validation.js';
import type { Seller } from '../../../shared/types/entities.js';
import { ForbiddenError } from '../errors/errorTypes.js';
import { requireUser } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateBody, validateQuery } from '../middleware/validateRequest.js';
import { findSellerForUser } from '../services/marketplace.js';
import { getServices } from '../services/registry.js';

/**
 * Sets the currency a seller's prices are in, which buyers are then charged in. Prices keep their
 * numbers: changing currency does not convert them. Orders already placed keep their own currency.
 */
app.http('saveSellerCurrency', {
  methods: ['PUT'],
  authLevel: 'anonymous',
  route: 'seller/currency',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const { currency } = await validateBody(request, sellerCurrencySchema);
    const { auth, database } = getServices();
    const user = requireUser(request, auth);
    const seller = await findSellerForUser(database, user);
    if (!seller) throw new ForbiddenError('A seller profile is required');
    const saved = await database.update<Seller>('sellers', seller.id, { currency });
    return { status: 200, jsonBody: { seller: saved } };
  }),
});

/** Sets the person to contact about the seller's own storefront; empty clears it. */
app.http('saveSellerContact', {
  methods: ['PUT'],
  authLevel: 'anonymous',
  route: 'seller/contact',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const { contactName } = await validateBody(request, sellerContactSchema);
    const { auth, database } = getServices();
    const user = requireUser(request, auth);
    const seller = await findSellerForUser(database, user);
    if (!seller) throw new ForbiddenError('A seller profile is required');
    const saved = await database.update<Seller>('sellers', seller.id, { contactName: contactName || null });
    return { status: 200, jsonBody: { seller: saved } };
  }),
});
