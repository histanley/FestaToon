import { describe, expect, it, vi } from 'vitest';
import type { JobStatus } from '@festatoon/shared';
import {
  type CaricatureProvider,
  executeCaricaturePipeline,
  MockCaricatureProvider,
  MockModerationProvider,
  type ModerationProvider,
} from './pipeline.js';

describe('executeCaricaturePipeline', () => {
  it('percorre uploaded -> moderating -> queued -> generating -> ready emitindo line art antes da cor', async () => {
    const statuses: JobStatus[] = [];
    const lineArtBuffers: Buffer[] = [];

    const result = await executeCaricaturePipeline(
      {
        jobId: 'job_123',
        eventId: 'evt_1',
        guestName: 'Rafael',
        guestMessage: 'Noite incrível!',
        selfieBuffer: Buffer.from([0xff, 0xd8, 0xff]),
        stylePreset: 'classic-toon',
      },
      {
        moderationProvider: new MockModerationProvider({ delayMs: 0 }),
        caricatureProvider: new MockCaricatureProvider({ delayMs: 0 }),
        onStatusChange: (status) => {
          statuses.push(status);
        },
        onLineArtReady: (buf) => {
          lineArtBuffers.push(buf);
        },
      },
    );

    expect(statuses).toEqual(['moderating', 'queued', 'generating', 'ready']);
    expect(lineArtBuffers).toHaveLength(1);
    expect(result.status).toBe('ready');
    expect(result.lineArtBuffer?.length).toBeGreaterThan(100);
    expect(result.colorBuffer?.length).toBeGreaterThan(100);
  });

  it('rejeita na moderação antes de enfileirar ou chamar a IA', async () => {
    const statuses: JobStatus[] = [];
    const rejectingModeration: ModerationProvider = {
      moderate: vi.fn().mockResolvedValue({
        approved: false,
        reason: 'Texto impróprio',
        flaggedBy: 'text',
      }),
    };
    const aiSpy: CaricatureProvider = {
      generateLineArt: vi.fn(),
      generateColor: vi.fn(),
    };

    const result = await executeCaricaturePipeline(
      {
        jobId: 'job_blocked',
        eventId: 'evt_1',
        guestName: 'Convidado',
        selfieBuffer: Buffer.from([0xff, 0xd8, 0xff]),
        stylePreset: 'classic-toon',
      },
      {
        moderationProvider: rejectingModeration,
        caricatureProvider: aiSpy,
        onStatusChange: (status) => {
          statuses.push(status);
        },
      },
    );

    expect(statuses).toEqual(['moderating', 'rejected']);
    expect(result).toEqual({
      status: 'rejected',
      rejectionReason: 'Texto impróprio',
    });
    expect(aiSpy.generateLineArt).not.toHaveBeenCalled();
    expect(aiSpy.generateColor).not.toHaveBeenCalled();
  });

  it('transita generating -> failed quando a geração de IA lança erro', async () => {
    const statuses: JobStatus[] = [];
    const failingAi: CaricatureProvider = {
      generateLineArt: vi.fn().mockRejectedValue(new Error('Provedor IA indisponível')),
      generateColor: vi.fn(),
    };

    const result = await executeCaricaturePipeline(
      {
        jobId: 'job_fail',
        eventId: 'evt_1',
        guestName: 'Lucas',
        selfieBuffer: Buffer.from([0xff, 0xd8, 0xff]),
        stylePreset: 'classic-toon',
      },
      {
        moderationProvider: new MockModerationProvider({ delayMs: 0 }),
        caricatureProvider: failingAi,
        onStatusChange: (status) => {
          statuses.push(status);
        },
      },
    );

    expect(statuses).toEqual(['moderating', 'queued', 'generating', 'failed']);
    expect(result).toEqual({
      status: 'failed',
      errorMessage: 'Provedor IA indisponível',
    });
  });
});
