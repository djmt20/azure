import { EmailClient } from '@azure/communication-email';
import { DefaultAzureCredential } from '@azure/identity';

export interface EmailMessage {
  to: string[];
  subject: string;
  text: string;
}

const SEND_TIMEOUT_MS = 10_000;
let client: EmailClient | undefined;

/** Hands a message to Azure Communication Services. Returns false when email is not set up, as in local development. */
export async function sendEmail({ to, subject, text }: EmailMessage): Promise<boolean> {
  const { EMAIL_ENDPOINT: endpoint, EMAIL_FROM: senderAddress } = process.env;
  if (!endpoint || !senderAddress) return false;
  client ??= new EmailClient(endpoint, new DefaultAzureCredential());
  // Resolves once Azure has accepted the message, without waiting for delivery.
  await client.beginSend({
    senderAddress,
    recipients: { to: to.map((address) => ({ address })) },
    content: { subject, plainText: text },
  }, { abortSignal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
  return true;
}
