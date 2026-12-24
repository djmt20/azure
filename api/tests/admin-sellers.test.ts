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
      defaultFeeRate: 0.1,
      total: 2,
      items: [
        { id: 's2', name: 'Ben Weaver', contactName: null, email: 'ben@example.test', storefront: 'Loom & Thread', storefrontSlug: 'loom-thread', feeRate: null, createdAt: '2026-12-20T00:00:00.000Z' },
        { id: 's1', name: 'Ada Potter', contactName: null, email: 'ada@example.test', storefront: 'Clay Corner', storefrontSlug: 'clay-corner', feeRate: null, createdAt: '2026-12-01T00:00:00.000Z' },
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

  describe('fee', () => {
    const save = (id: string, body: unknown) => mocks.handlers.get('saveSellerFee')!({
      method: 'PUT', url: `http://localhost/api/manage/sellers/${id}/fee`, query: new URLSearchParams(), params: { id }, headers: new Headers(), json: async () => body,
    }, { invocationId: 'test' });
    const s1 = '00000000-0000-4000-8000-000000000001';

    beforeEach(async () => {
      await database.create('sellers', { id: s1, userId: 'u1', displayName: 'Fee Studio', storefrontSlug: 'fee-studio', currency: 'usd', createdAt: '2026-12-22T00:00:00.000Z' });
    });

    it('lists each seller\'s fee, empty for the default, with the default itself', async () => {
      const { jsonBody } = await list();
      expect(jsonBody.defaultFeeRate).toBe(0.1);
      expect(jsonBody.items.find((item: any) => item.id === s1).feeRate).toBeNull();
    });

    it('saves a percentage as a fraction, and an empty one as the default', async () => {
      const response = await save(s1, { feePercent: 8.5 });
      expect(response.status).toBe(200);
      expect(response.jsonBody).toMatchObject({ seller: { id: s1, name: 'Ada Potter', email: 'ada@example.test', storefront: 'Fee Studio', feeRate: 0.085 }, defaultFeeRate: 0.1 });
      expect((await database.findById<any>('sellers', s1)).feeRate).toBe(0.085);
      expect((await save(s1, { feePercent: 0 })).jsonBody.seller.feeRate).toBe(0);
      expect((await save(s1, { feePercent: 12.25 })).jsonBody.seller.feeRate).toBe(0.1225);
      expect((await save(s1, { feePercent: null })).jsonBody.seller.feeRate).toBeNull();
    });

    it.each([[100], [-1], [1.234], ['10'], [undefined]])('refuses %s', async (feePercent) => {
      expect((await save(s1, { feePercent })).status).toBe(422);
      expect((await database.findById<any>('sellers', s1)).feeRate).toBeUndefined();
    });

    it('lets only an admin change it', async () => {
      mocks.role.current = 'seller';
      expect((await save(s1, { feePercent: 1 })).status).toBe(403);
      expect((await database.findById<any>('sellers', s1)).feeRate).toBeUndefined();
    });

    it('says so for a seller that does not exist', async () => {
      expect((await save('00000000-0000-4000-8000-000000000099', { feePercent: 1 })).status).toBe(404);
    });
  });

  describe('contact name', () => {
    const save = (id: string, body: unknown) => mocks.handlers.get('saveAdminSellerContact')!({
      method: 'PUT', url: `http://localhost/api/manage/sellers/${id}/contact`, query: new URLSearchParams(), params: { id }, headers: new Headers(), json: async () => body,
    }, { invocationId: 'test' });
    const s1 = '00000000-0000-4000-8000-000000000001';

    beforeEach(async () => {
      await database.create('sellers', { id: s1, userId: 'u1', displayName: 'Contact Studio', storefrontSlug: 'contact-studio', currency: 'usd', createdAt: '2026-12-22T00:00:00.000Z' });
    });

    it('saves it trimmed, lists it, and clears it when empty', async () => {
      const response = await save(s1, { contactName: '  Ana Ruiz ' });
      expect(response.status).toBe(200);
      expect(response.jsonBody.seller).toMatchObject({ id: s1, storefront: 'Contact Studio', contactName: 'Ana Ruiz', email: 'ada@example.test' });
      expect((await list()).jsonBody.items.find((item: any) => item.id === s1).contactName).toBe('Ana Ruiz');
      expect((await save(s1, { contactName: '' })).jsonBody.seller.contactName).toBeNull();
      expect((await database.findById<any>('sellers', s1)).contactName).toBeNull();
    });

    it.each([['a name over 100 characters', { contactName: 'x'.repeat(101) }], ['no name at all', {}], ['a number', { contactName: 7 }]])('refuses %s', async (_, body) => {
      expect((await save(s1, body)).status).toBe(422);
      expect((await database.findById<any>('sellers', s1)).contactName).toBeUndefined();
    });

    it('lets only an admin change someone else\'s', async () => {
      mocks.role.current = 'seller';
      expect((await save(s1, { contactName: 'Mallory' })).status).toBe(403);
      expect((await database.findById<any>('sellers', s1)).contactName).toBeUndefined();
    });

    it('says so for a seller that does not exist', async () => {
      expect((await save('00000000-0000-4000-8000-000000000099', { contactName: 'Ana' })).status).toBe(404);
    });
  });

  it('takes no query', async () => {
    expect((await list(new URLSearchParams({ limit: '1' }))).status).toBe(422);
  });
});
