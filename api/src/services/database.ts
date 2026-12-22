import { Pool, type PoolClient, type PoolConfig } from 'pg';
import { DefaultAzureCredential } from '@azure/identity';
import type { QueryResultRow } from 'pg';
import { getLogger } from '../logger.js';

export interface QueryOptions {
  limit?: number;
  offset?: number;
  orderBy?: string;
  orderDirection?: 'asc' | 'desc';
  filter?: Record<string, unknown>;
}

export interface IDatabaseService {
  findAll<T>(collection: string, options?: QueryOptions): Promise<T[]>;
  findById<T>(collection: string, id: string): Promise<T | null>;
  findOne<T>(collection: string, filter: Record<string, unknown>): Promise<T | null>;
  create<T extends { id?: string }>(collection: string, data: T): Promise<T>;
  update<T>(collection: string, id: string, data: Partial<T>): Promise<T | null>;
  delete(collection: string, id: string): Promise<boolean>;
  count(collection: string, filter?: Record<string, unknown>): Promise<number>;
  healthCheck(): Promise<boolean>;
  transaction<T>(fn: (trx: IDatabaseService) => Promise<T>): Promise<T>;
}

const tables: Record<string, string> = {
  user: 'users', users: 'users',
  adminUser: 'admin_users', adminUsers: 'admin_users',
  seller: 'sellers', sellers: 'sellers',
  product: 'products', products: 'products',
  productVariant: 'product_variants', productVariants: 'product_variants',
  cart: 'carts', carts: 'carts',
  cartItem: 'cart_items', cartItems: 'cart_items',
  order: 'orders', orders: 'orders',
  orderItem: 'order_items', orderItems: 'order_items',
  checkoutSession: 'checkout_sessions', checkoutSessions: 'checkout_sessions',
  checkoutSessionItem: 'checkout_session_items', checkoutSessionItems: 'checkout_session_items',
  stripeEvent: 'stripe_events', stripeEvents: 'stripe_events',
  passwordReset: 'password_resets', passwordResets: 'password_resets',
};

const managedFields = new Set(['id', 'createdAt', 'updatedAt']);

export function toSnake(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

export function toCamel(value: string): string {
  return value.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

function keysToSnake(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [toSnake(key), item]));
}

function keysToCamel(row: QueryResultRow): Record<string, unknown> {
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [toCamel(key), value]));
}

function tableName(collection: string): string {
  const name = tables[collection];
  if (!name) throw new Error(`Unsupported database collection '${collection}'`);
  return name;
}

function whereClause(filter: Record<string, unknown>, startAt = 1): { sql: string; values: unknown[] } {
  const entries = Object.entries(filter);
  return {
    // Numbered by position, so every entry takes a number even when IS NULL does not use it.
    sql: entries.length
      ? ` WHERE ${entries.map(([key, value], index) => `"${toSnake(key)}" ${value === null ? `IS NULL AND $${startAt + index}::text IS NULL` : `= $${startAt + index}`}`).join(' AND ')}`
      : '',
    values: entries.map(([, value]) => value),
  };
}

export class PostgresDatabaseService implements IDatabaseService {
  constructor(private readonly pool: Pool) {}

  async findAll<T>(collection: string, options: QueryOptions = {}): Promise<T[]> {
    const table = tableName(collection);
    const { sql, values } = whereClause(options.filter ?? {});
    const orderBy = options.orderBy ? ` ORDER BY "${toSnake(options.orderBy)}" ${(options.orderDirection ?? 'asc').toUpperCase()}` : '';
    const limit = options.limit === undefined ? '' : ` LIMIT ${Math.max(1, Math.min(500, options.limit))}`;
    const offset = options.offset === undefined ? '' : ` OFFSET ${Math.max(0, options.offset)}`;
    const result = await this.pool.query(`SELECT * FROM "${table}"${sql}${orderBy}${limit}${offset}`, values);
    return result.rows.map((row) => keysToCamel(row) as T);
  }

