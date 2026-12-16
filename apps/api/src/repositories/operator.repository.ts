import { randomBytes, randomUUID } from 'node:crypto';
import type { PrismaClient } from '@festatoon/db';
import type {
  CreditLedgerRecord,
  EventStatus,
  EventTheme,
  JobStatus,
  NewCreditLedgerEntry,
} from '@festatoon/shared';
import { calculateCreditBalance } from '@festatoon/shared';

export interface OwnerRecord {
  id: string;
  name: string;
  slug: string;
  email: string;
  passwordHash: string;
  createdAt: Date;
  updatedAt: Date;
}

export type PublicOwnerRecord = Omit<OwnerRecord, 'passwordHash'>;

export interface RefreshTokenRecord {
  id: string;
  ownerId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface EventRecord {
  id: string;
  ownerId: string;
  name: string;
  shortCode: string;
  status: EventStatus;
  theme: EventTheme;
  printEnabled: boolean;
  moderationRequired: boolean;
  retentionDays: number;
  consentVersion: string;
  startsAt: Date | null;
  endsAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateOwnerParams {
  name: string;
  slug: string;
  email: string;
  passwordHash: string;
}

export interface CreateEventParams {
  ownerId: string;
  name: string;
  shortCode: string;
  status: EventStatus;
  theme: EventTheme;
  printEnabled: boolean;
  retentionDays: number;
}

export interface UpdateEventParams {
  name?: string;
  status?: EventStatus;
  theme?: EventTheme;
  printEnabled?: boolean;
  retentionDays?: number;
}

export interface JobRecord {
  id: string;
  ownerId: string;
  eventId: string;
  status: JobStatus;
  guestName: string;
  guestMessage: string | null;
  guestEmail: string | null;
  copies: number;
  deliveryToken: string;
  selfieKey: string | null;
  lineArtKey: string | null;
  colorKey: string | null;
  rejectionReason: string | null;
  errorMessage: string | null;
  consentAccepted: boolean;
  consentVersion: string;
  consentAcceptedAt: Date;
  consentIpHash: string | null;
  consentUserAgent: string | null;
  lineArtReadyAt: Date | null;
  colorReadyAt: Date | null;
  readyAt: Date | null;
  selfiePurgeAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpdateJobStateParams {
  status?: JobStatus;
  lineArtKey?: string;
  colorKey?: string;
  rejectionReason?: string | null;
  errorMessage?: string | null;
  lineArtReadyAt?: Date;
  colorReadyAt?: Date;
  readyAt?: Date;
}

export interface StoredCreditEntry extends CreditLedgerRecord {
  id: string;
  createdAt: Date;
}

export interface CreateJobParams {
  ownerId: string;
  eventId: string;
  guestName: string;
  guestMessage: string | null;
  guestEmail: string | null;
  copies: number;
  deliveryToken: string;
  selfieKey: string;
  consentAccepted: boolean;
  consentVersion: string;
  consentIpHash: string | null;
  consentUserAgent: string | null;
  selfiePurgeAt: Date;
}

/**
 * Repositório para persistência de operadores, tokens de refresh e eventos.
 */
export interface OperatorRepository {
  findOwnerByEmail(email: string): Promise<OwnerRecord | null>;
  findOwnerById(id: string): Promise<OwnerRecord | null>;
  createOwner(params: CreateOwnerParams): Promise<OwnerRecord>;

  saveRefreshToken(params: {
    ownerId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<RefreshTokenRecord>;
  findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null>;
  revokeRefreshTokenByHash(tokenHash: string): Promise<void>;

  listEventsByOwner(ownerId: string): Promise<EventRecord[]>;
  findEventById(id: string): Promise<EventRecord | null>;
  findEventByShortCode(shortCode: string): Promise<EventRecord | null>;
  createEvent(params: CreateEventParams): Promise<EventRecord>;
  updateEvent(id: string, params: UpdateEventParams): Promise<EventRecord>;
  deleteEvent(id: string): Promise<void>;

  createJob(params: CreateJobParams): Promise<JobRecord>;
  findJobById(id: string): Promise<JobRecord | null>;
  findJobByDeliveryToken(deliveryToken: string): Promise<JobRecord | null>;
  updateJobState(id: string, params: UpdateJobStateParams): Promise<JobRecord>;

  listOwnerCreditEntries(ownerId: string): Promise<StoredCreditEntry[]>;
  getOwnerCreditBalance(ownerId: string): Promise<number>;
  appendCreditEntry(entry: NewCreditLedgerEntry): Promise<StoredCreditEntry>;
}

/**
 * Gera slug único a partir do nome do operador.
 */
export function buildOwnerSlug(name: string): string {
  const normalized = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

  const prefix = normalized.length >= 2 ? normalized : 'operador';
  const suffix = randomBytes(3).toString('hex');
  return `${prefix}-${suffix}`;
}

/**
 * Implementação em memória para testes determinísticos e execução local sem banco.
 */
export class InMemoryOperatorRepository implements OperatorRepository {
  private readonly owners = new Map<string, OwnerRecord>();
  private readonly refreshTokens = new Map<string, RefreshTokenRecord>();
  private readonly events = new Map<string, EventRecord>();
  private readonly jobs = new Map<string, JobRecord>();
  private readonly creditEntries: StoredCreditEntry[] = [];

  async findOwnerByEmail(email: string): Promise<OwnerRecord | null> {
    const normalized = email.trim().toLowerCase();
    for (const owner of this.owners.values()) {
      if (owner.email === normalized) {
        return { ...owner };
      }
    }
    return null;
  }

  async findOwnerById(id: string): Promise<OwnerRecord | null> {
    const owner = this.owners.get(id);
    return owner ? { ...owner } : null;
  }

  async createOwner(params: CreateOwnerParams): Promise<OwnerRecord> {
    const now = new Date();
    const record: OwnerRecord = {
      id: `own_${randomUUID()}`,
      name: params.name,
      slug: params.slug,
      email: params.email.trim().toLowerCase(),
      passwordHash: params.passwordHash,
      createdAt: now,
      updatedAt: now,
    };
    this.owners.set(record.id, record);
    return { ...record };
  }

  async saveRefreshToken(params: {
    ownerId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<RefreshTokenRecord> {
    const record: RefreshTokenRecord = {
      id: `rt_${randomUUID()}`,
      ownerId: params.ownerId,
      tokenHash: params.tokenHash,
      expiresAt: params.expiresAt,
      revokedAt: null,
      createdAt: new Date(),
    };
    this.refreshTokens.set(record.tokenHash, record);
    return { ...record };
  }

  async findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const record = this.refreshTokens.get(tokenHash);
    return record ? { ...record } : null;
  }

  async revokeRefreshTokenByHash(tokenHash: string): Promise<void> {
    const record = this.refreshTokens.get(tokenHash);
    if (record && !record.revokedAt) {
      this.refreshTokens.set(tokenHash, {
        ...record,
        revokedAt: new Date(),
      });
    }
  }

  async listEventsByOwner(ownerId: string): Promise<EventRecord[]> {
    return Array.from(this.events.values())
      .filter((event) => event.ownerId === ownerId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((event) => ({ ...event }));
  }

  async findEventById(id: string): Promise<EventRecord | null> {
    const event = this.events.get(id);
    return event ? { ...event } : null;
  }

  async findEventByShortCode(shortCode: string): Promise<EventRecord | null> {
    for (const event of this.events.values()) {
      if (event.shortCode === shortCode) {
        return { ...event };
      }
    }
    return null;
  }

  async createEvent(params: CreateEventParams): Promise<EventRecord> {
    const now = new Date();
    const record: EventRecord = {
      id: `evt_${randomUUID()}`,
      ownerId: params.ownerId,
      name: params.name,
      shortCode: params.shortCode,
      status: params.status,
      theme: params.theme,
      printEnabled: params.printEnabled,
      moderationRequired: true,
      retentionDays: params.retentionDays,
      consentVersion: 'v1.0',
      startsAt: null,
      endsAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.events.set(record.id, record);
    return { ...record };
  }

  async updateEvent(id: string, params: UpdateEventParams): Promise<EventRecord> {
    const existing = this.events.get(id);
    if (!existing) {
      throw new Error(`Evento não encontrado: ${id}`);
    }

    const updated: EventRecord = {
      ...existing,
      ...(params.name !== undefined ? { name: params.name } : {}),
      ...(params.status !== undefined ? { status: params.status } : {}),
      ...(params.theme !== undefined ? { theme: params.theme } : {}),
      ...(params.printEnabled !== undefined ? { printEnabled: params.printEnabled } : {}),
      ...(params.retentionDays !== undefined ? { retentionDays: params.retentionDays } : {}),
      updatedAt: new Date(),
    };
    this.events.set(id, updated);
    return { ...updated };
  }

  async deleteEvent(id: string): Promise<void> {
    this.events.delete(id);
  }

  async createJob(params: CreateJobParams): Promise<JobRecord> {
    const now = new Date();
    const record: JobRecord = {
      id: `job_${randomUUID()}`,
      ownerId: params.ownerId,
      eventId: params.eventId,
      status: 'uploaded',
      guestName: params.guestName,
      guestMessage: params.guestMessage,
      guestEmail: params.guestEmail,
      copies: params.copies,
      deliveryToken: params.deliveryToken,
      selfieKey: params.selfieKey,
      lineArtKey: null,
      colorKey: null,
      rejectionReason: null,
      errorMessage: null,
      consentAccepted: params.consentAccepted,
      consentVersion: params.consentVersion,
      consentAcceptedAt: now,
      consentIpHash: params.consentIpHash,
      consentUserAgent: params.consentUserAgent,
      lineArtReadyAt: null,
      colorReadyAt: null,
      readyAt: null,
      selfiePurgeAt: params.selfiePurgeAt,
      createdAt: now,
      updatedAt: now,
    };
    this.jobs.set(record.id, record);
    return { ...record };
  }

  async findJobById(id: string): Promise<JobRecord | null> {
    const job = this.jobs.get(id);
    return job ? { ...job } : null;
  }

  async findJobByDeliveryToken(deliveryToken: string): Promise<JobRecord | null> {
    for (const job of this.jobs.values()) {
      if (job.deliveryToken === deliveryToken) {
        return { ...job };
      }
    }
    return null;
  }

  async updateJobState(id: string, params: UpdateJobStateParams): Promise<JobRecord> {
    const existing = this.jobs.get(id);
    if (!existing) {
      throw new Error(`Job não encontrado: ${id}`);
    }

    const updated: JobRecord = {
      ...existing,
      ...(params.status !== undefined ? { status: params.status } : {}),
      ...(params.lineArtKey !== undefined ? { lineArtKey: params.lineArtKey } : {}),
      ...(params.colorKey !== undefined ? { colorKey: params.colorKey } : {}),
      ...(params.rejectionReason !== undefined ? { rejectionReason: params.rejectionReason } : {}),
      ...(params.errorMessage !== undefined ? { errorMessage: params.errorMessage } : {}),
      ...(params.lineArtReadyAt !== undefined ? { lineArtReadyAt: params.lineArtReadyAt } : {}),
      ...(params.colorReadyAt !== undefined ? { colorReadyAt: params.colorReadyAt } : {}),
      ...(params.readyAt !== undefined ? { readyAt: params.readyAt } : {}),
      updatedAt: new Date(),
    };
    this.jobs.set(id, updated);
    return { ...updated };
  }

  async listOwnerCreditEntries(ownerId: string): Promise<StoredCreditEntry[]> {
    return this.creditEntries
      .filter((entry) => entry.ownerId === ownerId)
      .map((entry) => ({ ...entry }));
  }

  async getOwnerCreditBalance(ownerId: string): Promise<number> {
    return calculateCreditBalance(await this.listOwnerCreditEntries(ownerId));
  }

  async appendCreditEntry(entry: NewCreditLedgerEntry): Promise<StoredCreditEntry> {
    const existing = this.creditEntries.find((item) => item.idempotencyKey === entry.idempotencyKey);
    if (existing) {
      return { ...existing };
    }

    const created: StoredCreditEntry = {
      ...entry,
      id: `led_${randomUUID()}`,
      createdAt: new Date(),
    };
    this.creditEntries.push(created);
    return { ...created };
  }
}

/**
 * Implementação PostgreSQL via Prisma para produção e desenvolvimento com banco.
 */
export class PrismaOperatorRepository implements OperatorRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findOwnerByEmail(email: string): Promise<OwnerRecord | null> {
    return this.prisma.owner.findUnique({
      where: { email: email.trim().toLowerCase() },
    });
  }

  async findOwnerById(id: string): Promise<OwnerRecord | null> {
    return this.prisma.owner.findUnique({
      where: { id },
    });
  }

  async createOwner(params: CreateOwnerParams): Promise<OwnerRecord> {
    return this.prisma.owner.create({
      data: {
        name: params.name,
        slug: params.slug,
        email: params.email.trim().toLowerCase(),
        passwordHash: params.passwordHash,
      },
    });
  }

  async saveRefreshToken(params: {
    ownerId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<RefreshTokenRecord> {
    return this.prisma.refreshToken.create({
      data: {
        ownerId: params.ownerId,
        tokenHash: params.tokenHash,
        expiresAt: params.expiresAt,
      },
    });
  }

  async findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    return this.prisma.refreshToken.findUnique({
      where: { tokenHash },
    });
  }

  async revokeRefreshTokenByHash(tokenHash: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async listEventsByOwner(ownerId: string): Promise<EventRecord[]> {
    const rows = await this.prisma.event.findMany({
      where: { ownerId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapEvent(row));
  }

  async findEventById(id: string): Promise<EventRecord | null> {
    const row = await this.prisma.event.findUnique({ where: { id } });
    return row ? this.mapEvent(row) : null;
  }

  async findEventByShortCode(shortCode: string): Promise<EventRecord | null> {
    const row = await this.prisma.event.findUnique({ where: { shortCode } });
    return row ? this.mapEvent(row) : null;
  }

  async createEvent(params: CreateEventParams): Promise<EventRecord> {
    const row = await this.prisma.event.create({
      data: {
        ownerId: params.ownerId,
        name: params.name,
        shortCode: params.shortCode,
        status: params.status,
        theme: params.theme,
        printEnabled: params.printEnabled,
        retentionDays: params.retentionDays,
      },
    });
    return this.mapEvent(row);
  }

  async updateEvent(id: string, params: UpdateEventParams): Promise<EventRecord> {
    const row = await this.prisma.event.update({
      where: { id },
      data: {
        ...(params.name !== undefined ? { name: params.name } : {}),
        ...(params.status !== undefined ? { status: params.status } : {}),
        ...(params.theme !== undefined ? { theme: params.theme } : {}),
        ...(params.printEnabled !== undefined ? { printEnabled: params.printEnabled } : {}),
        ...(params.retentionDays !== undefined ? { retentionDays: params.retentionDays } : {}),
      },
    });
    return this.mapEvent(row);
  }

  async deleteEvent(id: string): Promise<void> {
    await this.prisma.event.delete({ where: { id } });
  }

  private readonly jobSelect = {
    id: true,
    ownerId: true,
    eventId: true,
    status: true,
    guestName: true,
    guestMessage: true,
    guestEmail: true,
    copies: true,
    deliveryToken: true,
    selfieKey: true,
    lineArtKey: true,
    colorKey: true,
    rejectionReason: true,
    errorMessage: true,
    consentAccepted: true,
    consentVersion: true,
    consentAcceptedAt: true,
    consentIpHash: true,
    consentUserAgent: true,
    lineArtReadyAt: true,
    colorReadyAt: true,
    readyAt: true,
    selfiePurgeAt: true,
    createdAt: true,
    updatedAt: true,
  } as const;

  async createJob(params: CreateJobParams): Promise<JobRecord> {
    return this.prisma.job.create({
      data: {
        ownerId: params.ownerId,
        eventId: params.eventId,
        status: 'uploaded',
        guestName: params.guestName,
        guestMessage: params.guestMessage,
        guestEmail: params.guestEmail,
        copies: params.copies,
        deliveryToken: params.deliveryToken,
        selfieKey: params.selfieKey,
        consentAccepted: params.consentAccepted,
        consentVersion: params.consentVersion,
        consentIpHash: params.consentIpHash,
        consentUserAgent: params.consentUserAgent,
        selfiePurgeAt: params.selfiePurgeAt,
      },
      select: this.jobSelect,
    });
  }

  async findJobById(id: string): Promise<JobRecord | null> {
    return this.prisma.job.findUnique({
      where: { id },
      select: this.jobSelect,
    });
  }

  async findJobByDeliveryToken(deliveryToken: string): Promise<JobRecord | null> {
    return this.prisma.job.findUnique({
      where: { deliveryToken },
      select: this.jobSelect,
    });
  }

  async updateJobState(id: string, params: UpdateJobStateParams): Promise<JobRecord> {
    return this.prisma.job.update({
      where: { id },
      data: {
        ...(params.status !== undefined ? { status: params.status } : {}),
        ...(params.lineArtKey !== undefined ? { lineArtKey: params.lineArtKey } : {}),
        ...(params.colorKey !== undefined ? { colorKey: params.colorKey } : {}),
        ...(params.rejectionReason !== undefined
          ? { rejectionReason: params.rejectionReason }
          : {}),
        ...(params.errorMessage !== undefined ? { errorMessage: params.errorMessage } : {}),
        ...(params.lineArtReadyAt !== undefined ? { lineArtReadyAt: params.lineArtReadyAt } : {}),
        ...(params.colorReadyAt !== undefined ? { colorReadyAt: params.colorReadyAt } : {}),
        ...(params.readyAt !== undefined ? { readyAt: params.readyAt } : {}),
      },
      select: this.jobSelect,
    });
  }

  async listOwnerCreditEntries(ownerId: string): Promise<StoredCreditEntry[]> {
    return this.prisma.creditLedger.findMany({
      where: { ownerId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async getOwnerCreditBalance(ownerId: string): Promise<number> {
    const aggregate = await this.prisma.creditLedger.aggregate({
      where: { ownerId },
      _sum: { amount: true },
    });
    return aggregate._sum.amount ?? 0;
  }

  async appendCreditEntry(entry: NewCreditLedgerEntry): Promise<StoredCreditEntry> {
    const existing = await this.prisma.creditLedger.findUnique({
      where: { idempotencyKey: entry.idempotencyKey },
    });
    if (existing) {
      return existing;
    }

    return this.prisma.creditLedger.create({
      data: {
        ownerId: entry.ownerId,
        eventId: entry.eventId ?? null,
        jobId: entry.jobId ?? null,
        entryType: entry.entryType,
        amount: entry.amount,
        reason: entry.reason,
        idempotencyKey: entry.idempotencyKey,
      },
    });
  }

  private mapEvent(row: {
    id: string;
    ownerId: string;
    name: string;
    shortCode: string;
    status: EventStatus;
    theme: string;
    printEnabled: boolean;
    moderationRequired: boolean;
    retentionDays: number;
    consentVersion: string;
    startsAt: Date | null;
    endsAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }): EventRecord {
    return {
      ...row,
      theme: row.theme as EventTheme,
    };
  }
}
