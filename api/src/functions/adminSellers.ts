import { app } from '@azure/functions';
import { emptyQuerySchema } from '../../../shared/schemas/validation.js';
import type { Seller, User } from '../../../shared/types/entities.js';
import { requireUser } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateQuery } from '../middleware/validateRequest.js';
import { getServices } from '../services/registry.js';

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
    const items = sellers.map((seller) => {
      const owner = owners.get(seller.userId);
      return {
        id: seller.id,
        name: owner?.displayName ?? '',
        email: owner?.email ?? '',
        storefront: seller.displayName,
        storefrontSlug: seller.storefrontSlug,
        createdAt: seller.createdAt,
      };
    });
    return { status: 200, jsonBody: { items, total: items.length } };
  }),
});
