import { app } from '@azure/functions';
import { loginSchema } from '../../../shared/schemas/validation.js';
import { getServices } from '../services/registry.js';
import { validateBody } from '../middleware/validateRequest.js';
import { httpHandler } from '../middleware/httpHandler.js';

app.http('login', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'auth/login',
  handler: httpHandler(async (request) => {
    const input = await validateBody(request, loginSchema);
    const session = await getServices().auth.login(input);
    return { status: 200, jsonBody: session };
  }),
});
