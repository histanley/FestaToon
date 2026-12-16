import argon2 from 'argon2';
import { prisma } from '../src/index.js';

async function main(): Promise<void> {
  const passwordHash = await argon2.hash('festatoon123', {
    type: argon2.argon2id,
  });

  const owner = await prisma.owner.upsert({
    where: { slug: 'festatoon-demo' },
    update: {
      name: 'FestaToon Demo Studio',
      email: 'demo@festatoon.local',
      passwordHash,
    },
    create: {
      name: 'FestaToon Demo Studio',
      slug: 'festatoon-demo',
      email: 'demo@festatoon.local',
      passwordHash,
    },
  });

  const event = await prisma.event.upsert({
    where: { shortCode: 'FESTADMO' },
    update: {
      name: 'Festa de Demonstração FestaToon',
      status: 'live',
      theme: 'classic-toon',
      printEnabled: false,
      retentionDays: 7,
    },
    create: {
      ownerId: owner.id,
      name: 'Festa de Demonstração FestaToon',
      shortCode: 'FESTADMO',
      status: 'live',
      theme: 'classic-toon',
      printEnabled: false,
      moderationRequired: true,
      retentionDays: 7,
      consentVersion: 'v1.0',
    },
  });

  await prisma.wallDevice.upsert({
    where: { deviceCode: 'WALL-DEMO-01' },
    update: {
      name: 'Telão Principal Demo',
      status: 'offline',
    },
    create: {
      ownerId: owner.id,
      eventId: event.id,
      name: 'Telão Principal Demo',
      deviceCode: 'WALL-DEMO-01',
      status: 'offline',
    },
  });

  await prisma.creditLedger.upsert({
    where: { idempotencyKey: 'seed:festatoon-demo:initial-grant' },
    update: {},
    create: {
      ownerId: owner.id,
      eventId: event.id,
      entryType: 'grant',
      amount: 100,
      reason: 'Créditos iniciais de desenvolvimento (seed)',
      idempotencyKey: 'seed:festatoon-demo:initial-grant',
    },
  });

  console.log('[seed] Operador, Evento, Telão e Ledger inicializados:', {
    ownerEmail: owner.email,
    shortCode: event.shortCode,
  });
}

main()
  .catch((error) => {
    console.error('[seed] Erro ao executar seed de desenvolvimento:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
