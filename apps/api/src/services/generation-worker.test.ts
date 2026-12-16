import { MockCaricatureProvider, MockModerationProvider } from '@festatoon/ai-provider';
import type { WallEvent } from '@festatoon/shared';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { MemoryStorageProvider } from '../adapters/storage.js';
import { InMemoryOperatorRepository } from '../repositories/operator.repository.js';
import { InMemoryEventStreamBus } from './event-stream-bus.js';
import { InMemoryGenerationQueue } from './generation-worker.js';

describe('Worker do pipeline de geração (BullMQ / InMemory)', () => {
  async function createFixture() {
    const repository = new InMemoryOperatorRepository();
    const storage = new MemoryStorageProvider();
    const eventBus = new InMemoryEventStreamBus();

    const owner = await repository.createOwner({
      name: 'Operador Worker',
      slug: 'operador-worker',
      email: 'worker@festatoon.local',
      passwordHash: 'hash',
    });

    await repository.appendCreditEntry({
      ownerId: owner.id,
      eventId: null,
      jobId: null,
      entryType: 'grant',
      amount: 5,
      reason: 'Saldo inicial teste',
      idempotencyKey: `grant:${owner.id}:init`,
    });

    const event = await repository.createEvent({
      ownerId: owner.id,
      name: 'Festa Teste Pipeline',
      shortCode: 'PIPE1234',
      status: 'live',
      theme: 'classic-toon',
      printEnabled: false,
      retentionDays: 7,
    });

    const selfieBuffer = await sharp({
      create: { width: 128, height: 128, channels: 3, background: { r: 220, g: 160, b: 110 } },
    })
      .jpeg()
      .toBuffer();

    const selfieKey = `selfies/${owner.id}/${event.id}/selfie.jpg`;
    await storage.putObject({
      key: selfieKey,
      body: selfieBuffer,
      contentType: 'image/jpeg',
    });

    const createTestJob = async (overrides?: { guestName?: string; guestMessage?: string }) =>
      repository.createJob({
        ownerId: owner.id,
        eventId: event.id,
        guestName: overrides?.guestName ?? 'Juliana Melo',
        guestMessage: overrides?.guestMessage ?? 'Adorei a festa!',
        guestEmail: null,
        copies: 1,
        deliveryToken: `tok_${Math.random().toString(36).slice(2, 12)}`,
        selfieKey,
        consentAccepted: true,
        consentVersion: 'v1.0',
        consentIpHash: 'hash',
        consentUserAgent: 'vitest',
        selfiePurgeAt: new Date(Date.now() + 86_400_000),
      });

    const emitted: WallEvent[] = [];
    await eventBus.subscribe(event.id, (ev) => {
      emitted.push(ev);
    });

    return { repository, storage, eventBus, owner, event, createTestJob, emitted };
  }

  it('percorre uploaded -> moderating -> queued -> generating -> ready, consome 1 crédito e emite SSE', async () => {
    const { repository, storage, eventBus, owner, createTestJob, emitted } = await createFixture();
    const job = await createTestJob();

    const queue = new InMemoryGenerationQueue({
      repository,
      storage,
      eventBus,
      moderationProvider: new MockModerationProvider({ delayMs: 5 }),
      caricatureProvider: new MockCaricatureProvider({ delayMs: 5 }),
      maxRetries: 2,
      retryDelayMs: 5,
      generationTimeoutMs: 5000,
    });

    await queue.enqueue(job.id);
    await queue.waitForIdle();

    const updated = await repository.findJobById(job.id);
    expect(updated?.status).toBe('ready');
    expect(updated?.lineArtKey).toBeTruthy();
    expect(updated?.colorKey).toBeTruthy();
    expect(await storage.getObject(updated!.lineArtKey!)).not.toBeNull();
    expect(await storage.getObject(updated!.colorKey!)).not.toBeNull();

    expect(await repository.getOwnerCreditBalance(owner.id)).toBe(4);
    expect(emitted.map((ev) => ev.type)).toEqual(['job.lineart_ready', 'job.ready']);
  });

  it('rejeita na moderação sem consumir crédito e emite job.rejected', async () => {
    const { repository, storage, eventBus, owner, createTestJob, emitted } = await createFixture();
    const job = await createTestJob({ guestMessage: 'Texto [SIMULATE_REJECT]' });

    const caricatureSpy = new MockCaricatureProvider({ delayMs: 0 });
    const lineArtSpy = vi.spyOn(caricatureSpy, 'generateLineArt');

    const queue = new InMemoryGenerationQueue({
      repository,
      storage,
      eventBus,
      moderationProvider: new MockModerationProvider({ delayMs: 0 }),
      caricatureProvider: caricatureSpy,
      maxRetries: 2,
      retryDelayMs: 5,
    });

    await queue.enqueue(job.id);
    await queue.waitForIdle();

    const updated = await repository.findJobById(job.id);
    expect(updated?.status).toBe('rejected');
    expect(lineArtSpy).not.toHaveBeenCalled();
    expect(await repository.getOwnerCreditBalance(owner.id)).toBe(5);
    expect(emitted.map((ev) => ev.type)).toEqual(['job.rejected']);
  });

  it('recupera em retry sem cobrar crédito duplicado', async () => {
    const { repository, storage, eventBus, owner, createTestJob, emitted } = await createFixture();
    const job = await createTestJob();

    const queue = new InMemoryGenerationQueue({
      repository,
      storage,
      eventBus,
      moderationProvider: new MockModerationProvider({ delayMs: 0 }),
      caricatureProvider: new MockCaricatureProvider({ delayMs: 0, failTimes: 1 }),
      maxRetries: 2,
      retryDelayMs: 5,
    });

    await queue.enqueue(job.id);
    await queue.waitForIdle();

    const updated = await repository.findJobById(job.id);
    expect(updated?.status).toBe('ready');
    expect(await repository.getOwnerCreditBalance(owner.id)).toBe(4);
    expect(emitted.map((ev) => ev.type)).toEqual(['job.lineart_ready', 'job.ready']);
  });

  it('esgota retries, devolve crédito ao ledger e emite job.failed', async () => {
    const { repository, storage, eventBus, owner, createTestJob, emitted } = await createFixture();
    const job = await createTestJob();

    const queue = new InMemoryGenerationQueue({
      repository,
      storage,
      eventBus,
      moderationProvider: new MockModerationProvider({ delayMs: 0 }),
      caricatureProvider: new MockCaricatureProvider({ delayMs: 0, failAlways: true }),
      maxRetries: 1,
      retryDelayMs: 5,
    });

    await queue.enqueue(job.id);
    await queue.waitForIdle();

    const updated = await repository.findJobById(job.id);
    expect(updated?.status).toBe('failed');
    expect(await repository.getOwnerCreditBalance(owner.id)).toBe(5);

    const entries = await repository.listOwnerCreditEntries(owner.id);
    expect(entries.map((entry) => entry.entryType)).toEqual(['grant', 'consume', 'refund']);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]?.type).toBe('job.failed');
    if (emitted[0]?.type === 'job.failed') {
      expect(emitted[0].creditRefunded).toBe(true);
    }
  });

  it('aplica timeout na geração, devolve crédito e emite job.failed', async () => {
    const { repository, storage, eventBus, owner, createTestJob, emitted } = await createFixture();
    const job = await createTestJob();

    const queue = new InMemoryGenerationQueue({
      repository,
      storage,
      eventBus,
      moderationProvider: new MockModerationProvider({ delayMs: 0 }),
      caricatureProvider: new MockCaricatureProvider({ delayMs: 250 }),
      generationTimeoutMs: 40,
      maxRetries: 0,
      retryDelayMs: 5,
    });

    await queue.enqueue(job.id);
    await queue.waitForIdle();

    const updated = await repository.findJobById(job.id);
    expect(updated?.status).toBe('failed');
    expect(updated?.errorMessage).toContain('Tempo limite excedido');
    expect(await repository.getOwnerCreditBalance(owner.id)).toBe(5);
    expect(emitted.map((ev) => ev.type)).toEqual(['job.failed']);
  });
});
