import { z } from 'zod';

export const CARICATURE_JOB_STATUSES = [
  'PENDING_UPLOAD',
  'QUEUED',
  'MODERATING',
  'REJECTED',
  'GENERATING_LINEART',
  'GENERATING_COLOR',
  'COMPLETED',
  'FAILED',
] as const;

export const CaricatureJobStatusSchema = z.enum(CARICATURE_JOB_STATUSES);

export type CaricatureJobStatus = z.infer<typeof CaricatureJobStatusSchema>;

export const ALLOWED_JOB_TRANSITIONS: Record<
  CaricatureJobStatus,
  readonly CaricatureJobStatus[]
> = {
  PENDING_UPLOAD: ['QUEUED', 'FAILED'],
  QUEUED: ['MODERATING', 'FAILED'],
  MODERATING: ['GENERATING_LINEART', 'REJECTED', 'FAILED'],
  REJECTED: [],
  GENERATING_LINEART: ['GENERATING_COLOR', 'FAILED'],
  GENERATING_COLOR: ['COMPLETED', 'FAILED'],
  COMPLETED: [],
  FAILED: [],
};

/**
 * Checks whether transitioning a caricature job from `from` to `to` is valid.
 */
export function canTransitionJobStatus(
  from: CaricatureJobStatus,
  to: CaricatureJobStatus,
): boolean {
  return ALLOWED_JOB_TRANSITIONS[from].includes(to);
}

/**
 * Asserts that a caricature job status transition is valid, throwing an error otherwise.
 */
export function assertValidJobTransition(
  from: CaricatureJobStatus,
  to: CaricatureJobStatus,
): CaricatureJobStatus {
  if (!canTransitionJobStatus(from, to)) {
    throw new Error(`Invalid caricature job status transition: ${from} -> ${to}`);
  }
  return to;
}

export const GuestSubmissionSchema = z.object({
  guestName: z.string().trim().min(2, 'Informe seu nome').max(60, 'Nome muito longo'),
  guestMessage: z
    .string()
    .trim()
    .max(140, 'Mensagem deve ter no máximo 140 caracteres')
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
  guestEmail: z
    .string()
    .trim()
    .email('E-mail inválido')
    .optional()
    .or(z.literal(''))
    .transform((value) => (value && value.length > 0 ? value : undefined)),
  consentAccepted: z.literal(true, {
    errorMap: () => ({
      message: 'O aceite do termo LGPD é obrigatório para gerar sua caricatura',
    }),
  }),
  consentVersion: z.string().trim().min(1).max(32),
});

export type GuestSubmission = z.infer<typeof GuestSubmissionSchema>;

export const WallEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('wall.heartbeat'),
    eventId: z.string().min(1),
    timestamp: z.string().datetime(),
  }),
  z.object({
    type: z.literal('job.lineart_ready'),
    eventId: z.string().min(1),
    jobId: z.string().min(1),
    guestName: z.string().min(1),
    guestMessage: z.string().optional(),
    lineArtUrl: z.string().url(),
    timestamp: z.string().datetime(),
  }),
  z.object({
    type: z.literal('job.color_ready'),
    eventId: z.string().min(1),
    jobId: z.string().min(1),
    guestName: z.string().min(1),
    guestMessage: z.string().optional(),
    colorUrl: z.string().url(),
    deliveryUrl: z.string().url(),
    timestamp: z.string().datetime(),
  }),
]);

export type WallEvent = z.infer<typeof WallEventSchema>;
