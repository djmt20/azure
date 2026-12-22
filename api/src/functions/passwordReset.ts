import { app } from '@azure/functions';
import { passwordResetRequestSchema, passwordResetSchema } from '../../../shared/schemas/validation.js';
import { RESET_TTL_MINUTES } from '../services/auth.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateBody } from '../middleware/validateRequest.js';
import { notify } from '../services/notify.js';
import { getPublicAppUrl } from '../services/payments.js';
import { getServices } from '../services/registry.js';

app.http('requestPasswordReset', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'auth/password-reset',
  handler: httpHandler(async (request) => {
    const { email, language } = await validateBody(request, passwordResetRequestSchema);
    const started = await getServices().auth.startPasswordReset(email);
    if (started) {
      const { user, token } = started;
      const link = `${getPublicAppUrl()}/reset-password?token=${token}`;
      await notify('passwordReset', { userId: user.id }, async () => ({
        to: [{ email: user.email, language: language ?? user.language }],
        compose: (wording) => wording.passwordReset(link, RESET_TTL_MINUTES),
      }));
    }
    // The same answer either way, so that nobody can use this to find out who has an account.
    return { status: 202, jsonBody: { sent: true } };
  }),
});

app.http('resetPassword', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'auth/password-reset/confirm',
  handler: httpHandler(async (request) => {
    const input = await validateBody(request, passwordResetSchema);
    return { status: 200, jsonBody: await getServices().auth.resetPassword(input) };
  }),
});
