import { scryptSync } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { UnauthorizedError, ConflictError } from '../src/errors/errorTypes.js';
import { JwtAuthService } from '../src/services/auth.js';
import { InMemoryDatabaseService } from '../src/services/database.js';

const originalEnvironment = process.env.AZURE_FUNCTIONS_ENVIRONMENT;
const originalSecret = process.env.AUTH_JWT_SECRET;

function requestWithToken(token: string) {
  return {
    headers: { get: (name: string) => name.toLowerCase() === 'authorization' ? `Bearer ${token}` : null },
  } as never;
}

describe('JWT authentication', () => {
  afterEach(() => {
    if (originalEnvironment === undefined) delete process.env.AZURE_FUNCTIONS_ENVIRONMENT;
    else process.env.AZURE_FUNCTIONS_ENVIRONMENT = originalEnvironment;
    if (originalSecret === undefined) delete process.env.AUTH_JWT_SECRET;
    else process.env.AUTH_JWT_SECRET = originalSecret;
  });

  it('registers users without exposing password hashes and authenticates a short-lived JWT', async () => {
    process.env.AZURE_FUNCTIONS_ENVIRONMENT = 'Development';
    process.env.AUTH_JWT_SECRET = 'test-secret-for-marketplace-auth';
    const auth = new JwtAuthService(new InMemoryDatabaseService());
    const user = await auth.register({
      email: 'shopper@example.test',
      password: 'a-strong-password-123',
      displayName: 'Shopper',
    });
    expect(user).not.toHaveProperty('passwordHash');

    const session = await auth.login({ email: user.email, password: 'a-strong-password-123' });
    expect(session.expiresIn).toBe(3600);
    expect(auth.authenticate(requestWithToken(session.token))).toMatchObject({
      id: user.id,
      email: user.email,
      role: 'shopper',
    });
  });

  it('authenticates admin_users without exposing password hashes', async () => {
    process.env.AZURE_FUNCTIONS_ENVIRONMENT = 'Development';
    process.env.AUTH_JWT_SECRET = 'test-secret-for-marketplace-auth';
    const database = new InMemoryDatabaseService();
    const salt = 'test-admin-salt';
    const password = 'a-strong-admin-password';
    await database.create('adminUsers', {
      id: '00000000-0000-4000-8000-000000000401',
      email: 'admin@example.test',
      displayName: 'Marketplace Admin',
      passwordHash: `${salt}:${scryptSync(password, salt, 64).toString('hex')}`,
    });
    const auth = new JwtAuthService(database);

    const session = await auth.login({ email: 'admin@example.test', password });

    expect(session.user).toMatchObject({
      id: '00000000-0000-4000-8000-000000000401',
      email: 'admin@example.test',
      role: 'admin',
    });
    expect(session.user).not.toHaveProperty('passwordHash');
    expect(auth.authenticate(requestWithToken(session.token))).toMatchObject({ role: 'admin' });
  });

  it('rejects duplicate registrations and invalid token signatures', async () => {
    process.env.AZURE_FUNCTIONS_ENVIRONMENT = 'Development';
    process.env.AUTH_JWT_SECRET = 'test-secret-for-marketplace-auth';
    const auth = new JwtAuthService(new InMemoryDatabaseService());
    await auth.register({
      email: 'shopper@example.test',
      password: 'a-strong-password-123',
      displayName: 'Shopper',
    });
    await expect(auth.register({
      email: 'shopper@example.test',
      password: 'another-strong-password',
      displayName: 'Shopper',
    })).rejects.toBeInstanceOf(ConflictError);
    await expect(auth.login({ email: 'shopper@example.test', password: 'incorrect-password' }))
      .rejects.toBeInstanceOf(UnauthorizedError);
    expect(() => auth.authenticate(requestWithToken('abc.def.invalid')))
      .toThrow(UnauthorizedError);
  });
});
