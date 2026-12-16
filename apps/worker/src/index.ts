import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import {
  CARICATURE_QUEUE_NAME,
  type CaricatureJobPayload,
  executeCaricaturePipeline,
  MockAiCaricatureProvider,
  MockModerationProvider,
} from './pipeline.js';

const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
const connection = new Redis(redisUrl, {
  maxRetriesPerRequest: null,
});

const moderationProvider = new MockModerationProvider();
const aiProvider = new MockAiCaricatureProvider();

const worker = new Worker<CaricatureJobPayload>(
  CARICATURE_QUEUE_NAME,
  async (job) => {
    return executeCaricaturePipeline(job.data, {
      moderationProvider,
      aiProvider,
    });
  },
  {
    connection,
    concurrency: 2,
  },
);

worker.on('failed', (job, err) => {
  console.error(`[worker] Job ${job?.id ?? 'unknown'} falhou:`, err);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await worker.close();
    await connection.quit();
    process.exit(0);
  });
}
