import { app } from '@azure/functions';
import { emptyQuerySchema, languageSchema } from '../../../shared/schemas/validation.js';
import type { AdminUser, User } from '../../../shared/types/entities.js';
import { NotFoundError } from '../errors/errorTypes.js';
import { requireUser } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateBody, validateQuery } from '../middleware/validateRequest.js';
import { getServices } from '../services/registry.js';

/** Remembers the language someone reads the website in, which their emails then use. */
app.http('saveLanguage', {
  methods: ['PUT'],
  authLevel: 'anonymous',
  route: 'auth/language',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const { language } = await validateBody(request, languageSchema);
    const { auth, database } = getServices();
    const user = requireUser(request, auth);
    const saved = user.role === 'admin'
      ? await database.update<AdminUser>('adminUsers', user.id, { language })
      : await database.update<User>('users', user.id, { language });
    if (!saved) throw new NotFoundError('Account', user.id);
    return { status: 200, jsonBody: { language } };
  }),
});
