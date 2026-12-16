import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import { JOB_STATUSES } from '@festatoon/shared';
import {
  InMemoryOperatorRepository,
  type OperatorRepository,
} from './repositories/operator.repository.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerEventRoutes } from './routes/events.js';
import { AuthService, type AuthServiceConfig } from './services/auth.service.js';

export interface BuildServerOptions {
  repository?: OperatorRepository;
  authConfig?: Partial<AuthServiceConfig>;
  authRateLimitMax?: number;
  authRateLimitTimeWindow?: string | number;
}

/**
 * Constrói e configura a instância do servidor Fastify com CORS, autenticação e rotas de eventos.
 */
export function buildServer(options?: BuildServerOptions): FastifyInstance {
  const app = Fastify({
    logger: process.env.NODE_ENV !== 'test',
  });

  const repository = options?.repository ?? new InMemoryOperatorRepository();
  const authService = new AuthService(repository, options?.authConfig);

  app.register(cors, {
    origin: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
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
      statuses: JOB_STATUSES,
    };
  });

  app.register(
    async (instance) => {
      await registerAuthRoutes(instance, {
        authService,
        rateLimitMax: options?.authRateLimitMax,
        rateLimitTimeWindow: options?.authRateLimitTimeWindow,
      });
    },
    { prefix: '/v1/auth' },
  );

  app.register(
    async (instance) => {
      await registerEventRoutes(instance, {
        repository,
        authService,
      });
    },
    { prefix: '/v1/events' },
  );

  return app;
}
