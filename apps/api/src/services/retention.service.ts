import type { EventPurgeResult, RetentionRunResult } from '@festatoon/shared';
import type { StorageProvider } from '../adapters/storage.js';
import type { JobRecord, OperatorRepository } from '../repositories/operator.repository.js';

export interface RetentionServiceOptions {
  repository: OperatorRepository;
  storage: StorageProvider;
}

function collectJobStorageKeys(job: JobRecord): string[] {
  const keys = [job.selfieKey, job.lineArtKey, job.colorKey, job.printAssetKey];
  return keys.filter((key): key is string => typeof key === 'string' && key.length > 0);
}

/**
 * Serviço responsável pelo expurgo programado por retenção (LGPD) e pela limpeza integral de eventos.
 */
export class RetentionService {
  private readonly repository: OperatorRepository;
  private readonly storage: StorageProvider;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(options: RetentionServiceOptions) {
    this.repository = options.repository;
    this.storage = options.storage;
  }

  /**
   * Apaga do storage selfies e resultados após `retentionDays` e anonimiza dados pessoais no banco.
   */
  async purgeExpiredJobs(now: Date = new Date()): Promise<RetentionRunResult> {
    const expiredJobs = await this.repository.listExpiredJobs(now);
    let deletedStorageKeys = 0;

    for (const job of expiredJobs) {
      const keys = collectJobStorageKeys(job);
      for (const key of keys) {
        await this.storage.deleteObject(key);
        deletedStorageKeys += 1;
      }
      await this.repository.anonymizeAndMarkJobPurged(job.id, now);
    }

    return {
      checkedAt: now,
      purgedJobs: expiredJobs.length,
      deletedStorageKeys,
    };
  }

  /**
   * Ação manual "apagar tudo do evento": remove arquivos no storage e dados pessoais do banco.
   */
  async purgeEventData(
    eventId: string,
    options?: { archiveEvent?: boolean },
  ): Promise<EventPurgeResult> {
    const jobs = await this.repository.listJobsByEvent(eventId);
    let deletedStorageKeys = 0;

    for (const job of jobs) {
      const keys = collectJobStorageKeys(job);
      for (const key of keys) {
        await this.storage.deleteObject(key);
        deletedStorageKeys += 1;
      }
    }

    const removed = await this.repository.purgeEventPersonalRecords(eventId);
    const archiveEvent = options?.archiveEvent ?? true;
    if (archiveEvent) {
      await this.repository.updateEvent(eventId, { status: 'archived' });
    }

    return {
      eventId,
      deletedStorageKeys,
      removedJobs: removed.removedJobs,
      removedConsents: removed.removedConsents,
      archived: archiveEvent,
      purgedAt: new Date(),
    };
  }

  /**
   * Remove arquivos no storage, dados pessoais/consentimentos e o próprio registro do evento.
   */
  async deleteEventWithAssets(eventId: string): Promise<EventPurgeResult> {
    const result = await this.purgeEventData(eventId, { archiveEvent: false });
    await this.repository.deleteEvent(eventId);
    return result;
  }

  startScheduler(intervalMs: number): void {
    if (this.timer || intervalMs <= 0) {
      return;
    }

    this.timer = setInterval(() => {
      void this.purgeExpiredJobs().catch(() => undefined);
    }, intervalMs);

    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  stopScheduler(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
