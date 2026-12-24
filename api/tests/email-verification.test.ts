import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InMemoryDatabaseService } from '../src/services/database.js';
import { emailWording } from '../src/services/emailText.js';

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (request: unknown, context: unknown) => Promise<any>>(),
  services: { current: {} as any },
  identity: { current: { id: 'u1', email: 'maker@example.test', role: 'shopper' } as any },
  emails: [] as Array<{ kind: string; to: Array<{ email: string; language?: string }>; compose: (wording: any) => { subject: string; text: string } }>,
}));
vi.mock('@azure/functions', () => ({ app: { http: (name: string, options: any) => mocks.handlers.set(name, options.handler) } }));
vi.mock('../src/services/registry.js', () => ({ getServices: () => mocks.services.current }));
vi.mock('../src/services/notify.js', () => ({
  notify: async (kind: string, _context: object, prepare: () => Promise<any>) => { mocks.emails.push({ kind, ...(await prepare()) }); },
}));
await import('../src/functions/sellerEmailVerification.js');
await import('../src/functions/createSeller.js');

const call = (name: string, body: unknown = {}) => mocks.handlers.get(name)!({
  method: 'POST', url: 'http://localhost/api/test', query: new URLSearchParams(), params: {}, headers: new Headers(), json: async () => body,
}, { invocationId: 'test' });
/** The code in the latest email, as the seller would read it. */
const emailedCode = () => /\b(\d{6})\b/.exec(mocks.emails.at(-1)!.compose(emailWording.en).text)![1]!;
const otherCode = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
const store = { displayName: 'Clay Corner', contactName: 'Ana Ruiz', storefrontSlug: 'clay-corner' };
let database: InMemoryDatabaseService;

beforeEach(async () => {
  mocks.emails.length = 0;
  database = new InMemoryDatabaseService();
  mocks.identity.current = { id: 'u1', email: 'maker@example.test', role: 'shopper' };
  mocks.services.current = { database, auth: { authenticate: () => mocks.identity.current } };
  await database.create('users', { id: 'u1', email: 'maker@example.test', displayName: 'Maker', passwordHash: 'x', role: 'shopper', language: 'fr' });
});

describe('confirming a new seller\'s email address', () => {
  it('emails a 6-digit code in the account\'s language, and confirms the address with it', async () => {
    expect((await call('sellerEmailVerificationStatus')).jsonBody).toEqual({ email: 'maker@example.test', verified: false });
    const sent = await call('sendSellerEmailCode');
    expect(sent.status).toBe(202);
    expect(sent.jsonBody).toMatchObject({ email: 'maker@example.test', sent: true, expiresInMinutes: 15 });
    expect(mocks.emails).toHaveLength(1);
    expect(mocks.emails[0]).toMatchObject({ kind: 'emailCode', to: [{ email: 'maker@example.test', language: 'fr' }] });
    const code = emailedCode();
    const french = mocks.emails[0]!.compose(emailWording.fr);
    expect(french.subject).toContain(code);
    expect(french.text).toContain('15\u00a0minutes');
    // Only a hash is kept.
    expect(JSON.stringify(await database.findAll('emailVerifications'))).not.toContain(code);

    const confirmed = await call('confirmSellerEmailCode', { code });
    expect(confirmed.jsonBody).toEqual({ email: 'maker@example.test', verified: true });
    expect((await database.findById<any>('users', 'u1')).emailVerifiedAt).toBeTruthy();
    expect((await call('sellerEmailVerificationStatus')).jsonBody.verified).toBe(true);
    // Once confirmed, no more codes are sent.
    expect((await call('sendSellerEmailCode')).jsonBody).toEqual({ email: 'maker@example.test', verified: true });
    expect(mocks.emails).toHaveLength(1);
  });

  it('refuses a wrong code, and stops a code working after five wrong tries', async () => {
    await call('sendSellerEmailCode');
    const code = emailedCode();
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const wrong = await call('confirmSellerEmailCode', { code: otherCode(code) });
      expect(wrong.status).toBe(400);
      expect(wrong.jsonBody.error.message).toBe('That code is wrong or has expired. Check the latest email, or ask for a new code.');
    }
    expect((await call('confirmSellerEmailCode', { code: otherCode(code) })).jsonBody.error.message).toBe('Too many wrong codes. Ask for a new one.');
    expect((await call('confirmSellerEmailCode', { code })).status).toBe(400);
    expect((await database.findById<any>('users', 'u1')).emailVerifiedAt).toBeFalsy();
    // A new code works.
    await call('sendSellerEmailCode');
    expect((await call('confirmSellerEmailCode', { code: emailedCode() })).jsonBody.verified).toBe(true);
  });

  it('accepts only the latest code, and only before it expires', async () => {
    await call('sendSellerEmailCode');
    const first = emailedCode();
    await call('sendSellerEmailCode');
    const second = emailedCode();
    if (first !== second) expect((await call('confirmSellerEmailCode', { code: first })).status).toBe(400);
    const [latest] = (await database.findAll<any>('emailVerifications', { filter: { usedAt: null } }));
    await database.update('emailVerifications', latest.id, { expiresAt: new Date(Date.now() - 1000).toISOString() });
    expect((await call('confirmSellerEmailCode', { code: second })).status).toBe(400);
    expect((await database.findById<any>('users', 'u1')).emailVerifiedAt).toBeFalsy();
  });

  it('sends at most five codes an hour', async () => {
    for (let count = 1; count <= 5; count += 1) expect((await call('sendSellerEmailCode')).status).toBe(202);
    const sixth = await call('sendSellerEmailCode');
    expect(sixth.status).toBe(429);
    expect(sixth.jsonBody.error.message).toBe('Too many codes were sent. Try again in an hour.');
    expect(mocks.emails).toHaveLength(5);
  });

  it.each([['12345'], ['1234567'], ['12a456'], ['']])('refuses %j as a code', async (code) => {
    await call('sendSellerEmailCode');
    expect((await call('confirmSellerEmailCode', { code })).status).toBe(422);
  });

  it('has nothing for admin accounts, which have no store', async () => {
    mocks.identity.current = { id: 'admin', email: 'admin@example.test', role: 'admin' };
    expect((await call('sendSellerEmailCode')).status).toBe(403);
    expect(mocks.emails).toHaveLength(0);
  });
});

describe('setting up a store', () => {
  it('needs a confirmed email address first', async () => {
    const refused = await call('createSeller', store);
    expect(refused.status).toBe(403);
    expect(refused.jsonBody.error.message).toBe('Confirm your email address before you set up your store.');
    expect(await database.findAll('sellers')).toHaveLength(0);
    await call('sendSellerEmailCode');
    await call('confirmSellerEmailCode', { code: emailedCode() });
    const created = await call('createSeller', store);
    expect(created.status).toBe(201);
    expect(created.jsonBody.seller).toMatchObject({ displayName: 'Clay Corner', contactName: 'Ana Ruiz' });
  });

  it('leaves stores from before this as they are', async () => {
    await database.create('sellers', { id: 's1', userId: 'u1', displayName: 'Old Studio', storefrontSlug: 'old-studio', currency: 'usd' });
    await database.update('users', 'u1', { role: 'seller', sellerId: 's1' });
    mocks.identity.current = { id: 'u1', email: 'maker@example.test', role: 'seller', sellerId: 's1' };
    const updated = await call('createSeller', { ...store, storefrontSlug: 'old-studio' });
    expect(updated.status).toBe(200);
    expect(updated.jsonBody.seller.displayName).toBe('Clay Corner');
  });
});
