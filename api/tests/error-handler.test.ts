import { afterEach, describe, expect, it } from 'vitest';
import { handleError } from '../src/errors/errorHandler.js';
import { ForbiddenError } from '../src/errors/errorTypes.js';

const saved = process.env.AZURE_FUNCTIONS_ENVIRONMENT;
const context = { invocationId: 'test' } as Parameters<typeof handleError>[1];
const databaseError = new Error('insert or update on table "carts" violates foreign key constraint "carts_user_id_foreign"');

afterEach(() => {
  if (saved === undefined) delete process.env.AZURE_FUNCTIONS_ENVIRONMENT;
  else process.env.AZURE_FUNCTIONS_ENVIRONMENT = saved;
});

describe('unexpected errors', () => {
  it.each([['the live site, which sets no environment', undefined], ['any environment but Development', 'Production']])('show only a plain message on %s', (_, environment) => {
    if (environment === undefined) delete process.env.AZURE_FUNCTIONS_ENVIRONMENT;
    else process.env.AZURE_FUNCTIONS_ENVIRONMENT = environment;
    const response = handleError(databaseError, context);
    expect(response.status).toBe(500);
    expect(response.jsonBody).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'An internal error occurred', details: null } });
    expect(JSON.stringify(response.jsonBody)).not.toContain('carts');
  });

  it('show what went wrong on the local test site', () => {
    process.env.AZURE_FUNCTIONS_ENVIRONMENT = 'Development';
    expect(handleError(databaseError, context).jsonBody.error.message).toBe(databaseError.message);
  });

  it('leave the messages written for people as they are, everywhere', () => {
    delete process.env.AZURE_FUNCTIONS_ENVIRONMENT;
    const response = handleError(new ForbiddenError('Admin accounts cannot buy. Sign in with a customer account to shop.'), context);
    expect(response.status).toBe(403);
    expect(response.jsonBody.error.message).toBe('Admin accounts cannot buy. Sign in with a customer account to shop.');
  });
});
