import { z } from 'zod';
import { JobStatusSchema } from './job-state-machine.js';

export const EVENT_STATUSES = ['draft', 'live', 'ended', 'archived'] as const;
export const EventStatusSchema = z.enum(EVENT_STATUSES);
export type EventStatus = z.infer<typeof EventStatusSchema>;

export const EVENT_THEMES = [
  'classic-toon',
  'comic-bold',
  'watercolor-party',
  'neon-night',
] as const;
export const EventThemeSchema = z.enum(EVENT_THEMES);
export type EventTheme = z.infer<typeof EventThemeSchema>;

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

export const AuthOwnerProfileSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(2),
  slug: z.string().min(2),
  email: z.string().email(),
  createdAt: z.coerce.date(),
});
export type AuthOwnerProfile = z.infer<typeof AuthOwnerProfileSchema>;

export const RegisterOwnerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Informe seu nome com pelo menos 2 caracteres')
    .max(120, 'Nome muito longo'),
  email: z.string().trim().email('Informe um e-mail válido').toLowerCase(),
  password: z
    .string()
    .min(8, 'A senha deve ter pelo menos 8 caracteres')
    .max(128, 'A senha deve ter no máximo 128 caracteres'),
});
export type RegisterOwnerInput = z.infer<typeof RegisterOwnerSchema>;

export const LoginOwnerSchema = z.object({
  email: z.string().trim().email('Informe um e-mail válido').toLowerCase(),
  password: z.string().min(1, 'Informe sua senha'),
});
export type LoginOwnerInput = z.infer<typeof LoginOwnerSchema>;

export const RefreshTokenSchema = z.object({
  refreshToken: z.string().trim().min(1, 'Refresh token obrigatório'),
});
export type RefreshTokenInput = z.infer<typeof RefreshTokenSchema>;

export const AuthTokensResponseSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresInSeconds: z.number().int().positive(),
  owner: AuthOwnerProfileSchema,
});
export type AuthTokensResponse = z.infer<typeof AuthTokensResponseSchema>;

export const EventSchema = z.object({
  id: z.string().min(1),
  ownerId: z.string().min(1),
  name: z.string().trim().min(2).max(120),
  shortCode: z
    .string()
    .trim()
    .min(6)
    .max(16)
    .regex(/^[A-Z0-9]+$/),
  status: EventStatusSchema,
  theme: EventThemeSchema,
  printEnabled: z.boolean(),
  moderationRequired: z.boolean(),
  retentionDays: z.number().int().min(1).max(90),
  consentVersion: z.string().trim().min(1).max(32),
  startsAt: z.coerce.date().nullable().optional(),
  endsAt: z.coerce.date().nullable().optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type Event = z.infer<typeof EventSchema>;

export const CreateEventSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'O nome do evento deve ter pelo menos 2 caracteres')
    .max(120, 'O nome do evento deve ter no máximo 120 caracteres'),
  printEnabled: z.boolean().default(false),
  retentionDays: z
    .number()
    .int('A retenção deve ser um número inteiro de dias')
    .min(1, 'A retenção mínima é de 1 dia')
    .max(90, 'A retenção máxima é de 90 dias')
    .default(7),
  theme: EventThemeSchema.default('classic-toon'),
  status: EventStatusSchema.default('live'),
});
export type CreateEventInput = z.infer<typeof CreateEventSchema>;

export const UpdateEventSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'O nome do evento deve ter pelo menos 2 caracteres')
      .max(120, 'O nome do evento deve ter no máximo 120 caracteres')
      .optional(),
    printEnabled: z.boolean().optional(),
    retentionDays: z
      .number()
      .int('A retenção deve ser um número inteiro de dias')
      .min(1, 'A retenção mínima é de 1 dia')
      .max(90, 'A retenção máxima é de 90 dias')
      .optional(),
    theme: EventThemeSchema.optional(),
    status: EventStatusSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Informe ao menos um campo para atualizar o evento',
  });
export type UpdateEventInput = z.infer<typeof UpdateEventSchema>;

export const JobSchema = z.object({
  id: z.string().min(1),
  ownerId: z.string().min(1),
  eventId: z.string().min(1),
  status: JobStatusSchema,
  guestName: z.string().trim().min(2).max(60),
  guestMessage: z.string().trim().max(140).nullable().optional(),
  guestEmail: z.string().trim().email().nullable().optional(),
  copies: z.number().int().min(1).max(4).default(1),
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
  wallVisible: z.boolean().default(true),
  wallPosition: z.number().int().default(0),
  selfiePurgeAt: z.coerce.date().nullable().optional(),
  selfiePurgedAt: z.coerce.date().nullable().optional(),
  assetsPurgedAt: z.coerce.date().nullable().optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type Job = z.infer<typeof JobSchema>;

export const ConsentRecordSchema = z.object({
  id: z.string().min(1),
  ownerId: z.string().min(1),
  eventId: z.string().min(1),
  jobId: z.string().min(1),
  consentVersion: z.string().trim().min(1).max(32),
  privacyPolicyVersion: z.string().trim().min(1).max(32).default('v1.0'),
  termsVersion: z.string().trim().min(1).max(32).default('v1.0'),
  accepted: z.boolean(),
  acceptedAt: z.coerce.date(),
  ipHash: z.string().nullable().optional(),
  userAgent: z.string().nullable().optional(),
});
export type ConsentRecord = z.infer<typeof ConsentRecordSchema>;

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

export const CreateWallDeviceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Informe um nome para identificar o telão')
    .max(80, 'O nome do telão deve ter no máximo 80 caracteres'),
});
export type CreateWallDeviceInput = z.infer<typeof CreateWallDeviceSchema>;

