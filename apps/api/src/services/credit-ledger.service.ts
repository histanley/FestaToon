import type { PrismaClient } from '@festatoon/db';
import {
  assertValidJobTransition,
  calculateCreditBalance,
  evaluateCreditActionForTransition,
  type CreditLedgerEntryType,
  type CreditLedgerRecord,
  type JobStatus,
  type NewCreditLedgerEntry,
} from '@festatoon/shared';

export interface StoredJobRecord {
  id: string;
  ownerId: string;
  eventId: string;
  status: JobStatus;
  rejectionReason?: string | null;
  errorMessage?: string | null;
}

export interface StoredCreditLedgerEntry extends CreditLedgerRecord {
  id: string;
  createdAt: Date;
}

/**
 * Append-only persistence port for job transitions and credit ledger entries.
 * Notice there are intentionally no update or delete methods on ledger entries.
 */
export interface CreditLedgerStore {
  getOwnerBalance(ownerId: string): Promise<number>;
  listOwnerEntries(ownerId: string): Promise<StoredCreditLedgerEntry[]>;
  appendEntry(entry: NewCreditLedgerEntry): Promise<StoredCreditLedgerEntry>;
  transitionJobWithLedger(params: {
    jobId: string;
    toStatus: JobStatus;
    cost?: number;
    rejectionReason?: string;
    errorMessage?: string;
  }): Promise<{
    job: StoredJobRecord;
    ledgerEntry: StoredCreditLedgerEntry | null;
    balanceAfter: number;
  }>;
}

/**
 * In-memory append-only store for deterministic unit tests without PostgreSQL.
 */
export class InMemoryCreditLedgerStore implements CreditLedgerStore {
  private readonly jobs = new Map<string, StoredJobRecord>();
  private readonly entries: StoredCreditLedgerEntry[] = [];
  private sequence = 0;

  seedJob(job: StoredJobRecord): void {
    this.jobs.set(job.id, { ...job });
  }

  async getOwnerBalance(ownerId: string): Promise<number> {
    const ownerEntries = this.entries.filter((entry) => entry.ownerId === ownerId);
    return calculateCreditBalance(ownerEntries);
  }

  async listOwnerEntries(ownerId: string): Promise<StoredCreditLedgerEntry[]> {
    return this.entries
      .filter((entry) => entry.ownerId === ownerId)
      .map((entry) => ({ ...entry }));
  }

  async appendEntry(entry: NewCreditLedgerEntry): Promise<StoredCreditLedgerEntry> {
    const existing = this.entries.find((item) => item.idempotencyKey === entry.idempotencyKey);
    if (existing) {
      return { ...existing };
    }

    const created: StoredCreditLedgerEntry = {
      ...entry,
      id: `led_${++this.sequence}`,
      createdAt: new Date(),
    };
    this.entries.push(created);
    return { ...created };
  }

  async transitionJobWithLedger(params: {
    jobId: string;
    toStatus: JobStatus;
    cost?: number;
    rejectionReason?: string;
    errorMessage?: string;
  }): Promise<{
    job: StoredJobRecord;
    ledgerEntry: StoredCreditLedgerEntry | null;
    balanceAfter: number;
  }> {
    const currentJob = this.jobs.get(params.jobId);
    if (!currentJob) {
      throw new Error(`Job não encontrado: ${params.jobId}`);
    }

    const ownerEntries = this.entries.filter((entry) => entry.ownerId === currentJob.ownerId);
    const ledgerDraft = evaluateCreditActionForTransition({
      from: currentJob.status,
      to: params.toStatus,
      ownerId: currentJob.ownerId,
      eventId: currentJob.eventId,
      jobId: currentJob.id,
      existingEntries: ownerEntries,
      cost: params.cost,
    });

    const nextStatus = assertValidJobTransition(currentJob.status, params.toStatus);
    const updatedJob: StoredJobRecord = {
      ...currentJob,
      status: nextStatus,
      rejectionReason: params.rejectionReason ?? currentJob.rejectionReason ?? null,
      errorMessage: params.errorMessage ?? currentJob.errorMessage ?? null,
    };
    this.jobs.set(updatedJob.id, updatedJob);

    const ledgerEntry = ledgerDraft ? await this.appendEntry(ledgerDraft) : null;
    const balanceAfter = await this.getOwnerBalance(currentJob.ownerId);

    return {
      job: { ...updatedJob },
      ledgerEntry,
      balanceAfter,
    };
  }
}

/**
 * PostgreSQL-backed append-only credit ledger store using Prisma transactions.
 */
