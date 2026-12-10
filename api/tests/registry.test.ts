import { afterEach, describe, expect, it } from 'vitest';
import { clearServices, getServices } from '../src/services/registry.js';

const originalEnvironment = process.env.AZURE_FUNCTIONS_ENVIRONMENT;
const originalDatabaseUrl = process.env.DATABASE_URL;
const originalStorageConnectionString = process.env.STORAGE_CONNECTION_STRING;
const originalJwtSecret = process.env.AUTH_JWT_SECRET;

describe('service registry', () => {
  afterEach(() => {
    clearServices();
    for (const [key, value] of [
      ['AZURE_FUNCTIONS_ENVIRONMENT', originalEnvironment],
      ['DATABASE_URL', originalDatabaseUrl],
      ['STORAGE_CONNECTION_STRING', originalStorageConnectionString],
      ['AUTH_JWT_SECRET', originalJwtSecret],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('lazily initializes local services without a manual registration step', () => {
    clearServices();
    process.env.AZURE_FUNCTIONS_ENVIRONMENT = 'Development';
    process.env.DATABASE_URL = 'postgresql://marketplace:marketplace@localhost:5432/marketplace';
    process.env.STORAGE_CONNECTION_STRING = 'UseDevelopmentStorage=true';
    delete process.env.AUTH_JWT_SECRET;
    const services = getServices();
    expect(services.database).toBeDefined();
    expect(services.storage).toBeDefined();
    expect(services.auth).toBeDefined();
  });
});
