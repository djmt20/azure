import { createHash, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { EmailVerification, User } from '../../../shared/types/entities.js';
import { BadRequestError, TooManyRequestsError } from '../errors/errorTypes.js';
import type { IDatabaseService } from './database.js';

/** How long an emailed code works. */
export const CODE_TTL_MINUTES = 15;
/** More codes than this in an hour are not sent, so nobody can fill a mailbox with them. */
const MAX_CODES_PER_HOUR = 5;
/** Wrong tries a code allows. One in a million each, so five give a guesser no real chance. */
const MAX_TRIES = 5;

export const WRONG_CODE = 'That code is wrong or has expired. Check the latest email, or ask for a new code.';
export const TOO_MANY_TRIES = 'Too many wrong codes. Ask for a new one.';
export const TOO_MANY_CODES = 'Too many codes were sent. Try again in an hour.';

const hashCode = (userId: string, code: string) => createHash('sha256').update(`${userId}:${code}`).digest('hex');

/** Makes a new code for the account and gives it back, to be emailed. Earlier codes stop working. */
export async function startEmailVerification(database: IDatabaseService, user: User): Promise<string> {
  const now = Date.now();
  const sent = await database.findAll<EmailVerification>('emailVerifications', { filter: { userId: user.id } });
  if (sent.filter(({ createdAt }) => new Date(createdAt).getTime() > now - 60 * 60 * 1000).length >= MAX_CODES_PER_HOUR) {
    throw new TooManyRequestsError(TOO_MANY_CODES);
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const stamp = new Date(now).toISOString();
  await database.transaction(async (trx) => {
    for (const { id } of sent.filter(({ usedAt }) => !usedAt)) await trx.update<EmailVerification>('emailVerifications', id, { usedAt: stamp });
    await trx.create<EmailVerification>('emailVerifications', {
      id: randomUUID(), userId: user.id, codeHash: hashCode(user.id, code), attempts: 0,
      expiresAt: new Date(now + CODE_TTL_MINUTES * 60 * 1000).toISOString(), usedAt: null, createdAt: stamp, updatedAt: stamp,
    });
  });
  return code;
}

/** Marks the account's email address as confirmed when the code is its latest one, unexpired and unused. */
export async function confirmEmailVerification(database: IDatabaseService, user: User, code: string): Promise<string> {
  const latest = (await database.findAll<EmailVerification>('emailVerifications', { filter: { userId: user.id, usedAt: null } }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!latest || new Date(latest.expiresAt).getTime() <= Date.now()) throw new BadRequestError(WRONG_CODE);
  if (latest.attempts >= MAX_TRIES) throw new BadRequestError(TOO_MANY_TRIES);
  const right = timingSafeEqual(Buffer.from(hashCode(user.id, code)), Buffer.from(latest.codeHash));
  if (!right) {
    const attempts = latest.attempts + 1;
    await database.update<EmailVerification>('emailVerifications', latest.id, { attempts });
    throw new BadRequestError(attempts >= MAX_TRIES ? TOO_MANY_TRIES : WRONG_CODE);
  }
  const verifiedAt = new Date().toISOString();
  await database.transaction(async (trx) => {
    await trx.update<EmailVerification>('emailVerifications', latest.id, { usedAt: verifiedAt });
    await trx.update<User>('users', user.id, { emailVerifiedAt: verifiedAt });
  });
  return verifiedAt;
}