  async findById<T>(collection: string, id: string): Promise<T | null> {
    const result = await this.pool.query(`SELECT * FROM "${tableName(collection)}" WHERE id = $1 LIMIT 1`, [id]);
    return result.rows[0] ? keysToCamel(result.rows[0]) as T : null;
  }

  async findOne<T>(collection: string, filter: Record<string, unknown>): Promise<T | null> {
    const { sql, values } = whereClause(filter);
    const result = await this.pool.query(`SELECT * FROM "${tableName(collection)}"${sql} LIMIT 1`, values);
    return result.rows[0] ? keysToCamel(result.rows[0]) as T : null;
  }

  async create<T extends { id?: string }>(collection: string, data: T): Promise<T> {
    const valuesObject = keysToSnake(Object.fromEntries(
      Object.entries(data).filter(([key]) => !managedFields.has(key)),
    ));
    if (data.id) valuesObject.id = data.id;
    const columns = Object.keys(valuesObject);
    const params = columns.map((_, index) => `$${index + 1}`);
    const result = await this.pool.query(
      `INSERT INTO "${tableName(collection)}" (${columns.map((key) => `"${key}"`).join(', ')}) VALUES (${params.join(', ')}) RETURNING *`,
      Object.values(valuesObject),
    );
    return keysToCamel(result.rows[0]) as T;
  }

  async update<T>(collection: string, id: string, data: Partial<T>): Promise<T | null> {
    const valuesObject = keysToSnake(Object.fromEntries(
      Object.entries(data as Record<string, unknown>).filter(([key]) => !managedFields.has(key)),
    ));
    valuesObject.updated_at = new Date().toISOString();
    const columns = Object.keys(valuesObject);
    const assignments = columns.map((key, index) => `"${key}" = $${index + 1}`);
    const result = await this.pool.query(
      `UPDATE "${tableName(collection)}" SET ${assignments.join(', ')} WHERE id = $${columns.length + 1} RETURNING *`,
      [...Object.values(valuesObject), id],
    );
    return result.rows[0] ? keysToCamel(result.rows[0]) as T : null;
  }

  async delete(collection: string, id: string): Promise<boolean> {
    const result = await this.pool.query(`DELETE FROM "${tableName(collection)}" WHERE id = $1`, [id]);
    return (result.rowCount ?? 0) > 0;
  }

  async count(collection: string, filter: Record<string, unknown> = {}): Promise<number> {
    const { sql, values } = whereClause(filter);
    const result = await this.pool.query(`SELECT COUNT(*) AS count FROM "${tableName(collection)}"${sql}`, values);
    return Number(result.rows[0].count);
  }

