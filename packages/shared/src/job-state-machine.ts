import { z } from 'zod';

export const JOB_STATUSES = [
  'uploaded',
  'moderating',
  'rejected',
  'queued',
  'generating',
  'failed',
  'ready',
  'printed',
] as const;

export const JobStatusSchema = z.enum(JOB_STATUSES);

export type JobStatus = z.infer<typeof JobStatusSchema>;

export const TERMINAL_JOB_STATUSES = ['rejected', 'failed', 'printed'] as const;

export const ALLOWED_JOB_TRANSITIONS: Record<JobStatus, readonly JobStatus[]> = {
  uploaded: ['moderating'],
  moderating: ['rejected', 'queued'],
  rejected: [],
  queued: ['generating'],
  generating: ['failed', 'ready'],
  failed: [],
  ready: ['printed'],
  printed: [],
};

/**
 * Checks whether transitioning a caricature job from `from` to `to` is valid.
 */
export function canTransitionJobStatus(from: JobStatus, to: JobStatus): boolean {
  return ALLOWED_JOB_TRANSITIONS[from].includes(to);
}

/**
 * Asserts that a caricature job status transition is valid, throwing an error otherwise.
 */
export function assertValidJobTransition(from: JobStatus, to: JobStatus): JobStatus {
  if (!canTransitionJobStatus(from, to)) {
    throw new Error(`Invalid job status transition: ${from} -> ${to}`);
  }
  return to;
}