export const PairWallDeviceSchema = z.object({
  code: z
    .string()
    .trim()
    .min(6, 'Informe o código de pareamento de 8 caracteres')
    .max(16, 'Código de pareamento inválido')
    .transform((value) => value.toUpperCase()),
});
export type PairWallDeviceInput = z.infer<typeof PairWallDeviceSchema>;

export const WallMuralItemSchema = z.object({
  jobId: z.string().min(1),
  guestName: z.string().min(1),
  guestMessage: z.string().nullable().optional(),
  lineArtUrl: z.string().min(1),
  colorUrl: z.string().min(1),
  deliveryUrl: z.string().min(1),
  wallPosition: z.number().int(),
  readyAt: z.coerce.date().nullable().optional(),
});
export type WallMuralItem = z.infer<typeof WallMuralItemSchema>;

export const WallStateResponseSchema = z.object({
  device: WallDeviceSchema.nullable(),
  event: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    shortCode: z.string().min(6),
    theme: EventThemeSchema,
    status: EventStatusSchema,
  }),
  items: z.array(WallMuralItemSchema),
  streamPath: z.string().min(1),
});
export type WallStateResponse = z.infer<typeof WallStateResponseSchema>;

export const UpdateWallItemActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('remove'),
  }),
  z.object({
    action: z.literal('restore'),
  }),
  z.object({
    action: z.literal('move'),
    direction: z.enum(['up', 'down', 'top'], {
      errorMap: () => ({ message: 'Direção de movimentação inválida' }),
    }),
  }),
]);
export type UpdateWallItemAction = z.infer<typeof UpdateWallItemActionSchema>;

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

export const ALLOWED_UPLOAD_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const AllowedUploadMimeTypeSchema = z.enum(ALLOWED_UPLOAD_MIME_TYPES);
export type AllowedUploadMimeType = z.infer<typeof AllowedUploadMimeTypeSchema>;

export const PublicEventInfoSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(2),
  shortCode: z.string().min(6),
  status: EventStatusSchema,
  theme: EventThemeSchema,
  printEnabled: z.boolean(),
  consentVersion: z.string().min(1),
  maxUploadBytes: z.number().int().positive(),
  maxCopies: z.number().int().min(1).max(4),
});
export type PublicEventInfo = z.infer<typeof PublicEventInfoSchema>;

export const PresignUploadRequestSchema = z.object({
  contentType: AllowedUploadMimeTypeSchema,
  sizeBytes: z
    .number()
    .int('O tamanho do arquivo deve ser um inteiro em bytes')
    .positive('Arquivo vazio não é permitido'),
});
export type PresignUploadRequest = z.infer<typeof PresignUploadRequestSchema>;

export const PresignUploadResponseSchema = z.object({
  uploadUrl: z.string().url(),
  stagingKey: z.string().min(1),
  method: z.literal('PUT'),
  expiresInSeconds: z.number().int().positive(),
  requiredHeaders: z.record(z.string(), z.string()),
});
export type PresignUploadResponse = z.infer<typeof PresignUploadResponseSchema>;

export const CreateGuestJobSchema = GuestSubmissionSchema.extend({
  stagingKey: z.string().trim().min(1, 'Envie sua selfie antes de finalizar o pedido'),
  copies: z
    .number()
    .int('A quantidade de cópias deve ser um número inteiro')
    .min(1, 'Escolha no mínimo 1 cópia')
    .max(4, 'Limite máximo de 4 cópias por envio')
    .default(1),
});
export type CreateGuestJobInput = z.infer<typeof CreateGuestJobSchema>;

export const GuestJobTrackingSchema = z.object({
  jobId: z.string().min(1),
  eventName: z.string().min(1),
  eventCode: z.string().min(1),
  guestName: z.string().min(1),
  guestMessage: z.string().nullable().optional(),
  guestEmail: z.string().email().nullable().optional(),
  status: JobStatusSchema,
  copies: z.number().int().min(1),
  deliveryToken: z.string().min(1),
  trackingUrl: z.string().min(1),
  lineArtUrl: z.string().min(1).nullable().optional(),
  colorUrl: z.string().min(1).nullable().optional(),
  rejectionReason: z.string().nullable().optional(),
  errorMessage: z.string().nullable().optional(),
  consentVersion: z.string().optional(),
  consentAcceptedAt: z.coerce.date().optional(),
  assetsPurgedAt: z.coerce.date().nullable().optional(),
  createdAt: z.coerce.date(),
});
export type GuestJobTracking = z.infer<typeof GuestJobTrackingSchema>;

