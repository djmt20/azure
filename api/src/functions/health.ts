import { app } from '@azure/functions';
import { emptyQuerySchema } from '../../../shared/schemas/validation.js';
import { getServices } from '../services/registry.js';
import { validateQuery } from '../middleware/validateRequest.js';
import { httpHandler } from '../middleware/httpHandler.js';

app.http('health', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'health',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const { database, storage } = getServices();
    const [databaseHealthy, storageHealthy] = await Promise.all([
      database.healthCheck().catch(() => false),
      storage.healthCheck().catch(() => false),
    ]);
    const healthy = databaseHealthy && storageHealthy;
    return {
      status: healthy ? 200 : 503,
      jsonBody: {
        status: healthy ? 'healthy' : databaseHealthy || storageHealthy ? 'degraded' : 'unhealthy',
        services: { database: databaseHealthy, blobStorage: storageHealthy },
      },
    };
  }),
});
