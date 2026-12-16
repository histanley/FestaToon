import { describe, expect, it } from 'vitest';
import {
  assertValidJobTransition,
  canTransitionJobStatus,
  CARICATURE_JOB_STATUSES,
  GuestSubmissionSchema,
  WallEventSchema,
} from './job-status.js';

describe('CaricatureJobStatus state machine', () => {
  it('allows the happy path transitions from PENDING_UPLOAD to COMPLETED', () => {
    expect(canTransitionJobStatus('PENDING_UPLOAD', 'QUEUED')).toBe(true);
    expect(canTransitionJobStatus('QUEUED', 'MODERATING')).toBe(true);
    expect(canTransitionJobStatus('MODERATING', 'GENERATING_LINEART')).toBe(true);
    expect(canTransitionJobStatus('GENERATING_LINEART', 'GENERATING_COLOR')).toBe(true);
    expect(canTransitionJobStatus('GENERATING_COLOR', 'COMPLETED')).toBe(true);

    expect(assertValidJobTransition('GENERATING_LINEART', 'GENERATING_COLOR')).toBe(
      'GENERATING_COLOR',
    );
  });

  it('rejects skipping stages or leaving terminal states', () => {
    expect(canTransitionJobStatus('QUEUED', 'GENERATING_COLOR')).toBe(false);
    expect(canTransitionJobStatus('PENDING_UPLOAD', 'COMPLETED')).toBe(false);
    expect(canTransitionJobStatus('REJECTED', 'QUEUED')).toBe(false);
    expect(canTransitionJobStatus('COMPLETED', 'FAILED')).toBe(false);
    expect(canTransitionJobStatus('FAILED', 'QUEUED')).toBe(false);

    expect(() => assertValidJobTransition('QUEUED', 'COMPLETED')).toThrowError(
      /Invalid caricature job status transition/,
    );
  });

  it('exposes all expected statuses', () => {
    expect(CARICATURE_JOB_STATUSES).toHaveLength(8);
  });
});

describe('GuestSubmissionSchema', () => {
  it('accepts valid submission with LGPD consent', () => {
    const parsed = GuestSubmissionSchema.parse({
      guestName: 'Maria Clara',
      guestMessage: 'Parabéns aos noivos!',
      guestEmail: 'maria@example.com',
      consentAccepted: true,
      consentVersion: 'v1.0',
    });

    expect(parsed.guestName).toBe('Maria Clara');
    expect(parsed.consentAccepted).toBe(true);
  });

  it('rejects submission when LGPD consent is false or missing', () => {
    const result = GuestSubmissionSchema.safeParse({
      guestName: 'João Pedro',
      consentAccepted: false,
      consentVersion: 'v1.0',
    });

    expect(result.success).toBe(false);
  });
});

describe('WallEventSchema', () => {
  it('validates line art and color reveal events', () => {
    const lineart = WallEventSchema.parse({
      type: 'job.lineart_ready',
      eventId: 'evt_1',
      jobId: 'job_1',
      guestName: 'Ana',
      lineArtUrl: 'https://cdn.festatoon.local/lineart.png',
      timestamp: '2026-12-16T12:00:00.000Z',
    });

    const color = WallEventSchema.parse({
      type: 'job.color_ready',
      eventId: 'evt_1',
      jobId: 'job_1',
      guestName: 'Ana',
      colorUrl: 'https://cdn.festatoon.local/color.png',
      deliveryUrl: 'https://festatoon.local/c/tok_123',
      timestamp: '2026-12-16T12:00:05.000Z',
    });

    expect(lineart.type).toBe('job.lineart_ready');
    expect(color.type).toBe('job.color_ready');
  });
});
