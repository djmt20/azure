import { app } from '@azure/functions';
import { emptyQuerySchema, sellerContactSchema, sellerFeeSchema, sellerIdParamsSchema } from '../../../shared/schemas/validation.js';
import type { Seller, User } from '../../../shared/types/entities.js';
import { requireUser } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { NotFoundError } from '../errors/errorTypes.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validateRequest.js';
import { getPlatformFeeRate } from '../services/payments.js';
import { getServices } from '../services/registry.js';

const describe = (seller: Seller, owner: User | undefined) => ({
  id: seller.id,
  name: owner?.displayName ?? '',
  contactName: seller.contactName ?? null,
  email: owner?.email ?? '',
  storefront: seller.displayName,
  storefrontSlug: seller.storefrontSlug,
  feeRate: seller.feeRate ?? null,
  createdAt: seller.createdAt,
});

/** Every seller, with the name and email of the account that owns the storefront. For admins only. */
app.http('listAdminSellers', {
  methods: ['GET'],
  authLevel: 'anonymous',
  // Azure Functions keeps routes that start with admin/ for itself.
  route: 'manage/sellers',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const { auth, database } = getServices();
    requireUser(request, auth, ['admin']);
    const [sellers, users] = await Promise.all([
      database.findAll<Seller>('sellers', { orderBy: 'createdAt', orderDirection: 'desc' }),
      database.findAll<User>('users'),
    ]);
    const owners = new Map(users.map((user) => [user.id, user]));
    const items = sellers.map((seller) => describe(seller, owners.get(seller.userId)));
    return { status: 200, jsonBody: { items, total: items.length, defaultFeeRate: getPlatformFeeRate() } };
  }),
});

/** Sets the share of a seller's product sales the marketplace keeps, from their next checkout on. For admins only. */
app.http('saveSellerFee', {
  methods: ['PUT'],
  authLevel: 'anonymous',
  route: 'manage/sellers/{id}/fee',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const { auth, database } = getServices();
    requireUser(request, auth, ['admin']);
    const { id } = validateParams(request.params, sellerIdParamsSchema);
    const { feePercent } = await validateBody(request, sellerFeeSchema);
    const seller = await database.findById<Seller>('sellers', id);
    if (!seller) throw new NotFoundError('Seller', id);
    // Kept as a fraction, like the platform's default: 8.5% is 0.085.
    const feeRate = feePercent === null ? null : Math.round(feePercent * 100) / 10000;
    const saved = await database.update<Seller>('sellers', id, { feeRate });
    const owner = await database.findById<User>('users', seller.userId);
    return { status: 200, jsonBody: { seller: describe(saved!, owner ?? undefined), defaultFeeRate: getPlatformFeeRate() } };
  }),
});

/** Sets the person to contact about a storefront; empty clears it. For admins only. */
app.http('saveAdminSellerContact', {
  methods: ['PUT'],
  authLevel: 'anonymous',
  route: 'manage/sellers/{id}/contact',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const { auth, database } = getServices();
    requireUser(request, auth, ['admin']);
    const { id } = validateParams(request.params, sellerIdParamsSchema);
    const { contactName } = await validateBody(request, sellerContactSchema);
    const seller = await database.findById<Seller>('sellers', id);
    if (!seller) throw new NotFoundError('Seller', id);
    const saved = await database.update<Seller>('sellers', id, { contactName: contactName || null });
    const owner = await database.findById<User>('users', seller.userId);
    return { status: 200, jsonBody: { seller: describe(saved!, owner ?? undefined) } };
  }),
});
