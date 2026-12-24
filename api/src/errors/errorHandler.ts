import type { HttpResponseInit, InvocationContext } from '@azure/functions';
import { ZodError } from 'zod';
import { AppError } from './AppError.js';
import { getLogger } from '../logger.js';

const logger = getLogger('errors');

/**
 * Only the local test site shows what went wrong. Anywhere else, visitors get a plain message, because database and
 * Stripe errors can reveal how the marketplace is built; the details still go to the logs.
 */
const showDetails = () => process.env.AZURE_FUNCTIONS_ENVIRONMENT === 'Development';

export function handleError(error: unknown, context: InvocationContext): HttpResponseInit {
  if (error instanceof AppError) {
    logger.warn({ err: error, code: error.code, invocationId: context.invocationId }, error.message);
    return {
      status: error.statusCode,
      jsonBody: {
        error: {
          code: error.code,
          message: error.message,
          details: error.details ?? null,
        },
      },
    };
  }

  if (error instanceof ZodError) {
    const details = error.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    }));
    logger.warn({ details, invocationId: context.invocationId }, 'Request validation failed');
    return {
      status: 422,
      jsonBody: {
        error: { code: 'VALIDATION_ERROR', message: 'Request validation failed', details },
      },
    };
  }

  const err = error instanceof Error ? error : new Error(String(error));
  logger.error({ err, invocationId: context.invocationId }, 'Unhandled request error');
  return {
    status: 500,
    jsonBody: {
      error: {
        code: 'INTERNAL_ERROR',
        message: showDetails() ? err.message : 'An internal error occurred',
        details: null,
      },
    },
  };
}
