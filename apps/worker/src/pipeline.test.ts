import { describe, expect, it, vi } from 'vitest';
import type { CaricatureJobStatus } from '@festatoon/shared';
import {
  type AiCaricatureProvider,
  executeCaricaturePipeline,
  MockAiCaricatureProvider,
  MockModerationProvider,
  type ModerationProvider,
} from './pipeline.js';

describe('executeCaricaturePipeline', () => {
  it('processes moderation, line art, and color in order before completing', async () => {
    const statuses: CaricatureJobStatus[] = [];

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
      },
    );

    expect(statuses).toEqual([
      'MODERATING',
      'GENERATING_LINEART',
      'GENERATING_COLOR',
      'COMPLETED',
    ]);
    expect(result).toEqual({
      status: 'COMPLETED',
      lineArtKey: 'mock/job_123/lineart.png',
      colorKey: 'mock/job_123/color.png',
    });
  });

  it('rejects before AI generation when moderation fails', async () => {
    const statuses: CaricatureJobStatus[] = [];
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

    expect(statuses).toEqual(['MODERATING', 'REJECTED']);
    expect(result).toEqual({
      status: 'REJECTED',
      rejectionReason: 'Texto impróprio',
    });
    expect(aiSpy.generateLineArt).not.toHaveBeenCalled();
    expect(aiSpy.generateColor).not.toHaveBeenCalled();
  });
});