  async healthCheck(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async transaction<T>(fn: (trx: IDatabaseService) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(new TransactionDatabaseService(client));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

class TransactionDatabaseService extends PostgresDatabaseService {
  constructor(private readonly client: PoolClient) {
    super({ query: (...args: Parameters<Pool['query']>) => client.query(...args) } as Pool);
  }
}

export class InMemoryDatabaseService implements IDatabaseService {
  private readonly collections = new Map<string, Map<string, Record<string, unknown>>>();

  private collection(name: string) {
    const table = tableName(name);
    let items = this.collections.get(table);
    if (!items) {
      items = new Map();
      this.collections.set(table, items);
    }
    return items;
  }

  async findAll<T>(collection: string, options: QueryOptions = {}): Promise<T[]> {
    let rows = [...this.collection(collection).values()];
    if (options.filter) {
      rows = rows.filter((row) => Object.entries(options.filter!).every(([key, value]) => (value === null ? row[key] == null : row[key] === value)));
    }
    if (options.orderBy) {
      const key = options.orderBy;
      const direction = options.orderDirection === 'desc' ? -1 : 1;
      rows.sort((a, b) => String(a[key] ?? '').localeCompare(String(b[key] ?? '')) * direction);
    }
    return rows.slice(options.offset ?? 0, (options.offset ?? 0) + (options.limit ?? rows.length)) as T[];
  }

  async findById<T>(collection: string, id: string): Promise<T | null> {
    return (this.collection(collection).get(id) as T | undefined) ?? null;
  }

  async findOne<T>(collection: string, filter: Record<string, unknown>): Promise<T | null> {
    return (await this.findAll<T>(collection, { filter, limit: 1 }))[0] ?? null;
  }

  async create<T extends { id?: string }>(collection: string, data: T): Promise<T> {
    const id = data.id ?? crypto.randomUUID();
    const now = new Date().toISOString();
    const row = { ...data, id, createdAt: (data as Record<string, unknown>).createdAt ?? now, updatedAt: now };
    this.collection(collection).set(id, row);
    return row;
  }

  async update<T>(collection: string, id: string, data: Partial<T>): Promise<T | null> {
    const items = this.collection(collection);
    const current = items.get(id);
    if (!current) return null;
    const updated = { ...current, ...data, id, updatedAt: new Date().toISOString() };
    items.set(id, updated);
    return updated as T;
  }

  async delete(collection: string, id: string): Promise<boolean> {
    return this.collection(collection).delete(id);
  }

  async count(collection: string, filter: Record<string, unknown> = {}): Promise<number> {
    return (await this.findAll(collection, { filter })).length;
  }

  async healthCheck(): Promise<boolean> {
    return true;
  }

  async transaction<T>(fn: (trx: IDatabaseService) => Promise<T>): Promise<T> {
    return fn(this);
  }
}

export function createPostgresDatabase(): IDatabaseService {
  const development = process.env.AZURE_FUNCTIONS_ENVIRONMENT === 'Development';
  let poolConfig: PoolConfig;
  if (development) {
    const connectionString = process.env.DATABASE_URL ??
      'postgresql://marketplace:marketplace@localhost:5432/marketplace';
    poolConfig = { connectionString, connectionTimeoutMillis: 2500, idleTimeoutMillis: 10000 };
  } else {
    const host = process.env.PGHOST;
    const database = process.env.PGDATABASE;
    const user = process.env.PGUSER;
    if (!host || !database || !user) {
      throw new Error('PGHOST, PGDATABASE, and PGUSER are required outside Development');
    }
    const credential = new DefaultAzureCredential();
    poolConfig = {
      host,
      database,
      user,
      port: Number(process.env.PGPORT ?? 5432),
      ssl: { rejectUnauthorized: true },
      password: async () => (await credential.getToken('https://ossrdbms-aad.database.windows.net/.default'))?.token ?? '',
      connectionTimeoutMillis: 5000,
    };
  }
  const primary = new PostgresDatabaseService(new Pool(poolConfig));
  if (!development) return primary;

  const fallback = new InMemoryDatabaseService();
  const logger = getLogger('database');
  const invoke = async <T>(operation: () => Promise<T>, localFallback: () => Promise<T>): Promise<T> => {
    try {
      return await operation();
    } catch (error) {
      logger.warn({ err: error }, 'Local PostgreSQL unavailable; using in-memory database');
      return localFallback();
    }
  };
  return {
    findAll: (collection, options) => invoke(() => primary.findAll(collection, options), () => fallback.findAll(collection, options)),
    findById: (collection, id) => invoke(() => primary.findById(collection, id), () => fallback.findById(collection, id)),
    findOne: (collection, filter) => invoke(() => primary.findOne(collection, filter), () => fallback.findOne(collection, filter)),
    create: (collection, data) => invoke(() => primary.create(collection, data), () => fallback.create(collection, data)),
    update: (collection, id, data) => invoke(() => primary.update(collection, id, data), () => fallback.update(collection, id, data)),
    delete: (collection, id) => invoke(() => primary.delete(collection, id), () => fallback.delete(collection, id)),
    count: (collection, filter) => invoke(() => primary.count(collection, filter), () => fallback.count(collection, filter)),
    healthCheck: () => primary.healthCheck(),
    transaction: (fn) => invoke(() => primary.transaction(fn), () => fallback.transaction(fn)),
  };
}
