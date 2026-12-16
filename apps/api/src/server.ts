import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import { CARICATURE_JOB_STATUSES } from '@festatoon/shared';

/**
 * Builds and configures the Fastify API server instance.
 */
export function buildServer(): FastifyInstance {
  const app = Fastify({
    logger: process.env.NODE_ENV !== 'test',
  });

  app.register(cors, {
    origin: true,
  });

  app.get('/health', async () => {
    return {
      status: 'ok',
      service: 'festatoon-api',
      timestamp: new Date().toISOString(),
    };
  });

  app.get('/v1/meta/job-statuses', async () => {
    return {
      statuses: CARICATURE_JOB_STATUSES,
    };
  });

  return app;
}
