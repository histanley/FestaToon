import { prisma } from '@festatoon/db';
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
        endpoint: process.env.S3_ENDPOINT ?? 'http://localhost:9000',
        region: process.env.S3_REGION ?? 'us-east-1',
        bucket: process.env.S3_BUCKET ?? 'festatoon-private',
        accessKeyId: process.env.S3_ACCESS_KEY ?? 'minioadmin',
        secretAccessKey: process.env.S3_SECRET_KEY ?? 'minioadmin',
      })
    : new MemoryStorageProvider();

const maxUploadMb = Number(process.env.MAX_UPLOAD_MB) || 10;
const maxImageDimension = Number(process.env.MAX_IMAGE_DIMENSION) || 1600;

const app = buildServer({
  repository,
  storage,
  maxUploadBytes: maxUploadMb * 1024 * 1024,
  maxImageDimension,
});

async function start(): Promise<void> {
  try {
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
