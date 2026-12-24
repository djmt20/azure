import { app, type HttpRequest } from '@azure/functions';
import { emailCodeSchema, emptyQuerySchema } from '../../../shared/schemas/validation.js';
import type { User } from '../../../shared/types/entities.js';
import { ForbiddenError } from '../errors/errorTypes.js';
import { getLogger } from '../logger.js';
import { requireUser } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateBody, validateQuery } from '../middleware/validateRequest.js';
import { CODE_TTL_MINUTES, confirmEmailVerification, startEmailVerification } from '../services/emailVerification.js';
import { notify } from '../services/notify.js';
import { getServices } from '../services/registry.js';

/** The account asking. Admin accounts are kept apart from customers and have no store to set up. */
async function account(request: HttpRequest): Promise<User> {
  const { auth, database } = getServices();
  const identity = requireUser(request, auth);
  const user = identity.role === 'admin' ? null : await database.findById<User>('users', identity.id);
  if (!user) throw new ForbiddenError('Admin accounts cannot set up a store');
  return user;
}

const status = (user: User) => ({ email: user.email, verified: Boolean(user.emailVerifiedAt) });

/** Whether the account's email address is confirmed, which a new seller needs before their store is created. */
app.http('sellerEmailVerificationStatus', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'seller/email-verification',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    return { status: 200, jsonBody: status(await account(request)) };
  }),
});

/** Emails a 6-digit code to the account's address. */
app.http('sendSellerEmailCode', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'seller/email-verification/send',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const user = await account(request);
    if (user.emailVerifiedAt) return { status: 200, jsonBody: status(user) };
    const code = await startEmailVerification(getServices().database, user);
    // The local test site sends no email, so the code goes to its log instead. Never anywhere else.
    if (process.env.AZURE_FUNCTIONS_ENVIRONMENT === 'Development') getLogger('emailCode').info({ email: user.email, code }, 'Email code for the local test site');
    await notify('emailCode', { userId: user.id }, async () => ({
      to: [{ email: user.email, language: user.language }],
      compose: (wording) => wording.emailCode(code, CODE_TTL_MINUTES),
    }));
    return { status: 202, jsonBody: { ...status(user), sent: true, expiresInMinutes: CODE_TTL_MINUTES } };
  }),
});

/** Confirms the account's email address with the latest emailed code. */
app.http('confirmSellerEmailCode', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'seller/email-verification/confirm',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const { code } = await validateBody(request, emailCodeSchema);
    const user = await account(request);
    if (user.emailVerifiedAt) return { status: 200, jsonBody: status(user) };
    await confirmEmailVerification(getServices().database, user, code);
    return { status: 200, jsonBody: { email: user.email, verified: true } };
  }),
});
