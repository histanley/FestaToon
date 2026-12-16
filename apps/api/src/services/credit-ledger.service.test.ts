import { describe, expect, it } from 'vitest';
import { InsufficientCreditsError } from '@festatoon/shared';
import {
  CreditLedgerService,
  InMemoryCreditLedgerStore,
} from './credit-ledger.service.js';

function setupServiceWithBalance(initialCredits: number) {
  const store = new InMemoryCreditLedgerStore();
  const service = new CreditLedgerService(store);
  return { store, service, initialCredits };
}

describe('CreditLedgerService (append-only)', () => {
  it('consumes credits on queue and refunds on job failure preserving full ledger history', async () => {
    const { store, service } = setupServiceWithBalance(3);

    await service.grantCredits({
      ownerId: 'own_1',
      amount: 3,
      reason: 'Créditos iniciais',
      idempotencyKey: 'grant:own_1:1',
    });
    expect(await service.getBalance('own_1')).toBe(3);

    store.seedJob({
      id: 'job_1',
      ownerId: 'own_1',
      eventId: 'evt_1',
      status: 'uploaded',
    });

    await service.transitionJob({ jobId: 'job_1', toStatus: 'moderating' });
    expect(await service.getBalance('own_1')).toBe(3);

    const queued = await service.transitionJob({ jobId: 'job_1', toStatus: 'queued' });
    expect(queued.balanceAfter).toBe(2);
    expect(queued.ledgerEntry?.entryType).toBe('consume');
    expect(queued.ledgerEntry?.amount).toBe(-1);

    await service.transitionJob({ jobId: 'job_1', toStatus: 'generating' });

    const failed = await service.transitionJob({
      jobId: 'job_1',
      toStatus: 'failed',
      errorMessage: 'Timeout do provedor de IA',
    });
    expect(failed.balanceAfter).toBe(3);
    expect(failed.ledgerEntry?.entryType).toBe('refund');
    expect(failed.ledgerEntry?.amount).toBe(1);

    const history = await service.getHistory('own_1');
    expect(history.map((item) => item.entryType)).toEqual(['grant', 'consume', 'refund']);
  });

  it('consumes zero credits when a job is rejected during moderation', async () => {
    const { store, service } = setupServiceWithBalance(2);

    await service.grantCredits({
      ownerId: 'own_1',
      amount: 2,
      reason: 'Créditos iniciais',
      idempotencyKey: 'grant:own_1:2',
    });

    store.seedJob({
      id: 'job_rej',
      ownerId: 'own_1',
      eventId: 'evt_1',
      status: 'uploaded',
    });

    await service.transitionJob({ jobId: 'job_rej', toStatus: 'moderating' });
    const rejected = await service.transitionJob({
      jobId: 'job_rej',
      toStatus: 'rejected',
      rejectionReason: 'Imagem bloqueada',
    });

    expect(rejected.job.status).toBe('rejected');
    expect(rejected.ledgerEntry).toBeNull();
    expect(rejected.balanceAfter).toBe(2);
    expect(await service.getHistory('own_1')).toHaveLength(1);
  });

  it('blocks transition to queued when credits are insufficient and keeps status unchanged', async () => {
    const { store, service } = setupServiceWithBalance(0);

    store.seedJob({
      id: 'job_empty',
      ownerId: 'own_1',
      eventId: 'evt_1',
      status: 'moderating',
    });

    await expect(
      service.transitionJob({ jobId: 'job_empty', toStatus: 'queued' }),
    ).rejects.toThrowError(InsufficientCreditsError);

    expect(await service.getBalance('own_1')).toBe(0);
    expect(await service.getHistory('own_1')).toHaveLength(0);
  });

  it('rejects invalid job transitions without touching the ledger', async () => {
    const { store, service } = setupServiceWithBalance(5);

    await service.grantCredits({
      ownerId: 'own_1',
      amount: 5,
      reason: 'Créditos iniciais',
      idempotencyKey: 'grant:own_1:3',
    });

    store.seedJob({
      id: 'job_bad',
      ownerId: 'own_1',
      eventId: 'evt_1',
      status: 'uploaded',
    });

    await expect(
      service.transitionJob({ jobId: 'job_bad', toStatus: 'ready' }),
    ).rejects.toThrowError(/Invalid job status transition/);

    expect(await service.getBalance('own_1')).toBe(5);
    expect(await service.getHistory('own_1')).toHaveLength(1);
  });
});
