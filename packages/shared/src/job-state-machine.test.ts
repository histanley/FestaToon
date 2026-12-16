import { describe, expect, it } from 'vitest';
import {
  CreateEventSchema,
  CreateGuestJobSchema,
  CreditLedgerEntrySchema,
  EventSchema,
  GuestSubmissionSchema,
  JobSchema,
  OwnerSchema,
  PairWallDeviceSchema,
  PresignUploadRequestSchema,
  RegisterOwnerSchema,
  UpdateWallItemActionSchema,
  WallDeviceSchema,
  WallEventSchema,
} from './entities.js';
import {
  assertValidJobTransition,
  canTransitionJobStatus,
  JOB_STATUSES,
  TERMINAL_JOB_STATUSES,
} from './job-state-machine.js';

describe('Job state machine', () => {
  it('allows the valid lifecycle uploaded -> moderating -> queued -> generating -> ready -> printed', () => {
    expect(canTransitionJobStatus('uploaded', 'moderating')).toBe(true);
    expect(canTransitionJobStatus('moderating', 'queued')).toBe(true);
    expect(canTransitionJobStatus('moderating', 'rejected')).toBe(true);
    expect(canTransitionJobStatus('queued', 'generating')).toBe(true);
    expect(canTransitionJobStatus('generating', 'ready')).toBe(true);
    expect(canTransitionJobStatus('generating', 'failed')).toBe(true);
    expect(canTransitionJobStatus('ready', 'printed')).toBe(true);

    expect(assertValidJobTransition('moderating', 'queued')).toBe('queued');
  });

  it('rejects skipping steps, backward transitions, and leaving terminal states', () => {
    expect(canTransitionJobStatus('uploaded', 'queued')).toBe(false);
    expect(canTransitionJobStatus('uploaded', 'ready')).toBe(false);
    expect(canTransitionJobStatus('queued', 'ready')).toBe(false);
    expect(canTransitionJobStatus('ready', 'generating')).toBe(false);

    for (const terminal of TERMINAL_JOB_STATUSES) {
      for (const target of JOB_STATUSES) {
        expect(canTransitionJobStatus(terminal, target)).toBe(false);
      }
    }

    expect(() => assertValidJobTransition('uploaded', 'queued')).toThrowError(
      /Invalid job status transition/,
    );
  });

  it('exposes all 8 expected statuses', () => {
    expect(JOB_STATUSES).toEqual([
      'uploaded',
      'moderating',
      'rejected',
      'queued',
      'generating',
      'failed',
      'ready',
      'printed',
    ]);
  });
});

