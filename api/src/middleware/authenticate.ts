import type { HttpRequest } from '@azure/functions';
import type { AuthenticatedUser, IAuthService } from '../services/auth.js';
import { ForbiddenError } from '../errors/errorTypes.js';

export function requireUser(
  request: HttpRequest,
  auth: IAuthService,
  roles?: AuthenticatedUser['role'][],
): AuthenticatedUser {
  const user = auth.authenticate(request);
  if (roles && !roles.includes(user.role) && user.role !== 'admin') {
    throw new ForbiddenError();
  }
  return user;
}

export const ADMIN_CANNOT_SHOP = 'Admin accounts cannot buy. Sign in with a customer account to shop.';

/**
 * Carts and orders belong to customer accounts (users). Admins are kept apart, in admin_users, so they cannot shop:
 * refusing them here gives a clear message where the database would only refuse their cart.
 */
export function requireShopper(request: HttpRequest, auth: IAuthService): AuthenticatedUser {
  const user = auth.authenticate(request);
  if (user.role === 'admin') throw new ForbiddenError(ADMIN_CANNOT_SHOP);
  return user;
}
