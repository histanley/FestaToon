import { randomBytes, randomUUID } from 'node:crypto';
import type { PrismaClient } from '@festatoon/db';
import type {
  CreditLedgerRecord,
  EventStatus,
  EventTheme,
  JobStatus,
  NewCreditLedgerEntry,
  WallDeviceStatus,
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
  printAssetKey: string | null;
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
  printedAt: Date | null;
  wallVisible: boolean;
  wallPosition: number;
  selfiePurgeAt: Date | null;
  selfiePurgedAt: Date | null;
  assetsPurgedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ConsentRecordItem {
  id: string;
  ownerId: string;
  eventId: string;
  jobId: string;
  consentVersion: string;
  privacyPolicyVersion: string;
  termsVersion: string;
  accepted: boolean;
  acceptedAt: Date;
  ipHash: string | null;
  userAgent: string | null;
}

export interface WallDeviceRecord {
  id: string;
  ownerId: string;
  eventId: string;
  name: string;
  deviceCode: string;
  status: WallDeviceStatus;
  lastHeartbeatAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateWallDeviceParams {
  ownerId: string;
  eventId: string;
  name: string;
  deviceCode: string;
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
  printedAt?: Date;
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
  listJobsByEvent(eventId: string): Promise<JobRecord[]>;
  updateJobState(id: string, params: UpdateJobStateParams): Promise<JobRecord>;
  updateJobGuestEmail(id: string, email: string): Promise<JobRecord>;

  findConsentByJobId(jobId: string): Promise<ConsentRecordItem | null>;
  listConsentsByEvent(eventId: string): Promise<ConsentRecordItem[]>;
  listExpiredJobs(now: Date): Promise<JobRecord[]>;
  anonymizeAndMarkJobPurged(jobId: string, purgedAt: Date): Promise<JobRecord>;
  purgeEventPersonalRecords(eventId: string): Promise<{
    removedJobs: number;
    removedConsents: number;
    removedWallDevices: number;
  }>;

  listOwnerCreditEntries(ownerId: string): Promise<StoredCreditEntry[]>;
  getOwnerCreditBalance(ownerId: string): Promise<number>;
  appendCreditEntry(entry: NewCreditLedgerEntry): Promise<StoredCreditEntry>;

  createWallDevice(params: CreateWallDeviceParams): Promise<WallDeviceRecord>;
  listWallDevicesByEvent(eventId: string): Promise<WallDeviceRecord[]>;
  findWallDeviceByCode(deviceCode: string): Promise<WallDeviceRecord | null>;
  findWallDeviceById(id: string): Promise<WallDeviceRecord | null>;
  touchWallDeviceHeartbeat(id: string, status: WallDeviceStatus): Promise<WallDeviceRecord>;
  deleteWallDevice(id: string): Promise<void>;

  listWallMuralItems(eventId: string): Promise<JobRecord[]>;
  setJobWallVisibility(jobId: string, visible: boolean): Promise<JobRecord>;
  reorderWallMuralItems(eventId: string, orderedJobIds: string[]): Promise<JobRecord[]>;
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
  private readonly consents = new Map<string, ConsentRecordItem>();
  private readonly wallDevices = new Map<string, WallDeviceRecord>();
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
    await this.purgeEventPersonalRecords(id);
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
      printAssetKey: null,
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
      printedAt: null,
      wallVisible: true,
      wallPosition: 0,
      selfiePurgeAt: params.selfiePurgeAt,
      selfiePurgedAt: null,
      assetsPurgedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.jobs.set(record.id, record);

    const consent: ConsentRecordItem = {
      id: `con_${randomUUID()}`,
      ownerId: params.ownerId,
      eventId: params.eventId,
      jobId: record.id,
      consentVersion: params.consentVersion,
      privacyPolicyVersion: 'v1.0',
      termsVersion: 'v1.0',
      accepted: params.consentAccepted,
      acceptedAt: now,
      ipHash: params.consentIpHash,
      userAgent: params.consentUserAgent,
    };
    this.consents.set(record.id, consent);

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

  async listJobsByEvent(eventId: string): Promise<JobRecord[]> {
    return Array.from(this.jobs.values())
      .filter((job) => job.eventId === eventId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((job) => ({ ...job }));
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
      ...(params.printedAt !== undefined ? { printedAt: params.printedAt } : {}),
      updatedAt: new Date(),
    };
    this.jobs.set(id, updated);
    return { ...updated };
  }

  async updateJobGuestEmail(id: string, email: string): Promise<JobRecord> {
    const existing = this.jobs.get(id);
    if (!existing) {
      throw new Error(`Job não encontrado: ${id}`);
    }
    const updated: JobRecord = {
      ...existing,
      guestEmail: email.trim().toLowerCase(),
      updatedAt: new Date(),
    };
    this.jobs.set(id, updated);
    return { ...updated };
  }

  async findConsentByJobId(jobId: string): Promise<ConsentRecordItem | null> {
    const consent = this.consents.get(jobId);
    return consent ? { ...consent } : null;
  }

  async listConsentsByEvent(eventId: string): Promise<ConsentRecordItem[]> {
    return Array.from(this.consents.values())
      .filter((item) => item.eventId === eventId)
      .sort((a, b) => b.acceptedAt.getTime() - a.acceptedAt.getTime())
      .map((item) => ({ ...item }));
  }

  async listExpiredJobs(now: Date): Promise<JobRecord[]> {
    return Array.from(this.jobs.values())
      .filter(
        (job) =>
          job.selfiePurgeAt !== null &&
          job.selfiePurgeAt.getTime() <= now.getTime() &&
          job.assetsPurgedAt === null,
      )
      .map((job) => ({ ...job }));
  }

  async anonymizeAndMarkJobPurged(jobId: string, purgedAt: Date): Promise<JobRecord> {
    const existing = this.jobs.get(jobId);
    if (!existing) {
      throw new Error(`Job não encontrado: ${jobId}`);
    }

    const updated: JobRecord = {
      ...existing,
      guestName: 'Convidado removido',
      guestMessage: null,
      guestEmail: null,
      selfieKey: null,
      lineArtKey: null,
      colorKey: null,
      printAssetKey: null,
      consentIpHash: null,
      consentUserAgent: null,
      wallVisible: false,
      selfiePurgedAt: existing.selfiePurgedAt ?? purgedAt,
      assetsPurgedAt: purgedAt,
      updatedAt: purgedAt,
    };
    this.jobs.set(jobId, updated);

    const consent = this.consents.get(jobId);
    if (consent) {
      this.consents.set(jobId, {
        ...consent,
        ipHash: null,
        userAgent: null,
      });
    }

    return { ...updated };
  }

  async purgeEventPersonalRecords(eventId: string): Promise<{
    removedJobs: number;
    removedConsents: number;
    removedWallDevices: number;
  }> {
    let removedConsents = 0;
    for (const [jobId, consent] of this.consents.entries()) {
      if (consent.eventId === eventId) {
        this.consents.delete(jobId);
        removedConsents += 1;
      }
    }

    const removedJobIds = new Set<string>();
    for (const [jobId, job] of this.jobs.entries()) {
      if (job.eventId === eventId) {
        removedJobIds.add(jobId);
        this.jobs.delete(jobId);
      }
    }

    let removedWallDevices = 0;
    for (const [deviceId, device] of this.wallDevices.entries()) {
      if (device.eventId === eventId) {
        this.wallDevices.delete(deviceId);
        removedWallDevices += 1;
      }
    }

    for (const entry of this.creditEntries) {
      if (entry.eventId === eventId) {
        entry.eventId = null;
      }
      if (entry.jobId && removedJobIds.has(entry.jobId)) {
        entry.jobId = null;
      }
    }

    return {
      removedJobs: removedJobIds.size,
      removedConsents,
      removedWallDevices,
    };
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

  async createWallDevice(params: CreateWallDeviceParams): Promise<WallDeviceRecord> {
    const now = new Date();
    const record: WallDeviceRecord = {
      id: `wall_${randomUUID()}`,
      ownerId: params.ownerId,
      eventId: params.eventId,
      name: params.name,
      deviceCode: params.deviceCode.trim().toUpperCase(),
      status: 'offline',
      lastHeartbeatAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.wallDevices.set(record.id, record);
    return { ...record };
  }

  async listWallDevicesByEvent(eventId: string): Promise<WallDeviceRecord[]> {
    return Array.from(this.wallDevices.values())
      .filter((device) => device.eventId === eventId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((device) => ({ ...device }));
  }

  async findWallDeviceByCode(deviceCode: string): Promise<WallDeviceRecord | null> {
    const normalized = deviceCode.trim().toUpperCase();
    for (const device of this.wallDevices.values()) {
      if (device.deviceCode === normalized) {
        return { ...device };
      }
    }
    return null;
  }

  async findWallDeviceById(id: string): Promise<WallDeviceRecord | null> {
    const device = this.wallDevices.get(id);
    return device ? { ...device } : null;
  }

  async touchWallDeviceHeartbeat(
    id: string,
    status: WallDeviceStatus,
  ): Promise<WallDeviceRecord> {
    const existing = this.wallDevices.get(id);
    if (!existing) {
      throw new Error(`Dispositivo de telão não encontrado: ${id}`);
    }
    const now = new Date();
    const updated: WallDeviceRecord = {
      ...existing,
      status,
      lastHeartbeatAt: now,
      updatedAt: now,
    };
    this.wallDevices.set(id, updated);
    return { ...updated };
  }

  async deleteWallDevice(id: string): Promise<void> {
    this.wallDevices.delete(id);
  }

  async listWallMuralItems(eventId: string): Promise<JobRecord[]> {
    return Array.from(this.jobs.values())
      .filter(
        (job) =>
          job.eventId === eventId &&
          (job.status === 'ready' || job.status === 'printed') &&
          job.wallVisible &&
          Boolean(job.colorKey),
      )
      .sort((a, b) => {
        if (a.wallPosition !== b.wallPosition) {
          return a.wallPosition - b.wallPosition;
        }
        return (b.readyAt?.getTime() ?? 0) - (a.readyAt?.getTime() ?? 0);
      })
      .map((job) => ({ ...job }));
  }

  async setJobWallVisibility(jobId: string, visible: boolean): Promise<JobRecord> {
    const existing = this.jobs.get(jobId);
    if (!existing) {
      throw new Error(`Job não encontrado: ${jobId}`);
    }
    const updated: JobRecord = {
      ...existing,
      wallVisible: visible,
      updatedAt: new Date(),
    };
    this.jobs.set(jobId, updated);
    return { ...updated };
  }

  async reorderWallMuralItems(eventId: string, orderedJobIds: string[]): Promise<JobRecord[]> {
    const now = new Date();
    orderedJobIds.forEach((jobId, index) => {
      const existing = this.jobs.get(jobId);
      if (existing && existing.eventId === eventId) {
        this.jobs.set(jobId, {
          ...existing,
          wallPosition: index + 1,
          updatedAt: now,
        });
      }
    });
    return this.listWallMuralItems(eventId);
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
    printAssetKey: true,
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
    printedAt: true,
    wallVisible: true,
    wallPosition: true,
    selfiePurgeAt: true,
    selfiePurgedAt: true,
    assetsPurgedAt: true,
    createdAt: true,
    updatedAt: true,
  } as const;

  async createJob(params: CreateJobParams): Promise<JobRecord> {
    return this.prisma.$transaction(async (tx) => {
      const job = await tx.job.create({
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

      await tx.consentRecord.create({
        data: {
          ownerId: params.ownerId,
          eventId: params.eventId,
          jobId: job.id,
          consentVersion: params.consentVersion,
          privacyPolicyVersion: 'v1.0',
          termsVersion: 'v1.0',
          accepted: params.consentAccepted,
          acceptedAt: job.consentAcceptedAt,
          ipHash: params.consentIpHash,
          userAgent: params.consentUserAgent,
        },
      });

      return job;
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

  async listJobsByEvent(eventId: string): Promise<JobRecord[]> {
    return this.prisma.job.findMany({
      where: { eventId },
      orderBy: { createdAt: 'desc' },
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
        ...(params.printedAt !== undefined ? { printedAt: params.printedAt } : {}),
      },
      select: this.jobSelect,
    });
  }

  async updateJobGuestEmail(id: string, email: string): Promise<JobRecord> {
    return this.prisma.job.update({
      where: { id },
      data: { guestEmail: email.trim().toLowerCase() },
      select: this.jobSelect,
    });
  }

  async findConsentByJobId(jobId: string): Promise<ConsentRecordItem | null> {
    return this.prisma.consentRecord.findUnique({
      where: { jobId },
    });
  }

  async listConsentsByEvent(eventId: string): Promise<ConsentRecordItem[]> {
    return this.prisma.consentRecord.findMany({
      where: { eventId },
      orderBy: { acceptedAt: 'desc' },
    });
  }

  async listExpiredJobs(now: Date): Promise<JobRecord[]> {
    return this.prisma.job.findMany({
      where: {
        selfiePurgeAt: { lte: now },
        assetsPurgedAt: null,
      },
      select: this.jobSelect,
    });
  }

  async anonymizeAndMarkJobPurged(jobId: string, purgedAt: Date): Promise<JobRecord> {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.job.update({
        where: { id: jobId },
        data: {
          guestName: 'Convidado removido',
          guestMessage: null,
          guestEmail: null,
          selfieKey: null,
          lineArtKey: null,
          colorKey: null,
          printAssetKey: null,
          consentIpHash: null,
          consentUserAgent: null,
          wallVisible: false,
          selfiePurgedAt: purgedAt,
          assetsPurgedAt: purgedAt,
        },
        select: this.jobSelect,
      });

      await tx.consentRecord.updateMany({
        where: { jobId },
        data: {
          ipHash: null,
          userAgent: null,
        },
      });

      return updated;
    });
  }

  async purgeEventPersonalRecords(eventId: string): Promise<{
    removedJobs: number;
    removedConsents: number;
    removedWallDevices: number;
  }> {
    return this.prisma.$transaction(async (tx) => {
      const deletedConsents = await tx.consentRecord.deleteMany({ where: { eventId } });
      const deletedJobs = await tx.job.deleteMany({ where: { eventId } });
      const deletedDevices = await tx.wallDevice.deleteMany({ where: { eventId } });
      return {
        removedJobs: deletedJobs.count,
        removedConsents: deletedConsents.count,
        removedWallDevices: deletedDevices.count,
      };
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

  async createWallDevice(params: CreateWallDeviceParams): Promise<WallDeviceRecord> {
    return this.prisma.wallDevice.create({
      data: {
        ownerId: params.ownerId,
        eventId: params.eventId,
        name: params.name,
        deviceCode: params.deviceCode.trim().toUpperCase(),
        status: 'offline',
      },
    });
  }

  async listWallDevicesByEvent(eventId: string): Promise<WallDeviceRecord[]> {
    return this.prisma.wallDevice.findMany({
      where: { eventId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findWallDeviceByCode(deviceCode: string): Promise<WallDeviceRecord | null> {
    return this.prisma.wallDevice.findUnique({
      where: { deviceCode: deviceCode.trim().toUpperCase() },
    });
  }

  async findWallDeviceById(id: string): Promise<WallDeviceRecord | null> {
    return this.prisma.wallDevice.findUnique({
      where: { id },
    });
  }

  async touchWallDeviceHeartbeat(
    id: string,
    status: WallDeviceStatus,
  ): Promise<WallDeviceRecord> {
    return this.prisma.wallDevice.update({
      where: { id },
      data: {
        status,
        lastHeartbeatAt: new Date(),
      },
    });
  }

  async deleteWallDevice(id: string): Promise<void> {
    await this.prisma.wallDevice.delete({ where: { id } });
  }

  async listWallMuralItems(eventId: string): Promise<JobRecord[]> {
    return this.prisma.job.findMany({
      where: {
        eventId,
        wallVisible: true,
        status: { in: ['ready', 'printed'] },
        colorKey: { not: null },
      },
      orderBy: [{ wallPosition: 'asc' }, { readyAt: 'desc' }],
      select: this.jobSelect,
    });
  }

  async setJobWallVisibility(jobId: string, visible: boolean): Promise<JobRecord> {
    return this.prisma.job.update({
      where: { id: jobId },
      data: { wallVisible: visible },
      select: this.jobSelect,
    });
  }

  async reorderWallMuralItems(eventId: string, orderedJobIds: string[]): Promise<JobRecord[]> {
    await this.prisma.$transaction(
      orderedJobIds.map((jobId, index) =>
        this.prisma.job.updateMany({
          where: { id: jobId, eventId },
          data: { wallPosition: index + 1 },
        }),
      ),
    );
    return this.listWallMuralItems(eventId);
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
