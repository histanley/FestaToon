import type { CreditLedgerEntryType } from './entities.js';
import { assertValidJobTransition, type JobStatus } from './job-state-machine.js';

export const DEFAULT_JOB_CREDIT_COST = 1;

export class InsufficientCreditsError extends Error {
  constructor(message = 'Saldo de créditos insuficiente para enfileirar a caricatura') {
    super(message);
    this.name = 'InsufficientCreditsError';
  }
}

export interface CreditBalanceItem {
  amount: number;
}

export interface CreditLedgerRecord extends CreditBalanceItem {
  ownerId: string;
  eventId?: string | null;
  jobId?: string | null;
  entryType: CreditLedgerEntryType;
  reason: string;
  idempotencyKey: string;
}

export type NewCreditLedgerEntry = CreditLedgerRecord;

/**
 * Computes the current credit balance from an append-only list of ledger entries.
 */
export function calculateCreditBalance(entries: readonly CreditBalanceItem[]): number {
  return entries.reduce((total, entry) => total + entry.amount, 0);
}

/**
 * Indica se o operador já possui ao menos uma compra de pacote confirmada no ledger.
 * Contas sem compra permanecem em modo DEMO (com marca d'água nas artes geradas).
 */
export function hasPurchasedCredits(entries: readonly CreditLedgerRecord[]): boolean {
  return entries.some(
    (entry) =>
      entry.entryType === 'grant' &&
      entry.amount > 0 &&
      entry.idempotencyKey.startsWith('purchase:'),
  );
}

/**
 * Builds the append-only consume entry when a job enters `queued`, enforcing balance and idempotency.
 */
export function buildQueueConsumeEntry(params: {
  ownerId: string;
  eventId: string;
  jobId: string;
  existingEntries: readonly CreditLedgerRecord[];
  cost?: number;
}): NewCreditLedgerEntry | null {
  const cost = params.cost ?? DEFAULT_JOB_CREDIT_COST;
  if (!Number.isInteger(cost) || cost <= 0) {
    throw new Error('Custo de crédito deve ser um inteiro positivo');
  }

  const idempotencyKey = `job:${params.jobId}:consume`;
  const alreadyConsumed = params.existingEntries.some(
    (entry) => entry.idempotencyKey === idempotencyKey,
  );
  if (alreadyConsumed) {
    return null;
  }

  const balance = calculateCreditBalance(params.existingEntries);
  if (balance < cost) {
    throw new InsufficientCreditsError();
  }

  return {
    ownerId: params.ownerId,
    eventId: params.eventId,
    jobId: params.jobId,
    entryType: 'consume',
    amount: -cost,
    reason: 'Consumo ao enfileirar job de caricatura',
    idempotencyKey,
  };
}

/**
 * Builds the append-only refund entry when a job transitions to `failed` after being consumed.
 */
export function buildFailureRefundEntry(params: {
  ownerId: string;
  eventId: string;
  jobId: string;
  existingEntries: readonly CreditLedgerRecord[];
}): NewCreditLedgerEntry | null {
  const refundKey = `job:${params.jobId}:refund`;
  const alreadyRefunded = params.existingEntries.some(
    (entry) => entry.idempotencyKey === refundKey,
  );
  if (alreadyRefunded) {
    return null;
  }

  const consumeEntry = params.existingEntries.find(
    (entry) => entry.jobId === params.jobId && entry.entryType === 'consume' && entry.amount < 0,
  );
  if (!consumeEntry) {
    return null;
  }

  return {
    ownerId: params.ownerId,
    eventId: params.eventId,
    jobId: params.jobId,
    entryType: 'refund',
    amount: Math.abs(consumeEntry.amount),
    reason: 'Devolução automática por falha na geração da caricatura',
    idempotencyKey: refundKey,
  };
}

/**
 * Validates the job transition and returns any append-only credit ledger entry required by it.
 */
export function evaluateCreditActionForTransition(params: {
  from: JobStatus;
  to: JobStatus;
  ownerId: string;
  eventId: string;
  jobId: string;
  existingEntries: readonly CreditLedgerRecord[];
  cost?: number;
}): NewCreditLedgerEntry | null {
  assertValidJobTransition(params.from, params.to);

  if (params.to === 'queued') {
    return buildQueueConsumeEntry({
      ownerId: params.ownerId,
      eventId: params.eventId,
      jobId: params.jobId,
      existingEntries: params.existingEntries,
      cost: params.cost,
    });
  }

  if (params.to === 'failed') {
    return buildFailureRefundEntry({
      ownerId: params.ownerId,
      eventId: params.eventId,
      jobId: params.jobId,
      existingEntries: params.existingEntries,
    });
  }

  return null;
}
