import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  createCaricatureProviderFromEnv,
  createModerationProviderFromEnv,
  SharpLineArtExtractor,
  type CaricatureProvider,
  type LineArtExtractor,
  type ModerationProvider,
} from '@festatoon/ai-provider';
import { JOB_STATUSES } from '@festatoon/shared';
import { MockEmailProvider, type EmailProvider } from './adapters/email.js';
import { createPaymentProviderFromEnv, type PaymentProvider } from './adapters/payment.js';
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
import { registerBillingRoutes } from './routes/billing.js';
import { registerEventRoutes } from './routes/events.js';
import { registerGalleryRoutes } from './routes/gallery.js';
import { registerGuestRoutes } from './routes/guest.js';
import { registerStreamRoutes } from './routes/stream.js';
import {
  registerOperatorWallRoutes,
  registerPublicWallRoutes,
} from './routes/wall.js';
import { AuthService, type AuthServiceConfig } from './services/auth.service.js';
import {
  InMemoryEventStreamBus,
  type EventStreamBus,
} from './services/event-stream-bus.js';
import {
  InMemoryGenerationQueue,
  type GenerationQueueAdapter,
} from './services/generation-worker.js';
import { MetricsRegistry } from './services/metrics.service.js';
import { RetentionService } from './services/retention.service.js';

export interface ReadinessCheckFn {
  name: string;
  check: () => Promise<boolean>;
}

export interface BuildServerOptions {
  repository?: OperatorRepository;
  storage?: StorageProvider;
  emailProvider?: EmailProvider;
  paymentProvider?: PaymentProvider;
  retentionService?: RetentionService;
  metrics?: MetricsRegistry;
  readinessChecks?: ReadinessCheckFn[];
  guestRateLimiter?: GuestRateLimiter;
  moderationProvider?: ModerationProvider;
  caricatureProvider?: CaricatureProvider;
  lineArtExtractor?: LineArtExtractor;
  eventBus?: EventStreamBus;
  generationQueue?: GenerationQueueAdapter;
  webPublicUrl?: string;
  maxUploadBytes?: number;
  maxImageDimension?: number;
  generationTimeoutMs?: number;
  jobMaxRetries?: number;
  streamHeartbeatIntervalMs?: number;
  authConfig?: Partial<AuthServiceConfig>;
  authRateLimitMax?: number;
  authRateLimitTimeWindow?: string | number;
}

/**
 * Constrói e configura o servidor Fastify com auth, eventos, upload seguro, billing, observabilidade e SSE.
 */
