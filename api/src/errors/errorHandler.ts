import type { HttpResponseInit, InvocationContext } from '@azure/functions';
import { ZodError } from 'zod';
import { AppError } from './AppError.js';
import { getLogger } from '../logger.js';

const logger = getLogger('errors');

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
        message: process.env.NODE_ENV === 'production' ? 'An internal error occurred' : err.message,
        details: null,
      },
    },
  };
}