describe('Domain entity schemas', () => {
  it('validates Owner, Event, Job, CreditLedgerEntry and WallDevice schemas', () => {
    const now = new Date('2026-12-16T12:00:00.000Z');

    const owner = OwnerSchema.parse({
      id: 'own_1',
      name: 'FestaToon Demo',
      slug: 'festatoon-demo',
      email: 'contato@festatoon.local',
      createdAt: now,
      updatedAt: now,
    });

    const event = EventSchema.parse({
      id: 'evt_1',
      ownerId: owner.id,
      name: 'Casamento Ana e João',
      shortCode: 'AB9K4M2P',
      status: 'live',
      theme: 'classic-toon',
      printEnabled: false,
      moderationRequired: true,
      retentionDays: 7,
      consentVersion: 'v1.0',
      createdAt: now,
      updatedAt: now,
    });

    const job = JobSchema.parse({
      id: 'job_1',
      ownerId: owner.id,
      eventId: event.id,
      status: 'uploaded',
      guestName: 'Maria Clara',
      guestMessage: 'Felicidades!',
      deliveryToken: 'tok_12345678',
      selfieKey: 'selfies/evt_1/job_1.jpg',
      consentAccepted: true,
      consentVersion: 'v1.0',
      consentAcceptedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    const ledgerEntry = CreditLedgerEntrySchema.parse({
      id: 'led_1',
      ownerId: owner.id,
      eventId: event.id,
      jobId: job.id,
      entryType: 'consume',
      amount: -1,
      reason: 'Consumo ao enfileirar job',
      idempotencyKey: 'job:job_1:consume',
      createdAt: now,
    });

    const device = WallDeviceSchema.parse({
      id: 'wall_1',
      ownerId: owner.id,
      eventId: event.id,
      name: 'Telão Principal',
      deviceCode: 'WALL-DEMO-01',
      status: 'online',
      lastHeartbeatAt: now,
      createdAt: now,
      updatedAt: now,
    });

    expect(owner.slug).toBe('festatoon-demo');
    expect(event.shortCode).toBe('AB9K4M2P');
    expect(event.printEnabled).toBe(false);
    expect(job.status).toBe('uploaded');
    expect(ledgerEntry.amount).toBe(-1);
    expect(device.deviceCode).toBe('WALL-DEMO-01');
  });

  it('defaults printEnabled to false on CreateEventSchema and validates RegisterOwnerSchema in pt-BR', () => {
    const createdEvent = CreateEventSchema.parse({
      name: 'Formatura Medicina 2026',
    });

    expect(createdEvent.printEnabled).toBe(false);
    expect(createdEvent.retentionDays).toBe(7);
    expect(createdEvent.theme).toBe('classic-toon');

    const badOwner = RegisterOwnerSchema.safeParse({
      name: 'A',
      email: 'invalido',
      password: '123',
    });
    expect(badOwner.success).toBe(false);
  });

  it('enforces sign rules on CreditLedgerEntrySchema', () => {
    const base = {
      id: 'led_bad',
      ownerId: 'own_1',
      reason: 'Teste',
      idempotencyKey: 'test:bad',
      createdAt: new Date(),
    };

    expect(
      CreditLedgerEntrySchema.safeParse({ ...base, entryType: 'consume', amount: 1 }).success,
    ).toBe(false);
    expect(
      CreditLedgerEntrySchema.safeParse({ ...base, entryType: 'grant', amount: -5 }).success,
    ).toBe(false);
    expect(
      CreditLedgerEntrySchema.safeParse({ ...base, entryType: 'refund', amount: 0 }).success,
    ).toBe(false);
  });

  it('requires LGPD consent on GuestSubmissionSchema and validates WallEventSchema', () => {
    expect(
      GuestSubmissionSchema.safeParse({
        guestName: 'João Pedro',
        consentAccepted: false,
        consentVersion: 'v1.0',
      }).success,
    ).toBe(false);

    const readyEvent = WallEventSchema.parse({
      type: 'job.ready',
      eventId: 'evt_1',
      jobId: 'job_1',
      guestName: 'Ana',
      lineArtUrl: '/v1/guest/jobs/tok_123/assets/lineart',
      colorUrl: '/v1/guest/jobs/tok_123/assets/color',
      deliveryUrl: '/c/tok_123',
      timestamp: '2026-12-16T12:00:05.000Z',
    });
    expect(readyEvent.type).toBe('job.ready');

    const rejectedEvent = WallEventSchema.parse({
      type: 'job.rejected',
      eventId: 'evt_1',
      jobId: 'job_2',
      reason: 'Conteúdo impróprio',
      timestamp: '2026-12-16T12:00:06.000Z',
    });
    expect(rejectedEvent.type).toBe('job.rejected');

    const failedEvent = WallEventSchema.parse({
      type: 'job.failed',
      eventId: 'evt_1',
      jobId: 'job_3',
      errorMessage: 'Timeout do provedor',
      creditRefunded: true,
      timestamp: '2026-12-16T12:00:07.000Z',
    });
    expect(failedEvent.type).toBe('job.failed');

    const removedEvent = WallEventSchema.parse({
      type: 'wall.item_removed',
      eventId: 'evt_1',
      jobId: 'job_1',
      timestamp: '2026-12-16T12:00:08.000Z',
    });
    expect(removedEvent.type).toBe('wall.item_removed');

    const reorderedEvent = WallEventSchema.parse({
      type: 'wall.order_updated',
      eventId: 'evt_1',
      orderedJobIds: ['job_2', 'job_1'],
      timestamp: '2026-12-16T12:00:09.000Z',
    });
    expect(reorderedEvent.type).toBe('wall.order_updated');

    expect(PairWallDeviceSchema.parse({ code: 'ab12cd34' }).code).toBe('AB12CD34');
    expect(UpdateWallItemActionSchema.parse({ action: 'move', direction: 'top' }).action).toBe(
      'move',
    );

    const guestJob = CreateGuestJobSchema.parse({
      stagingKey: 'staging/evt_1/foto.jpg',
      guestName: 'Carla Dias',
      guestMessage: 'Adorei!',
      copies: 2,
      consentAccepted: true,
      consentVersion: 'v1.0',
    });
    expect(guestJob.copies).toBe(2);

    expect(
      PresignUploadRequestSchema.safeParse({
        contentType: 'image/gif',
        sizeBytes: 1024,
      }).success,
    ).toBe(false);
  });
});