export class PrismaCreditLedgerStore implements CreditLedgerStore {
  constructor(private readonly prisma: PrismaClient) {}

  async getOwnerBalance(ownerId: string): Promise<number> {
    const aggregate = await this.prisma.creditLedger.aggregate({
      where: { ownerId },
      _sum: { amount: true },
    });
    return aggregate._sum.amount ?? 0;
  }

  async listOwnerEntries(ownerId: string): Promise<StoredCreditLedgerEntry[]> {
    return this.prisma.creditLedger.findMany({
      where: { ownerId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async appendEntry(entry: NewCreditLedgerEntry): Promise<StoredCreditLedgerEntry> {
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

  async transitionJobWithLedger(params: {
    jobId: string;
    toStatus: JobStatus;
    cost?: number;
    rejectionReason?: string;
    errorMessage?: string;
  }): Promise<{
    job: StoredJobRecord;
    ledgerEntry: StoredCreditLedgerEntry | null;
    balanceAfter: number;
  }> {
    return this.prisma.$transaction(async (tx) => {
      const currentJob = await tx.job.findUnique({
        where: { id: params.jobId },
      });
      if (!currentJob) {
        throw new Error(`Job não encontrado: ${params.jobId}`);
      }

      const ownerEntries = await tx.creditLedger.findMany({
        where: { ownerId: currentJob.ownerId },
        orderBy: { createdAt: 'asc' },
      });

      const ledgerDraft = evaluateCreditActionForTransition({
        from: currentJob.status,
        to: params.toStatus,
        ownerId: currentJob.ownerId,
        eventId: currentJob.eventId,
        jobId: currentJob.id,
        existingEntries: ownerEntries,
        cost: params.cost,
      });

      const nextStatus = assertValidJobTransition(currentJob.status, params.toStatus);

      const updatedJob = await tx.job.update({
        where: { id: currentJob.id },
        data: {
          status: nextStatus,
          ...(params.rejectionReason !== undefined
            ? { rejectionReason: params.rejectionReason }
            : {}),
          ...(params.errorMessage !== undefined ? { errorMessage: params.errorMessage } : {}),
        },
        select: {
          id: true,
          ownerId: true,
          eventId: true,
          status: true,
          rejectionReason: true,
          errorMessage: true,
        },
      });

      let ledgerEntry: StoredCreditLedgerEntry | null = null;
      if (ledgerDraft) {
        ledgerEntry = await tx.creditLedger.create({
          data: {
            ownerId: ledgerDraft.ownerId,
            eventId: ledgerDraft.eventId ?? null,
            jobId: ledgerDraft.jobId ?? null,
            entryType: ledgerDraft.entryType,
            amount: ledgerDraft.amount,
            reason: ledgerDraft.reason,
            idempotencyKey: ledgerDraft.idempotencyKey,
          },
        });
      }

      const balanceAggregate = await tx.creditLedger.aggregate({
        where: { ownerId: currentJob.ownerId },
        _sum: { amount: true },
      });

      return {
        job: updatedJob,
        ledgerEntry,
        balanceAfter: balanceAggregate._sum.amount ?? 0,
      };
    });
  }
}

export class CreditLedgerService {
  constructor(private readonly store: CreditLedgerStore) {}

  async getBalance(ownerId: string): Promise<number> {
    return this.store.getOwnerBalance(ownerId);
  }

  async getHistory(ownerId: string): Promise<StoredCreditLedgerEntry[]> {
    return this.store.listOwnerEntries(ownerId);
  }

  async grantCredits(params: {
    ownerId: string;
    amount: number;
    reason: string;
    idempotencyKey: string;
    eventId?: string;
    entryType?: Extract<CreditLedgerEntryType, 'grant' | 'adjustment'>;
  }): Promise<StoredCreditLedgerEntry> {
    if (!Number.isInteger(params.amount) || params.amount <= 0) {
      throw new Error('Quantidade de créditos concedidos deve ser um inteiro positivo');
    }

    return this.store.appendEntry({
      ownerId: params.ownerId,
      eventId: params.eventId ?? null,
      jobId: null,
      entryType: params.entryType ?? 'grant',
      amount: params.amount,
      reason: params.reason,
      idempotencyKey: params.idempotencyKey,
    });
  }

  async transitionJob(params: {
    jobId: string;
    toStatus: JobStatus;
    cost?: number;
    rejectionReason?: string;
    errorMessage?: string;
  }) {
    return this.store.transitionJobWithLedger(params);
  }
}
