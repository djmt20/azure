import { app } from '@azure/functions';
import { randomUUID } from 'node:crypto';
import { createSellerSchema, emptyQuerySchema } from '../../../shared/schemas/validation.js';
import type { Seller, User } from '../../../shared/types/entities.js';
import { ConflictError, ForbiddenError } from '../errors/errorTypes.js';
import { requireUser } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateBody, validateQuery } from '../middleware/validateRequest.js';
import { getServices } from '../services/registry.js';
import { findSellerForUser } from '../services/marketplace.js';

export const VERIFY_EMAIL_FIRST = 'Confirm your email address before you set up your store.';

app.http('createSeller', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'sellers',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const input = await validateBody(request, createSellerSchema);
    const { auth, database } = getServices();
    const identity = requireUser(request, auth);
    const existing = await findSellerForUser(database, identity);
    // A new store needs an email address its seller can read, confirmed with an emailed code. Stores from before
    // this was asked for carry on as they are.
    if (!existing && !(await database.findById<User>('users', identity.id))?.emailVerifiedAt) throw new ForbiddenError(VERIFY_EMAIL_FIRST);
    const slugOwner = await database.findOne<Seller>('sellers', { storefrontSlug: input.storefrontSlug });
    if (slugOwner && slugOwner.userId !== identity.id) throw new ConflictError('That storefront slug is already in use');
    const now = new Date().toISOString();
    const seller = existing
      ? await database.update<Seller>('sellers', existing.id, input)
      : await database.create<Seller>('sellers', {
          id: randomUUID(), userId: identity.id, ...input, bio: input.bio ?? '', currency: 'usd', createdAt: now, updatedAt: now,
        });
    await database.update<User>('users', identity.id, { role: 'seller', sellerId: seller!.id });
    return { status: existing ? 200 : 201, jsonBody: { seller } };
  }),
});
