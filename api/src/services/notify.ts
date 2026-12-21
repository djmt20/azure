import type { AdminUser, Language } from '../../../shared/types/entities.js';
import { getLogger } from '../logger.js';
import type { IDatabaseService } from './database.js';
import { sendEmail } from './email.js';
import { emailWording, type EmailText, type EmailWording } from './emailText.js';

export interface Recipient {
  email: string;
  language?: Language;
}

/**
 * Emails people about something already saved, each in their own language. A problem is logged and
 * never passed on, and does not stop the email in the other language.
 */
export async function notify(kind: string, context: object, prepare: () => Promise<{
  to: Recipient[];
  compose: (wording: EmailWording) => EmailText;
}>): Promise<void> {
  const logger = getLogger('notify');
  const failed = (error: unknown) => logger.error({ err: error, kind, ...context }, 'Email could not be sent');
  try {
    const { to, compose } = await prepare();
    if (to.length === 0) logger.warn({ kind, ...context }, 'Email has nobody to go to');
    for (const language of ['en', 'fr'] as const) {
      const addresses = to.filter((recipient) => (recipient.language ?? 'en') === language).map(({ email }) => email);
      if (addresses.length === 0) continue;
      try {
        if (await sendEmail({ to: addresses, ...compose(emailWording[language]) })) {
          logger.info({ kind, language, ...context }, 'Email sent');
        } else {
          logger.info({ kind, ...context }, 'Email skipped: EMAIL_ENDPOINT and EMAIL_FROM are not set');
        }
      } catch (error) {
        failed(error);
      }
    }
  } catch (error) {
    failed(error);
  }
}

export function admins(database: IDatabaseService): Promise<Recipient[]> {
  return database.findAll<AdminUser>('adminUsers');
}
