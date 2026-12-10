import { app } from '@azure/functions';
import { emptyQuerySchema } from '../../../shared/schemas/validation.js';
import { requireUser } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateQuery } from '../middleware/validateRequest.js';
import { getServices } from '../services/registry.js';

app.http('currentUser', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'auth/me',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const user = requireUser(request, getServices().auth);
    return { status: 200, jsonBody: { user } };
  }),
});
