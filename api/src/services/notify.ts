import type { AdminUser } from '../../../shared/types/entities.js';
import { getLogger } from '../logger.js';
import type { IDatabaseService } from './database.js';
import { sendEmail, type EmailMessage } from './email.js';

/** Sends an email about something already saved, so a problem is logged and never passed on. */
export async function notify(kind: string, context: object, compose: () => Promise<EmailMessage>): Promise<void> {
  const logger = getLogger('notify');
  try {
    const message = await compose();
    if (message.to.length === 0) {
      logger.warn({ kind, ...context }, 'Email has nobody to go to');
    } else if (await sendEmail(message)) {
      logger.info({ kind, ...context }, 'Email sent');
    } else {
      logger.info({ kind, ...context }, 'Email skipped: EMAIL_ENDPOINT and EMAIL_FROM are not set');
    }
  } catch (error) {
    logger.error({ err: error, kind, ...context }, 'Email could not be sent');
  }
}

export async function adminEmails(database: IDatabaseService): Promise<string[]> {
  return (await database.findAll<AdminUser>('adminUsers')).map((admin) => admin.email);
}