export const SendGuestEmailSchema = z.object({
  email: z.string().trim().email('Informe um e-mail válido').max(200).toLowerCase(),
});
export type SendGuestEmailInput = z.infer<typeof SendGuestEmailSchema>;

export const EventGalleryItemSchema = z.object({
  jobId: z.string().min(1),
  guestName: z.string().min(1),
  guestMessage: z.string().nullable().optional(),
  guestEmail: z.string().email().nullable().optional(),
  status: JobStatusSchema,
  deliveryToken: z.string().min(1),
  deliveryUrl: z.string().min(1),
  colorUrl: z.string().min(1).nullable(),
  lineArtUrl: z.string().min(1).nullable(),
  wallVisible: z.boolean(),
  wallPosition: z.number().int(),
  consentVersion: z.string().min(1),
  consentAcceptedAt: z.coerce.date(),
  readyAt: z.coerce.date().nullable().optional(),
  assetsPurgedAt: z.coerce.date().nullable().optional(),
  createdAt: z.coerce.date(),
});
export type EventGalleryItem = z.infer<typeof EventGalleryItemSchema>;

export const EventPurgeResultSchema = z.object({
  eventId: z.string().min(1),
  deletedStorageKeys: z.number().int().nonnegative(),
  removedJobs: z.number().int().nonnegative(),
  removedConsents: z.number().int().nonnegative(),
  archived: z.boolean(),
  purgedAt: z.coerce.date(),
});
export type EventPurgeResult = z.infer<typeof EventPurgeResultSchema>;

export const RetentionRunResultSchema = z.object({
  checkedAt: z.coerce.date(),
  purgedJobs: z.number().int().nonnegative(),
  deletedStorageKeys: z.number().int().nonnegative(),
});
export type RetentionRunResult = z.infer<typeof RetentionRunResultSchema>;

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
    lineArtUrl: z.string().min(1),
    timestamp: z.string().datetime(),
  }),
  z.object({
    type: z.literal('job.ready'),
    eventId: z.string().min(1),
    eventName: z.string().min(1).default('Evento FestaToon'),
    jobId: z.string().min(1),
    guestName: z.string().min(1),
    guestMessage: z.string().optional(),
    copies: z.number().int().min(1).max(4).default(1),
    printEnabled: z.boolean().default(false),
    lineArtUrl: z.string().min(1),
    colorUrl: z.string().min(1),
    deliveryUrl: z.string().min(1),
    timestamp: z.string().datetime(),
  }),
  z.object({
    type: z.literal('job.rejected'),
    eventId: z.string().min(1),
    jobId: z.string().min(1),
    reason: z.string().min(1),
    timestamp: z.string().datetime(),
  }),
  z.object({
    type: z.literal('job.failed'),
    eventId: z.string().min(1),
    jobId: z.string().min(1),
    errorMessage: z.string().min(1),
    creditRefunded: z.boolean(),
    timestamp: z.string().datetime(),
  }),
  z.object({
    type: z.literal('wall.item_removed'),
    eventId: z.string().min(1),
    jobId: z.string().min(1),
    timestamp: z.string().datetime(),
  }),
  z.object({
    type: z.literal('wall.order_updated'),
    eventId: z.string().min(1),
    orderedJobIds: z.array(z.string().min(1)),
    timestamp: z.string().datetime(),
  }),
]);
export type WallEvent = z.infer<typeof WallEventSchema>;

export const CreditPackageSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(2),
  description: z.string().min(2),
  credits: z.number().int().positive(),
  priceCents: z.number().int().positive(),
  currency: z.literal('BRL').default('BRL'),
  highlighted: z.boolean().default(false),
});
export type CreditPackage = z.infer<typeof CreditPackageSchema>;

export const PurchaseCreditsSchema = z.object({
  packageId: z.string().trim().min(1, 'Selecione um pacote de créditos'),
});
export type PurchaseCreditsInput = z.infer<typeof PurchaseCreditsSchema>;

export const CreditSummaryResponseSchema = z.object({
  balance: z.number().int(),
  isDemoMode: z.boolean(),
  hasPurchasedCredits: z.boolean(),
  packages: z.array(CreditPackageSchema),
  entries: z.array(CreditLedgerEntrySchema),
});
export type CreditSummaryResponse = z.infer<typeof CreditSummaryResponseSchema>;

export const MetricsSnapshotSchema = z.object({
  uptimeSeconds: z.number().nonnegative(),
  totalJobsProcessed: z.number().int().nonnegative(),
  readyJobs: z.number().int().nonnegative(),
  failedJobs: z.number().int().nonnegative(),
  rejectedJobs: z.number().int().nonnegative(),
  failureRate: z.number().min(0).max(1),
  rejectionRate: z.number().min(0).max(1),
  generationDurationMs: z.object({
    count: z.number().int().nonnegative(),
    avg: z.number().nonnegative(),
    min: z.number().nonnegative(),
    max: z.number().nonnegative(),
    p95: z.number().nonnegative(),
  }),
});
export type MetricsSnapshot = z.infer<typeof MetricsSnapshotSchema>;
