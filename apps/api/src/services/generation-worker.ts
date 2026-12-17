import {
  SharpLineArtExtractor,
  type CaricatureProvider,
  type LineArtExtractor,
  type ModerationProvider,
} from '@festatoon/ai-provider';
import {
  assertValidJobTransition,
  evaluateCreditActionForTransition,
  hasPurchasedCredits,
  InsufficientCreditsError,
  type JobStatus,
} from '@festatoon/shared';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import type { StorageProvider } from '../adapters/storage.js';
import { applyDemoWatermark } from '../lib/watermark.js';
import type { EventRecord, JobRecord, OperatorRepository } from '../repositories/operator.repository.js';
import type { EventStreamBus } from './event-stream-bus.js';
import type { MetricsRegistry } from './metrics.service.js';

export const GENERATION_QUEUE_NAME = 'caricature-generation';

export interface GenerationQueuePayload {
  jobId: string;
}

export interface GenerationQueueAdapter {
  enqueue(jobId: string): Promise<void>;
  close(): Promise<void>;
  waitForIdle?(): Promise<void>;
}

export interface GenerationWorkerDependencies {
  repository: OperatorRepository;
  storage: StorageProvider;
  moderationProvider: ModerationProvider;
  caricatureProvider: CaricatureProvider;
  lineArtExtractor?: LineArtExtractor;
  eventBus: EventStreamBus;
  metrics?: MetricsRegistry;
  generationTimeoutMs?: number;
}

const DEFAULT_GENERATION_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_LINE_ART_EXTRACTOR = new SharpLineArtExtractor();

/**
 * Executa uma tentativa do pipeline de geração:
 * uploaded -> moderating -> (rejected | queued) -> generating -> (failed | ready)
 */
export async function processGenerationAttempt(
  jobId: string,
  attemptNumber: number,
  maxAttempts: number,
  deps: GenerationWorkerDependencies,
): Promise<JobRecord> {
  const initialJob = await deps.repository.findJobById(jobId);
  if (!initialJob) {
    throw new Error(`Job não encontrado na fila: ${jobId}`);
  }

  let currentJob = initialJob;
  if (
    currentJob.status === 'ready' ||
    currentJob.status === 'printed' ||
    currentJob.status === 'rejected' ||
    currentJob.status === 'failed'
  ) {
    return currentJob;
  }

  const event = await deps.repository.findEventById(currentJob.eventId);
  if (!event) {
    throw new Error(`Evento não encontrado para o job ${currentJob.id}`);
  }

  if (!currentJob.selfieKey) {
    throw new Error(`Selfie ausente para o job ${currentJob.id}`);
  }
  const selfieBuffer = await deps.storage.getObject(currentJob.selfieKey);
  if (!selfieBuffer) {
    throw new Error(`Arquivo da selfie não encontrado no storage: ${currentJob.selfieKey}`);
  }

  const timeoutMs = deps.generationTimeoutMs ?? DEFAULT_GENERATION_TIMEOUT_MS;

  // Etapa 1: Moderação (imagem e texto)
  if (currentJob.status === 'uploaded') {
    const next = assertValidJobTransition(currentJob.status, 'moderating');
    currentJob = await deps.repository.updateJobState(currentJob.id, { status: next });
  }

  if (currentJob.status === 'moderating') {
    try {
      const decision = await withTimeout(timeoutMs, (signal) =>
        deps.moderationProvider.moderate({
          guestName: currentJob.guestName,
          guestMessage: currentJob.guestMessage ?? undefined,
          selfieBuffer,
          signal,
        }),
      );

      if (!decision.approved) {
        const reason = decision.reason ?? 'Conteúdo reprovado na moderação automática';
        const next = assertValidJobTransition(currentJob.status, 'rejected');
        currentJob = await deps.repository.updateJobState(currentJob.id, {
          status: next,
          rejectionReason: reason,
        });
        deps.metrics?.recordJobRejected();
        await deps.eventBus.publish({
          type: 'job.rejected',
          eventId: currentJob.eventId,
          jobId: currentJob.id,
          reason,
          timestamp: new Date().toISOString(),
        });
        return currentJob;
      }

      // Consumo de crédito ocorre apenas na aprovação para `queued`
      const entries = await deps.repository.listOwnerCreditEntries(currentJob.ownerId);
      const consumeEntry = evaluateCreditActionForTransition({
        from: currentJob.status,
        to: 'queued',
        ownerId: currentJob.ownerId,
        eventId: currentJob.eventId,
        jobId: currentJob.id,
        existingEntries: entries,
      });

      if (consumeEntry) {
        await deps.repository.appendCreditEntry(consumeEntry);
      }

      const queuedStatus = assertValidJobTransition(currentJob.status, 'queued');
      currentJob = await deps.repository.updateJobState(currentJob.id, { status: queuedStatus });
    } catch (error) {
      if (error instanceof InsufficientCreditsError) {
        const reason = error.message;
        const rejectedStatus = assertValidJobTransition(currentJob.status, 'rejected');
        currentJob = await deps.repository.updateJobState(currentJob.id, {
          status: rejectedStatus,
          rejectionReason: reason,
        });
        deps.metrics?.recordJobRejected();
        await deps.eventBus.publish({
          type: 'job.rejected',
          eventId: currentJob.eventId,
          jobId: currentJob.id,
          reason,
          timestamp: new Date().toISOString(),
        });
        return currentJob;
      }

      if (attemptNumber < maxAttempts) {
        throw error;
      }

      const reason =
        error instanceof Error ? error.message : 'Falha temporária durante a moderação';
      const rejectedStatus = assertValidJobTransition(currentJob.status, 'rejected');
      currentJob = await deps.repository.updateJobState(currentJob.id, {
        status: rejectedStatus,
        rejectionReason: reason,
      });
      deps.metrics?.recordJobRejected();
      await deps.eventBus.publish({
        type: 'job.rejected',
        eventId: currentJob.eventId,
        jobId: currentJob.id,
        reason,
        timestamp: new Date().toISOString(),
      });
      return currentJob;
    }
  }

  // Etapa 2: Geração IA (queued -> generating -> ready | failed)
  if (currentJob.status === 'queued') {
    const generatingStatus = assertValidJobTransition(currentJob.status, 'generating');
    currentJob = await deps.repository.updateJobState(currentJob.id, { status: generatingStatus });
  }

  if (currentJob.status === 'generating') {
    const generationStartedAt = Date.now();
    try {
      const completed = await runGenerationStage(currentJob, event, selfieBuffer, timeoutMs, deps);
      deps.metrics?.recordJobReady(Date.now() - generationStartedAt);
      return completed;
    } catch (error) {
      if (attemptNumber < maxAttempts) {
        throw error;
      }

      const errorMessage =
        error instanceof Error ? error.message : 'Falha inesperada na geração da caricatura';

      const entries = await deps.repository.listOwnerCreditEntries(currentJob.ownerId);
      const refundEntry = evaluateCreditActionForTransition({
        from: currentJob.status,
        to: 'failed',
        ownerId: currentJob.ownerId,
        eventId: currentJob.eventId,
        jobId: currentJob.id,
        existingEntries: entries,
      });

      let creditRefunded = false;
      if (refundEntry) {
        await deps.repository.appendCreditEntry(refundEntry);
        creditRefunded = true;
      }

      const failedStatus = assertValidJobTransition(currentJob.status, 'failed');
      currentJob = await deps.repository.updateJobState(currentJob.id, {
        status: failedStatus,
        errorMessage,
      });
      deps.metrics?.recordJobFailed(Date.now() - generationStartedAt);

      await deps.eventBus.publish({
        type: 'job.failed',
        eventId: currentJob.eventId,
        jobId: currentJob.id,
        errorMessage,
        creditRefunded,
        timestamp: new Date().toISOString(),
      });

      return currentJob;
    }
  }

  return currentJob;
}

