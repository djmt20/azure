import { afterEach, describe, expect, it } from 'vitest';
import { createPostgresDatabase, PostgresDatabaseService } from '../src/services/database.js';

const saved = { environment: process.env.AZURE_FUNCTIONS_ENVIRONMENT, url: process.env.DATABASE_URL };

afterEach(() => {
  process.env.AZURE_FUNCTIONS_ENVIRONMENT = saved.environment;
  process.env.DATABASE_URL = saved.url;
  if (saved.environment === undefined) delete process.env.AZURE_FUNCTIONS_ENVIRONMENT;
  if (saved.url === undefined) delete process.env.DATABASE_URL;
});

describe('the local database', () => {
  it('reports database errors, with no in-memory stand-in to hide them', async () => {
    process.env.AZURE_FUNCTIONS_ENVIRONMENT = 'Development';
    // Nothing listens on port 1, so every query fails.
    process.env.DATABASE_URL = 'postgresql://marketplace:marketplace@127.0.0.1:1/marketplace';
    const database = createPostgresDatabase();
    expect(database).toBeInstanceOf(PostgresDatabaseService);
    await expect(database.create('carts', { id: '00000000-0000-4000-8000-000000000001', userId: 'nobody' })).rejects.toThrow();
    await expect(database.findAll('products')).rejects.toThrow();
  });
});
