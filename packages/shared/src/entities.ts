import { z } from 'zod';
import { JobStatusSchema } from './job-state-machine.js';

export const EVENT_STATUSES = ['draft', 'live', 'ended', 'archived'] as const;
export const EventStatusSchema = z.enum(EVENT_STATUSES);
export type EventStatus = z.infer<typeof EventStatusSchema>;

export const CREDIT_LEDGER_ENTRY_TYPES = ['grant', 'consume', 'refund', 'adjustment'] as const;
export const CreditLedgerEntryTypeSchema = z.enum(CREDIT_LEDGER_ENTRY_TYPES);
export type CreditLedgerEntryType = z.infer<typeof CreditLedgerEntryTypeSchema>;

export const WALL_DEVICE_STATUSES = ['online', 'offline', 'revoked'] as const;
export const WallDeviceStatusSchema = z.enum(WALL_DEVICE_STATUSES);
export type WallDeviceStatus = z.infer<typeof WallDeviceStatusSchema>;

export const OwnerSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9-]+$/),
  email: z.string().trim().email(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type Owner = z.infer<typeof OwnerSchema>;

export const EventSchema = z.object({
  id: z.string().min(1),
  ownerId: z.string().min(1),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9-]+$/),
  title: z.string().trim().min(2).max(120),
  status: EventStatusSchema,
  stylePreset: z.string().trim().min(1).max(64),
  autoPrintEnabled: z.boolean(),
  moderationRequired: z.boolean(),
  retentionHours: z.number().int().min(1).max(720),
  consentVersion: z.string().trim().min(1).max(32),
  startsAt: z.coerce.date().nullable().optional(),
  endsAt: z.coerce.date().nullable().optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type Event = z.infer<typeof EventSchema>;

export const JobSchema = z.object({
  id: z.string().min(1),
  ownerId: z.string().min(1),
  eventId: z.string().min(1),
  status: JobStatusSchema,
  guestName: z.string().trim().min(2).max(60),
  guestMessage: z.string().trim().max(140).nullable().optional(),
  guestEmail: z.string().trim().email().nullable().optional(),
  deliveryToken: z.string().min(8),
  selfieKey: z.string().min(1).nullable().optional(),
  lineArtKey: z.string().min(1).nullable().optional(),
  colorKey: z.string().min(1).nullable().optional(),
  printAssetKey: z.string().min(1).nullable().optional(),
  rejectionReason: z.string().nullable().optional(),
  errorMessage: z.string().nullable().optional(),
  consentAccepted: z.literal(true),
  consentVersion: z.string().trim().min(1).max(32),
  consentAcceptedAt: z.coerce.date(),
  consentIpHash: z.string().nullable().optional(),
  consentUserAgent: z.string().nullable().optional(),
  lineArtReadyAt: z.coerce.date().nullable().optional(),
  colorReadyAt: z.coerce.date().nullable().optional(),
  readyAt: z.coerce.date().nullable().optional(),
  printedAt: z.coerce.date().nullable().optional(),
  selfiePurgeAt: z.coerce.date().nullable().optional(),
  selfiePurgedAt: z.coerce.date().nullable().optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type Job = z.infer<typeof JobSchema>;

export const CreditLedgerEntrySchema = z
  .object({
    id: z.string().min(1),
    ownerId: z.string().min(1),
    eventId: z.string().min(1).nullable().optional(),
    jobId: z.string().min(1).nullable().optional(),
    entryType: CreditLedgerEntryTypeSchema,
    amount: z.number().int(),
    reason: z.string().trim().min(1).max(200),
    idempotencyKey: z.string().trim().min(1).max(128),
    createdAt: z.coerce.date(),
  })
  .superRefine((entry, ctx) => {
    if ((entry.entryType === 'grant' || entry.entryType === 'refund') && entry.amount <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Lançamentos de grant ou refund devem ter amount positivo',
        path: ['amount'],
      });
    }
    if (entry.entryType === 'consume' && entry.amount >= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Lançamentos de consume devem ter amount negativo',
        path: ['amount'],
      });
    }
    if (entry.entryType === 'adjustment' && entry.amount === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Lançamentos de adjustment não podem ter amount igual a zero',
        path: ['amount'],
      });
    }
  });
export type CreditLedgerEntry = z.infer<typeof CreditLedgerEntrySchema>;

export const WallDeviceSchema = z.object({
  id: z.string().min(1),
  ownerId: z.string().min(1),
  eventId: z.string().min(1),
  name: z.string().trim().min(2).max(100),
  deviceCode: z.string().trim().min(3).max(64),
  status: WallDeviceStatusSchema,
  lastHeartbeatAt: z.coerce.date().nullable().optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type WallDevice = z.infer<typeof WallDeviceSchema>;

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
