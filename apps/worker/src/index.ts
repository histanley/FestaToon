import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import {
  createCaricatureProviderFromEnv,
  createModerationProviderFromEnv,
} from '@festatoon/ai-provider';
import {
  CARICATURE_QUEUE_NAME,
  type CaricatureJobPayload,
  executeCaricaturePipeline,
} from './pipeline.js';

const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
const connection = new Redis(redisUrl, {
  maxRetriesPerRequest: null,
});

const moderationProvider = createModerationProviderFromEnv();
const caricatureProvider = createCaricatureProviderFromEnv();

const worker = new Worker<CaricatureJobPayload>(
  CARICATURE_QUEUE_NAME,
  async (job) => {
    return executeCaricaturePipeline(job.data, {
      moderationProvider,
      caricatureProvider,
    });
  },
  {
    connection,
    concurrency: 2,
  },
);

worker.on('failed', (job, err) => {
  console.error(`[worker] Job ${job?.id ?? 'desconhecido'} falhou:`, err);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await worker.close();
    await connection.quit();
    process.exit(0);
  });
}
