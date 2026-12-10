import type { HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { handleError } from '../errors/errorHandler.js';
import { getLogger } from '../logger.js';

const logger = getLogger('http');

export function httpHandler(
  handler: (request: HttpRequest, context: InvocationContext) => Promise<HttpResponseInit>,
) {
  return async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const startedAt = Date.now();
    let response: HttpResponseInit;
    try {
      response = await handler(request, context);
    } catch (error) {
      response = handleError(error, context);
    }
    logger.info({
      method: request.method,
      path: new URL(request.url).pathname,
      status: response.status ?? 200,
      durationMs: Date.now() - startedAt,
      invocationId: context.invocationId,
    }, 'HTTP request completed');
    return response;
  };
}
