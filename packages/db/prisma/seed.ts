import { prisma } from '../src/index.js';

async function main(): Promise<void> {
  const owner = await prisma.owner.upsert({
    where: { slug: 'festatoon-demo' },
    update: {
      name: 'FestaToon Demo Studio',
      email: 'demo@festatoon.local',
    },
    create: {
      name: 'FestaToon Demo Studio',
      slug: 'festatoon-demo',
      email: 'demo@festatoon.local',
    },
  });

  const event = await prisma.event.upsert({
    where: { slug: 'festa-demo' },
    update: {
      title: 'Festa de Demonstração FestaToon',
      status: 'live',
    },
    create: {
      ownerId: owner.id,
      slug: 'festa-demo',
      title: 'Festa de Demonstração FestaToon',
      status: 'live',
      stylePreset: 'classic-toon',
      autoPrintEnabled: true,
      moderationRequired: true,
      retentionHours: 24,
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

  console.log('[seed] Owner, Event, WallDevice e CreditLedger inicializados:', {
    ownerSlug: owner.slug,
    eventSlug: event.slug,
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
