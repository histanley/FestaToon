import { describe, expect, it, vi } from 'vitest';
import type { JobStatus } from '@festatoon/shared';
import {
  type AiCaricatureProvider,
  executeCaricaturePipeline,
  MockAiCaricatureProvider,
  MockModerationProvider,
  type ModerationProvider,
} from './pipeline.js';

describe('executeCaricaturePipeline', () => {
  it('follows uploaded -> moderating -> queued -> generating -> ready and emits line art before color', async () => {
    const statuses: JobStatus[] = [];
    const lineArtEvents: string[] = [];

    const result = await executeCaricaturePipeline(
      {
        jobId: 'job_123',
        eventId: 'evt_1',
        guestName: 'Rafael',
        guestMessage: 'Noite incrível!',
        selfieKey: 'selfies/evt_1/job_123.jpg',
        stylePreset: 'classic-toon',
      },
      {
        moderationProvider: new MockModerationProvider(),
        aiProvider: new MockAiCaricatureProvider(),
        onStatusChange: (status) => {
          statuses.push(status);
        },
        onLineArtReady: (key) => {
          lineArtEvents.push(key);
        },
      },
    );

    expect(statuses).toEqual(['moderating', 'queued', 'generating', 'ready']);
    expect(lineArtEvents).toEqual(['mock/job_123/lineart.png']);
    expect(result).toEqual({
      status: 'ready',
      lineArtKey: 'mock/job_123/lineart.png',
      colorKey: 'mock/job_123/color.png',
    });
  });

  it('transitions to rejected before queueing or invoking AI when moderation fails', async () => {
    const statuses: JobStatus[] = [];
    const rejectingModeration: ModerationProvider = {
      moderate: vi.fn().mockResolvedValue({
        approved: false,
        reason: 'Texto impróprio',
      }),
    };
    const aiSpy: AiCaricatureProvider = {
      generateLineArt: vi.fn(),
      generateColor: vi.fn(),
    };

    const result = await executeCaricaturePipeline(
      {
        jobId: 'job_blocked',
        eventId: 'evt_1',
        guestName: 'Convidado',
        selfieKey: 'selfies/evt_1/job_blocked.jpg',
        stylePreset: 'classic-toon',
      },
      {
        moderationProvider: rejectingModeration,
        aiProvider: aiSpy,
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

  it('transitions generating -> failed when AI generation throws an error', async () => {
    const statuses: JobStatus[] = [];
    const failingAi: AiCaricatureProvider = {
      generateLineArt: vi.fn().mockRejectedValue(new Error('Provedor IA indisponível')),
      generateColor: vi.fn(),
    };

    const result = await executeCaricaturePipeline(
      {
        jobId: 'job_fail',
        eventId: 'evt_1',
        guestName: 'Lucas',
        selfieKey: 'selfies/evt_1/job_fail.jpg',
        stylePreset: 'classic-toon',
      },
      {
        moderationProvider: new MockModerationProvider(),
        aiProvider: failingAi,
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
