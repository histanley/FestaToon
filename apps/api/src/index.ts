import { prisma } from '@festatoon/db';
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

const app = buildServer({ repository });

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