async function runGenerationStage(
  job: JobRecord,
  event: EventRecord,
  selfieBuffer: Buffer,
  timeoutMs: number,
  deps: GenerationWorkerDependencies,
): Promise<JobRecord> {
  return withTimeout(timeoutMs, async (signal) => {
    // Etapa 1 de IA (1 chamada): gera a caricatura colorida completa
    const generationInput = {
      jobId: job.id,
      selfieBuffer,
      stylePreset: event.theme,
      guestName: job.guestName,
      guestMessage: job.guestMessage ?? undefined,
      signal,
    };

    const colorOutput = deps.caricatureProvider.generateCaricature
      ? await deps.caricatureProvider.generateCaricature(generationInput)
      : await deps.caricatureProvider.generateColor({
          ...generationInput,
          lineArtBuffer: Buffer.alloc(0),
        });

    // Etapa 2 local e substituível: extrai line art pixel-a-pixel alinhado para reveal no telão
    const lineArtExtractor = deps.lineArtExtractor ?? DEFAULT_LINE_ART_EXTRACTOR;
    const lineArtOutput = await lineArtExtractor.extractLineArt(colorOutput.buffer);

    const lineArtKey = `generated/${job.ownerId}/${job.eventId}/${job.id}/lineart.png`;
    await deps.storage.putObject({
      key: lineArtKey,
      body: lineArtOutput.buffer,
      contentType: lineArtOutput.mimeType,
    });

    const lineArtReadyAt = new Date();
    let updatedJob = await deps.repository.updateJobState(job.id, {
      lineArtKey,
      lineArtReadyAt,
    });

    const lineArtUrl = `/v1/guest/jobs/${updatedJob.deliveryToken}/assets/lineart`;
    await deps.eventBus.publish({
      type: 'job.lineart_ready',
      eventId: updatedJob.eventId,
      jobId: updatedJob.id,
      guestName: updatedJob.guestName,
      ...(updatedJob.guestMessage ? { guestMessage: updatedJob.guestMessage } : {}),
      lineArtUrl,
      timestamp: lineArtReadyAt.toISOString(),
    });

    const entries = await deps.repository.listOwnerCreditEntries(updatedJob.ownerId);
    const isDemoMode = !hasPurchasedCredits(entries);
    const finalColorBuffer = isDemoMode
      ? await applyDemoWatermark(colorOutput.buffer)
      : colorOutput.buffer;

    const colorKey = `generated/${updatedJob.ownerId}/${updatedJob.eventId}/${updatedJob.id}/color.png`;
    await deps.storage.putObject({
      key: colorKey,
      body: finalColorBuffer,
      contentType: colorOutput.mimeType,
    });

    const readyStatus: JobStatus = assertValidJobTransition(updatedJob.status, 'ready');
    const readyAt = new Date();
    updatedJob = await deps.repository.updateJobState(updatedJob.id, {
      status: readyStatus,
      colorKey,
      colorReadyAt: readyAt,
      readyAt,
    });

    const colorUrl = `/v1/guest/jobs/${updatedJob.deliveryToken}/assets/color`;
    const deliveryUrl = `/c/${updatedJob.deliveryToken}`;
    await deps.eventBus.publish({
      type: 'job.ready',
      eventId: updatedJob.eventId,
      eventName: event.name,
      jobId: updatedJob.id,
      guestName: updatedJob.guestName,
      ...(updatedJob.guestMessage ? { guestMessage: updatedJob.guestMessage } : {}),
      copies: updatedJob.copies,
      printEnabled: event.printEnabled,
      lineArtUrl,
      colorUrl,
      deliveryUrl,
      timestamp: readyAt.toISOString(),
    });

    return updatedJob;
  });
}