export function buildServer(options?: BuildServerOptions): FastifyInstance {
  const isTestEnv = process.env.NODE_ENV === 'test';
  const app = Fastify({
    logger: isTestEnv
      ? false
      : {
          level: process.env.LOG_LEVEL ?? 'info',
          redact: ['req.headers.authorization', 'body.password', 'body.refreshToken'],
          base: { service: 'festatoon-api', env: process.env.NODE_ENV ?? 'development' },
        },
  });

  const repository = options?.repository ?? new InMemoryOperatorRepository();
  const storage = options?.storage ?? new MemoryStorageProvider();
  const emailProvider = options?.emailProvider ?? new MockEmailProvider();
  const paymentProvider = options?.paymentProvider ?? createPaymentProviderFromEnv();
  const metrics = options?.metrics ?? new MetricsRegistry();
  const retentionService =
    options?.retentionService ?? new RetentionService({ repository, storage });
  const guestRateLimiter = options?.guestRateLimiter ?? new GuestRateLimiter();
  const moderationProvider =
    options?.moderationProvider ?? createModerationProviderFromEnv();
  const caricatureProvider =
    options?.caricatureProvider ?? createCaricatureProviderFromEnv();
  const lineArtExtractor = options?.lineArtExtractor ?? new SharpLineArtExtractor();
  const eventBus = options?.eventBus ?? new InMemoryEventStreamBus();

  const envTimeoutMs = Number(process.env.JOB_GENERATION_TIMEOUT_MS);
  const generationTimeoutMs =
    options?.generationTimeoutMs ??
    (Number.isFinite(envTimeoutMs) && envTimeoutMs > 0 ? envTimeoutMs : 30_000);
  const envRetries = Number(process.env.JOB_MAX_RETRIES);
  const maxRetries =
    options?.jobMaxRetries ?? (Number.isFinite(envRetries) && envRetries >= 0 ? envRetries : 2);

  const generationQueue =
    options?.generationQueue ??
    new InMemoryGenerationQueue({
      repository,
      storage,
      moderationProvider,
      caricatureProvider,
      lineArtExtractor,
      eventBus,
      metrics,
      generationTimeoutMs,
      maxRetries,
    });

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
      uptimeSeconds: metrics.getSnapshot().uptimeSeconds,
      timestamp: new Date().toISOString(),
    };
  });

  app.get('/health/ready', async (_request, reply) => {
    const customChecks = options?.readinessChecks ?? [];
    const results: Record<string, 'ok' | 'fail'> = {
      repository: 'ok',
      storage: 'ok',
    };

    try {
      await repository.findEventByShortCode('__HEALTHCHECK__');
    } catch {
      results.repository = 'fail';
    }

    try {
      await storage.getObject('__healthcheck__.bin');
    } catch {
      results.storage = 'fail';
    }

    for (const checkItem of customChecks) {
      try {
        results[checkItem.name] = (await checkItem.check()) ? 'ok' : 'fail';
      } catch {
        results[checkItem.name] = 'fail';
      }
    }

    const healthy = Object.values(results).every((status) => status === 'ok');
    return reply.status(healthy ? 200 : 503).send({
      status: healthy ? 'ready' : 'degraded',
      service: 'festatoon-api',
      checks: results,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/v1/metrics', async () => {
    return metrics.getSnapshot();
  });

  app.get('/metrics', async (_request, reply) => {
    return reply.header('Content-Type', 'text/plain; version=0.0.4').send(metrics.toPrometheusText());
  });

  app.get('/v1/meta/job-statuses', async () => {
    return {
      statuses: JOB_STATUSES,
    };
  });

  app.register(
    async (instance) => {
      await registerBillingRoutes(instance, {
        repository,
        authService,
        paymentProvider,
      });
    },
    { prefix: '/v1/billing' },
  );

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
        retentionService,
      });
    },
    { prefix: '/v1/events' },
  );

  app.register(
    async (instance) => {
      await registerGalleryRoutes(instance, {
        repository,
        storage,
        authService,
        retentionService,
      });
    },
    { prefix: '/v1/events' },
  );

  app.register(
    async (instance) => {
      await registerStreamRoutes(instance, {
        repository,
        eventBus,
        heartbeatIntervalMs: options?.streamHeartbeatIntervalMs,
      });
    },
    { prefix: '/v1/events' },
  );

  app.register(
    async (instance) => {
      await registerOperatorWallRoutes(instance, {
        repository,
        authService,
        eventBus,
      });
    },
    { prefix: '/v1/events' },
  );

  app.register(
    async (instance) => {
      await registerPublicWallRoutes(instance, {
        repository,
      });
    },
    { prefix: '/v1/wall' },
  );

  app.register(
    async (instance) => {
      await registerGuestRoutes(instance, {
        repository,
        storage,
        rateLimiter: guestRateLimiter,
        emailProvider,
        webPublicUrl: options?.webPublicUrl,
        generationQueue,
        maxUploadBytes: options?.maxUploadBytes,
        maxImageDimension: options?.maxImageDimension,
      });
    },
    { prefix: '/v1/guest' },
  );

  app.addHook('onClose', async () => {
    retentionService.stopScheduler();
    await generationQueue.close();
    await eventBus.close();
  });

  return app;
}
