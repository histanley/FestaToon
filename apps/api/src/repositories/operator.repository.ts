import { randomBytes, randomUUID } from 'node:crypto';
import type { PrismaClient } from '@festatoon/db';
import type { EventStatus, EventTheme } from '@festatoon/shared';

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
