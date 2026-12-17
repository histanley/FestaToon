import {
  createCaricatureProviderFromEnv,
  createModerationProviderFromEnv,
  SharpLineArtExtractor,
} from '@festatoon/ai-provider';
import { prisma } from '@festatoon/db';
import { createEmailProviderFromEnv } from './adapters/email.js';
import { createPaymentProviderFromEnv } from './adapters/payment.js';
import {
  MemoryStorageProvider,
  S3StorageProvider,
  type StorageProvider,
} from './adapters/storage.js';
import {
  InMemoryOperatorRepository,
  PrismaOperatorRepository,
} from './repositories/operator.repository.js';
import { buildServer } from './server.js';
import {
  InMemoryEventStreamBus,
  RedisEventStreamBus,
  type EventStreamBus,
} from './services/event-stream-bus.js';
import {
  BullMqGenerationQueue,
  InMemoryGenerationQueue,
  type GenerationQueueAdapter,
} from './services/generation-worker.js';
import { MetricsRegistry } from './services/metrics.service.js';
import { RetentionService } from './services/retention.service.js';

const port = Number(process.env.API_PORT ?? 4000);
const host = process.env.API_HOST ?? '0.0.0.0';

const usePrismaStore =
  process.env.API_STORE_MODE === 'prisma' ||
  (process.env.API_STORE_MODE !== 'memory' && Boolean(process.env.DATABASE_URL));

const repository = usePrismaStore
  ? new PrismaOperatorRepository(prisma)
  : new InMemoryOperatorRepository();

const storage: StorageProvider =
  process.env.STORAGE_PROVIDER === 's3'
    ? new S3StorageProvider({
        endpoint: process.env.S3_ENDPOINT || undefined,
        region: process.env.S3_REGION ?? 'us-east-1',
        bucket: process.env.S3_BUCKET ?? 'festatoon-private',
        accessKeyId: process.env.S3_ACCESS_KEY || undefined,
        secretAccessKey: process.env.S3_SECRET_KEY || undefined,
      })
    : new MemoryStorageProvider();

const moderationProvider = createModerationProviderFromEnv();
const caricatureProvider = createCaricatureProviderFromEnv();
const lineArtExtractor = new SharpLineArtExtractor();
const emailProvider = createEmailProviderFromEnv();
const paymentProvider = createPaymentProviderFromEnv();
const metrics = new MetricsRegistry();
const retentionService = new RetentionService({ repository, storage });

const useBullMq = process.env.QUEUE_MODE === 'bullmq' && Boolean(process.env.REDIS_URL);
const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';

const eventBus: EventStreamBus = useBullMq
  ? new RedisEventStreamBus(redisUrl)
  : new InMemoryEventStreamBus();

const maxUploadMb = Number(process.env.MAX_UPLOAD_MB) || 10;
const maxImageDimension = Number(process.env.MAX_IMAGE_DIMENSION) || 1600;
const generationTimeoutMs = Number(process.env.JOB_GENERATION_TIMEOUT_MS) || 30_000;
const jobMaxRetries = Number(process.env.JOB_MAX_RETRIES) || 2;

const generationQueue: GenerationQueueAdapter = useBullMq
  ? new BullMqGenerationQueue({
      redisUrl,
      repository,
      storage,
      moderationProvider,
      caricatureProvider,
      lineArtExtractor,
      eventBus,
      metrics,
      generationTimeoutMs,
      maxRetries: jobMaxRetries,
    })
  : new InMemoryGenerationQueue({
      repository,
      storage,
      moderationProvider,
      caricatureProvider,
      lineArtExtractor,
      eventBus,
      metrics,
      generationTimeoutMs,
      maxRetries: jobMaxRetries,
    });

const app = buildServer({
  repository,
  storage,
  emailProvider,
  paymentProvider,
  retentionService,
  metrics,
  readinessChecks: usePrismaStore
    ? [
        {
          name: 'postgres',
          check: async () => {
            await prisma.$queryRaw`SELECT 1`;
            return true;
          },
        },
      ]
    : [],
  moderationProvider,
  caricatureProvider,
  lineArtExtractor,
  eventBus,
  generationQueue,
  maxUploadBytes: maxUploadMb * 1024 * 1024,
  maxImageDimension,
  generationTimeoutMs,
  jobMaxRetries,
});

const retentionIntervalMs = Number(process.env.RETENTION_CHECK_INTERVAL_MS) || 60 * 60 * 1000;

async function start(): Promise<void> {
  try {
    retentionService.startScheduler(retentionIntervalMs);
    await app.listen({ port, host });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await app.close();
    if (usePrismaStore) {
      await prisma.$disconnect();
    }
    process.exit(0);
  });
}

void start();