async function withTimeout<T>(
  timeoutMs: number,
  fn: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`Tempo limite excedido (${timeoutMs}ms) durante o processamento do job`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([fn(controller.signal), timeoutPromise]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export interface InMemoryGenerationQueueOptions extends GenerationWorkerDependencies {
  maxRetries?: number;
  retryDelayMs?: number;
}

/**
 * Fila em memória com retries e timeout usando o mesmo processador do BullMQ para dev/testes offline.
 */
export class InMemoryGenerationQueue implements GenerationQueueAdapter {
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly activeTasks = new Set<Promise<void>>();
  private closed = false;

  constructor(private readonly options: InMemoryGenerationQueueOptions) {
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.retryDelayMs = options.retryDelayMs ?? 15;
  }

  async enqueue(jobId: string): Promise<void> {
    if (this.closed) {
      return;
    }

    const task = this.runWithRetries(jobId).finally(() => {
      this.activeTasks.delete(task);
    });
    this.activeTasks.add(task);
  }

  async waitForIdle(): Promise<void> {
    while (this.activeTasks.size > 0) {
      await Promise.allSettled(Array.from(this.activeTasks));
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    await this.waitForIdle();
  }

  private async runWithRetries(jobId: string): Promise<void> {
    const maxAttempts = this.maxRetries + 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (this.closed) {
        return;
      }
      try {
        await processGenerationAttempt(jobId, attempt, maxAttempts, this.options);
        return;
      } catch {
        if (attempt >= maxAttempts) {
          return;
        }
        if (this.retryDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs));
        }
      }
    }
  }
}

export interface BullMqGenerationQueueOptions extends GenerationWorkerDependencies {
  redisUrl: string;
  maxRetries?: number;
  concurrency?: number;
}

/**
 * Fila e Worker reais em BullMQ + Redis para execução distribuída em produção/Docker.
 */
export class BullMqGenerationQueue implements GenerationQueueAdapter {
  private readonly connection: Redis;
  private readonly queue: Queue<GenerationQueuePayload>;
  private readonly worker: Worker<GenerationQueuePayload>;
  private readonly maxAttempts: number;

  constructor(options: BullMqGenerationQueueOptions) {
    this.maxAttempts = (options.maxRetries ?? DEFAULT_MAX_RETRIES) + 1;
    this.connection = new Redis(options.redisUrl, {
      maxRetriesPerRequest: null,
    });

    this.queue = new Queue<GenerationQueuePayload>(GENERATION_QUEUE_NAME, {
      connection: this.connection,
      defaultJobOptions: {
        attempts: this.maxAttempts,
        backoff: {
          type: 'exponential',
          delay: 1000,
        },
        removeOnComplete: 500,
        removeOnFail: 500,
      },
    });

    this.worker = new Worker<GenerationQueuePayload>(
      GENERATION_QUEUE_NAME,
      async (bullJob) => {
        const attemptNumber = bullJob.attemptsMade + 1;
        await processGenerationAttempt(bullJob.data.jobId, attemptNumber, this.maxAttempts, options);
      },
      {
        connection: this.connection,
        concurrency: options.concurrency ?? 2,
      },
    );
  }

  async enqueue(jobId: string): Promise<void> {
    await this.queue.add(
      'generate',
      { jobId },
      {
        jobId: `caricature-${jobId}`,
      },
    );
  }

  async close(): Promise<void> {
    await this.worker.close();
    await this.queue.close();
    await this.connection.quit();
  }
}
