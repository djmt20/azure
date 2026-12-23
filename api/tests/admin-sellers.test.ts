import { readdirSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InMemoryDatabaseService } from '../src/services/database.js';
import { UnauthorizedError } from '../src/errors/errorTypes.js';

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (request: unknown, context: unknown) => Promise<any>>(),
  services: { current: {} as any },
  role: { current: 'admin' as string | null },
}));
vi.mock('@azure/functions', () => ({ app: { http: (name: string, options: any) => mocks.handlers.set(name, options.handler) } }));
vi.mock('../src/services/registry.js', () => ({ getServices: () => mocks.services.current }));
await import('../src/functions/adminSellers.js');

const list = (query = new URLSearchParams()) => mocks.handlers.get('listAdminSellers')!({
  method: 'GET', url: 'http://localhost/api/manage/sellers', query, params: {}, headers: new Headers(),
}, { invocationId: 'test' });
let database: InMemoryDatabaseService;

beforeEach(async () => {
  database = new InMemoryDatabaseService();
  mocks.role.current = 'admin';
  mocks.services.current = {
    database,
    auth: { authenticate: () => {
      if (!mocks.role.current) throw new UnauthorizedError();
      return { id: 'someone', email: 'someone@example.test', displayName: 'Someone', role: mocks.role.current };
    } },
  };
  await database.create('users', { id: 'u1', email: 'ada@example.test', displayName: 'Ada Potter', passwordHash: 'x', role: 'seller' });
  await database.create('users', { id: 'u2', email: 'ben@example.test', displayName: 'Ben Weaver', passwordHash: 'x', role: 'seller' });
  await database.create('users', { id: 'u3', email: 'shopper@example.test', displayName: 'Just Shopping', passwordHash: 'x', role: 'shopper' });
  await database.create('sellers', { id: 's1', userId: 'u1', displayName: 'Clay Corner', storefrontSlug: 'clay-corner', currency: 'usd', createdAt: '2026-12-01T00:00:00.000Z' });
  await database.create('sellers', { id: 's2', userId: 'u2', displayName: 'Loom & Thread', storefrontSlug: 'loom-thread', currency: 'cad', createdAt: '2026-12-20T00:00:00.000Z' });
});

describe('admin seller list', () => {
  it('lists every seller, newest first, with the name and email of their account', async () => {
    const response = await list();
    expect(response.status).toBe(200);
    expect(response.jsonBody).toEqual({
      total: 2,
      items: [
        { id: 's2', name: 'Ben Weaver', email: 'ben@example.test', storefront: 'Loom & Thread', storefrontSlug: 'loom-thread', createdAt: '2026-12-20T00:00:00.000Z' },
        { id: 's1', name: 'Ada Potter', email: 'ada@example.test', storefront: 'Clay Corner', storefrontSlug: 'clay-corner', createdAt: '2026-12-01T00:00:00.000Z' },
      ],
    });
    expect(JSON.stringify(response.jsonBody)).not.toContain('passwordHash');
  });

  it.each([['seller', 403], ['shopper', 403], [null, 401]])('refuses a %s', async (role, status) => {
    mocks.role.current = role;
    expect((await list()).status).toBe(status);
  });

  it('uses no route that Azure Functions keeps for itself', () => {
    // A route starting with admin is refused when the host starts, so the function would not exist.
    const folder = new URL('../src/functions/', import.meta.url);
    const routes = readdirSync(folder).flatMap((file) => [...readFileSync(new URL(file, folder), 'utf8').matchAll(/route: '([^']*)'/g)].map((match) => match[1]!));
    expect(routes).toContain('manage/sellers');
    expect(routes.filter((route) => /^admin(\/|$)/i.test(route))).toEqual([]);
  });

  it('takes no query', async () => {
    expect((await list(new URLSearchParams({ limit: '1' }))).status).toBe(422);
  });
});
