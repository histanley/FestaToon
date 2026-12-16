import { describe, expect, it } from 'vitest';
import {
  calculateCreditBalance,
  evaluateCreditActionForTransition,
  InsufficientCreditsError,
  type CreditLedgerRecord,
} from './credit-ledger.js';

function createInitialEntries(amount = 10): CreditLedgerRecord[] {
  return [
    {
      ownerId: 'own_1',
      eventId: null,
      jobId: null,
      entryType: 'grant',
      amount,
      reason: 'Pacote inicial',
      idempotencyKey: 'grant:initial',
    },
  ];
}

describe('Append-only CreditLedger rules', () => {
  it('computes balance from append-only ledger entries', () => {
    expect(calculateCreditBalance([])).toBe(0);
    expect(calculateCreditBalance([{ amount: 10 }, { amount: -1 }, { amount: 1 }])).toBe(10);
  });

  it('consumes 1 credit when job transitions from moderating to queued', () => {
    const entries = createInitialEntries(5);

    const modEntry = evaluateCreditActionForTransition({
      from: 'uploaded',
      to: 'moderating',
      ownerId: 'own_1',
      eventId: 'evt_1',
      jobId: 'job_1',
      existingEntries: entries,
    });
    expect(modEntry).toBeNull();

    const queueEntry = evaluateCreditActionForTransition({
      from: 'moderating',
      to: 'queued',
      ownerId: 'own_1',
      eventId: 'evt_1',
      jobId: 'job_1',
      existingEntries: entries,
    });

    expect(queueEntry).not.toBeNull();
    expect(queueEntry?.entryType).toBe('consume');
    expect(queueEntry?.amount).toBe(-1);

    const updated = [...entries, queueEntry!];
    expect(calculateCreditBalance(updated)).toBe(4);
  });

  it('refunds consumed credit when job transitions from generating to failed', () => {
    const entries = createInitialEntries(5);

    const consumeEntry = evaluateCreditActionForTransition({
      from: 'moderating',
      to: 'queued',
      ownerId: 'own_1',
      eventId: 'evt_1',
      jobId: 'job_1',
      existingEntries: entries,
    })!;
    entries.push(consumeEntry);
    expect(calculateCreditBalance(entries)).toBe(4);

    const genEntry = evaluateCreditActionForTransition({
      from: 'queued',
      to: 'generating',
      ownerId: 'own_1',
      eventId: 'evt_1',
      jobId: 'job_1',
      existingEntries: entries,
    });
    expect(genEntry).toBeNull();

    const refundEntry = evaluateCreditActionForTransition({
      from: 'generating',
      to: 'failed',
      ownerId: 'own_1',
      eventId: 'evt_1',
      jobId: 'job_1',
      existingEntries: entries,
    });

    expect(refundEntry).not.toBeNull();
    expect(refundEntry?.entryType).toBe('refund');
    expect(refundEntry?.amount).toBe(1);

    entries.push(refundEntry!);
    expect(calculateCreditBalance(entries)).toBe(5);
    expect(entries).toHaveLength(3);
  });

  it('does not consume any credit when job is rejected in moderation', () => {
    const entries = createInitialEntries(5);

    const modEntry = evaluateCreditActionForTransition({
      from: 'uploaded',
      to: 'moderating',
      ownerId: 'own_1',
      eventId: 'evt_1',
      jobId: 'job_rejected',
      existingEntries: entries,
    });
    const rejectEntry = evaluateCreditActionForTransition({
      from: 'moderating',
      to: 'rejected',
      ownerId: 'own_1',
      eventId: 'evt_1',
      jobId: 'job_rejected',
      existingEntries: entries,
    });

    expect(modEntry).toBeNull();
    expect(rejectEntry).toBeNull();
    expect(calculateCreditBalance(entries)).toBe(5);
    expect(entries).toHaveLength(1);
  });

  it('rejects queueing when balance is insufficient', () => {
    const entries = createInitialEntries(0);

    expect(() =>
      evaluateCreditActionForTransition({
        from: 'moderating',
        to: 'queued',
        ownerId: 'own_1',
        eventId: 'evt_1',
        jobId: 'job_no_balance',
        existingEntries: entries,
      }),
    ).toThrowError(InsufficientCreditsError);
  });

  it('is idempotent on repeated consume or refund evaluations for the same job', () => {
    const entries = createInitialEntries(3);

    const firstConsume = evaluateCreditActionForTransition({
      from: 'moderating',
      to: 'queued',
      ownerId: 'own_1',
      eventId: 'evt_1',
      jobId: 'job_dup',
      existingEntries: entries,
    })!;
    entries.push(firstConsume);

    const duplicateConsume = evaluateCreditActionForTransition({
      from: 'moderating',
      to: 'queued',
      ownerId: 'own_1',
      eventId: 'evt_1',
      jobId: 'job_dup',
      existingEntries: entries,
    });
    expect(duplicateConsume).toBeNull();

    const firstRefund = evaluateCreditActionForTransition({
      from: 'generating',
      to: 'failed',
      ownerId: 'own_1',
      eventId: 'evt_1',
      jobId: 'job_dup',
      existingEntries: entries,
    })!;
    entries.push(firstRefund);

    const duplicateRefund = evaluateCreditActionForTransition({
      from: 'generating',
      to: 'failed',
      ownerId: 'own_1',
      eventId: 'evt_1',
      jobId: 'job_dup',
      existingEntries: entries,
    });
    expect(duplicateRefund).toBeNull();
    expect(calculateCreditBalance(entries)).toBe(3);
  });
});
