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
