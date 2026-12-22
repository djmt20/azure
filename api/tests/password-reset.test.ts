import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JwtAuthService } from '../src/services/auth.js';
import { InMemoryDatabaseService } from '../src/services/database.js';

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (request: unknown, context: unknown) => Promise<any>>(),
  services: { current: {} as any },
  sendEmail: vi.fn(),
}));
vi.mock('@azure/functions', () => ({ app: { http: (name: string, options: any) => mocks.handlers.set(name, options.handler) } }));
vi.mock('../src/services/email.js', () => ({ sendEmail: mocks.sendEmail }));
vi.mock('../src/services/registry.js', () => ({ getServices: () => mocks.services.current }));
await import('../src/functions/passwordReset.js');

const send = (name: string, body: unknown) => mocks.handlers.get(name)!({
  method: 'POST', url: 'http://localhost/api/test', query: new URLSearchParams(), params: {}, headers: new Headers(), json: async () => body,
}, { invocationId: 'test' });
const ask = (email: string, language?: string) => send('requestPasswordReset', { email, ...(language ? { language } : {}) });
const emails = () => mocks.sendEmail.mock.calls.map(([message]) => message);
/** The code in the link of the last email sent. */
const lastToken = () => new URL(/https:\S+/.exec(emails().at(-1).text)![0]).searchParams.get('token')!;

const oldPassword = 'the-old-password-123';
const newPassword = 'a-brand-new-password-456';
let database: InMemoryDatabaseService;
let auth: JwtAuthService;

beforeEach(async () => {
  vi.stubEnv('AZURE_FUNCTIONS_ENVIRONMENT', 'Development');
  vi.stubEnv('AUTH_JWT_SECRET', 'test-secret-for-marketplace-auth');
  vi.stubEnv('PUBLIC_APP_URL', 'https://shop.example/');
  database = new InMemoryDatabaseService();
  auth = new JwtAuthService(database);
  mocks.services.current = { database, auth };
  mocks.sendEmail.mockReset().mockResolvedValue(true);
  await auth.register({ email: 'maker@example.test', password: oldPassword, displayName: 'Maker' });
  await database.create('adminUsers', { email: 'admin@example.test', displayName: 'Admin', passwordHash: 'salt:hash' });
});
afterEach(() => { vi.unstubAllEnvs(); });

describe('password reset', () => {
  it('emails a link that works for an hour, and keeps only a hash of its code', async () => {
    const response = await ask('Maker@Example.test');
    expect(response).toMatchObject({ status: 202, jsonBody: { sent: true } });
    expect(emails()).toHaveLength(1);
    expect(emails()[0]).toMatchObject({ to: ['maker@example.test'], subject: 'Reset your Hearth & Hand password' });
    expect(emails()[0].text).toContain('within 60 minutes');
    expect(emails()[0].text).toMatch(/https:\/\/shop\.example\/reset-password\?token=[\w-]{43}\n/);
    const [reset] = await database.findAll<any>('passwordResets');
    const token = lastToken();
    expect(reset.tokenHash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(JSON.stringify(reset)).not.toContain(token);
    const minutes = (new Date(reset.expiresAt).getTime() - Date.now()) / 60000;
    expect(minutes).toBeGreaterThan(59);
    expect(minutes).toBeLessThanOrEqual(60);
  });

  it('answers the same for an unknown email or an admin, and emails nobody', async () => {
    for (const email of ['nobody@example.test', 'admin@example.test']) {
      expect(await ask(email)).toMatchObject({ status: 202, jsonBody: { sent: true } });
    }
    expect(mocks.sendEmail).not.toHaveBeenCalled();
    expect(await database.findAll('passwordResets')).toHaveLength(0);
  });

  it('writes in the language of the page, or else the one saved for the account', async () => {
    await ask('maker@example.test', 'fr');
    expect(emails()[0].subject).toBe('Réinitialiser votre mot de passe Hearth & Hand');
    expect(emails()[0].text).toContain('d’ici 60\u00a0minutes');
    const user = await database.findOne<any>('users', { email: 'maker@example.test' });
    await database.update('users', user.id, { language: 'fr' });
    await ask('maker@example.test');
    expect(emails()[1].subject).toContain('Réinitialiser');
  });

  it('sets the new password and signs in, once, and makes older links useless too', async () => {
    await ask('maker@example.test');
    const older = lastToken();
    await ask('maker@example.test');
    const response = await send('resetPassword', { token: lastToken(), password: newPassword });
    expect(response.status).toBe(200);
    expect(response.jsonBody).toMatchObject({ user: { email: 'maker@example.test' }, expiresIn: 3600 });
    expect(response.jsonBody.user).not.toHaveProperty('passwordHash');
    expect(auth.authenticate({ headers: new Headers({ authorization: `Bearer ${response.jsonBody.token}` }) } as never).email).toBe('maker@example.test');
    await expect(auth.login({ email: 'maker@example.test', password: oldPassword })).rejects.toThrow('Invalid email or password');
    await expect(auth.login({ email: 'maker@example.test', password: newPassword })).resolves.toBeTruthy();
    for (const token of [lastToken(), older]) {
      const again = await send('resetPassword', { token, password: 'yet-another-password-789' });
      expect(again.status).toBe(400);
      expect(again.jsonBody.error.message).toBe('This reset link has expired or was already used. Ask for a new one.');
    }
    await expect(auth.login({ email: 'maker@example.test', password: newPassword })).resolves.toBeTruthy();
  });

  it('refuses an expired link, an unknown one, and a short password', async () => {
    await ask('maker@example.test');
    const [reset] = await database.findAll<any>('passwordResets');
    expect((await send('resetPassword', { token: lastToken(), password: 'too-short' })).status).toBe(422);
    await database.update('passwordResets', reset.id, { expiresAt: new Date(Date.now() - 1000).toISOString() });
    expect((await send('resetPassword', { token: lastToken(), password: newPassword })).status).toBe(400);
    expect((await send('resetPassword', { token: 'x'.repeat(43), password: newPassword })).status).toBe(400);
    await expect(auth.login({ email: 'maker@example.test', password: oldPassword })).resolves.toBeTruthy();
  });

  it('sends at most 3 links an hour for an account', async () => {
    for (let count = 0; count < 5; count += 1) expect((await ask('maker@example.test')).status).toBe(202);
    expect(emails()).toHaveLength(3);
  });

  it('still answers when the email cannot be sent', async () => {
    mocks.sendEmail.mockRejectedValue(new Error('mail service down'));
    expect((await ask('maker@example.test')).status).toBe(202);
  });
});
