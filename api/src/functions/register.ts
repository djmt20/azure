import { app } from '@azure/functions';
import { registerSchema } from '../../../shared/schemas/validation.js';
import { getServices } from '../services/registry.js';
import { validateBody } from '../middleware/validateRequest.js';
import { httpHandler } from '../middleware/httpHandler.js';

app.http('register', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'auth/register',
  handler: httpHandler(async (request) => {
    const input = await validateBody(request, registerSchema);
    const user = await getServices().auth.register(input);
    return { status: 201, jsonBody: { user } };
  }),
});
