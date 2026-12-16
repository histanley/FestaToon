import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import { JOB_STATUSES } from '@festatoon/shared';
import {
  MemoryStorageProvider,
  type StorageProvider,
} from './adapters/storage.js';
import { GuestRateLimiter } from './lib/guest-rate-limiter.js';
import {
  InMemoryOperatorRepository,
  type OperatorRepository,
} from './repositories/operator.repository.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerEventRoutes } from './routes/events.js';
import { registerGuestRoutes } from './routes/guest.js';
import { AuthService, type AuthServiceConfig } from './services/auth.service.js';

export interface BuildServerOptions {
  repository?: OperatorRepository;
  storage?: StorageProvider;
  guestRateLimiter?: GuestRateLimiter;
  maxUploadBytes?: number;
  maxImageDimension?: number;
  authConfig?: Partial<AuthServiceConfig>;
  authRateLimitMax?: number;
  authRateLimitTimeWindow?: string | number;
}

/**
 * Constrói e configura a instância do servidor Fastify com CORS, autenticação, eventos e fluxo do convidado.
 */
export function buildServer(options?: BuildServerOptions): FastifyInstance {
  const app = Fastify({
    logger: process.env.NODE_ENV !== 'test',
  });

  const repository = options?.repository ?? new InMemoryOperatorRepository();
  const storage = options?.storage ?? new MemoryStorageProvider();
  const guestRateLimiter = options?.guestRateLimiter ?? new GuestRateLimiter();
  const authService = new AuthService(repository, options?.authConfig);

  app.register(cors, {
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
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

  app.register(
    async (instance) => {
      await registerGuestRoutes(instance, {
        repository,
        storage,
        rateLimiter: guestRateLimiter,
        maxUploadBytes: options?.maxUploadBytes,
        maxImageDimension: options?.maxImageDimension,
      });
    },
    { prefix: '/v1/guest' },
  );

  return app;
}
