import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { WallEvent } from '@festatoon/shared';
import { createTestPrintImageDataUrl, renderPrintCardHtml } from './print-template.js';

export type PrintQueueStatus = 'pending_download' | 'ready_to_print' | 'printed' | 'failed';

export interface PrintQueueItem {
  id: string;
  jobId: string;
  eventId: string;
  eventName: string;
  guestName: string;
  guestMessage?: string | null;
  copies: number;
  imageUrl: string;
  localImagePath: string | null;
  isTestCard: boolean;
  status: PrintQueueStatus;
  attempts: number;
  nextAttemptAtMs: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
  printedAt: string | null;
}

export interface PrintErrorLogEntry {
  id: string;
  timestamp: string;
  jobId: string;
  guestName: string;
  attempt: number;
  message: string;
}

export interface PrintExecutorInput {
  item: PrintQueueItem;
  html: string;
  copies: number;
}

export interface PrintQueueDependencies {
  storageDir: string;
  downloadImage: (url: string) => Promise<{ buffer: Buffer; mimeType: string }>;
  executePrint: (input: PrintExecutorInput) => Promise<void>;
  notifyPrinted?: (jobId: string) => Promise<void>;
  maxAttempts?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  now?: () => number;
  onChanged?: () => void;
}

export interface PrintQueueSnapshot {
  items: PrintQueueItem[];
  errors: PrintErrorLogEntry[];
  counts: {
    pending: number;
    printed: number;
    failed: number;
  };
}

type JobReadyEvent = Extract<WallEvent, { type: 'job.ready' }>;

const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_BASE_BACKOFF_MS = 2_000;
const DEFAULT_MAX_BACKOFF_MS = 60_000;
const MAX_ERROR_LOG_ENTRIES = 100;

/**
 * Fila persistente de impressão em disco com cache local de imagens (funciona offline)
 * e política de retry com backoff exponencial.
 */
export class PersistentPrintQueue {
  private readonly queueFilePath: string;
  private readonly errorLogFilePath: string;
  private readonly cacheDirPath: string;
  private readonly maxAttempts: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly now: () => number;

  private items: PrintQueueItem[] = [];
  private errors: PrintErrorLogEntry[] = [];
  private processing = false;

  constructor(private readonly deps: PrintQueueDependencies) {
    this.queueFilePath = join(deps.storageDir, 'print-queue.json');
    this.errorLogFilePath = join(deps.storageDir, 'error-log.json');
    this.cacheDirPath = join(deps.storageDir, 'print-cache');
    this.maxAttempts = deps.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    this.baseBackoffMs = deps.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;
    this.maxBackoffMs = deps.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS;
    this.now = deps.now ?? (() => Date.now());

    mkdirSync(this.cacheDirPath, { recursive: true });
    this.loadFromDisk();
  }

  getSnapshot(): PrintQueueSnapshot {
    const items = this.items.map((item) => ({ ...item }));
    const errors = this.errors.map((entry) => ({ ...entry }));
    return {
      items,
      errors,
      counts: {
        pending: items.filter(
          (item) => item.status === 'pending_download' || item.status === 'ready_to_print',
        ).length,
        printed: items.filter((item) => item.status === 'printed').length,
        failed: items.filter((item) => item.status === 'failed').length,
      },
    };
  }

  /**
   * Enfileira uma caricatura pronta vinda do SSE e inicia imediatamente o download local.
   */
  async enqueueFromEvent(event: JobReadyEvent, apiBaseUrl: string): Promise<PrintQueueItem | null> {
    if (!event.printEnabled) {
      return null;
    }

    const existing = this.items.find((item) => item.jobId === event.jobId);
    if (existing) {
      return { ...existing };
    }

    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();
    const resolvedUrl = event.colorUrl.startsWith('http')
      ? event.colorUrl
      : `${apiBaseUrl.replace(/\/+$/, '')}${event.colorUrl}`;

    const item: PrintQueueItem = {
      id: `pq_${event.jobId}`,
      jobId: event.jobId,
      eventId: event.eventId,
      eventName: event.eventName,
      guestName: event.guestName,
      guestMessage: event.guestMessage ?? null,
      copies: Math.max(1, Math.min(4, event.copies)),
      imageUrl: resolvedUrl,
      localImagePath: null,
      isTestCard: false,
      status: 'pending_download',
      attempts: 0,
      nextAttemptAtMs: nowMs,
      lastError: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      printedAt: null,
    };

    this.items.unshift(item);
    await this.tryDownloadToCache(item, nowMs);
    this.persist();
    return { ...item };
  }

  /**
   * Enfileira um cartão offline de teste de impressão.
   */
  enqueueTestPrint(eventName = 'Evento FestaToon (Teste)'): PrintQueueItem {
    const now = this.now();
    const nowIso = new Date(now).toISOString();
    const jobId = `test-${now}`;
    const cacheFile = join(this.cacheDirPath, `${jobId}.svg`);
    const dataUrl = createTestPrintImageDataUrl();
    const base64 = dataUrl.split(',')[1] ?? '';
    writeFileSync(cacheFile, Buffer.from(base64, 'base64'));

    const item: PrintQueueItem = {
      id: `pq_${jobId}`,
      jobId,
      eventId: 'test',
      eventName,
      guestName: 'Impressão de Teste',
      guestMessage: 'Layout, moldura e impressora configurados com sucesso!',
      copies: 1,
      imageUrl: 'local://test-card',
      localImagePath: cacheFile,
      isTestCard: true,
      status: 'ready_to_print',
      attempts: 0,
      nextAttemptAtMs: now,
      lastError: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      printedAt: null,
    };

    this.items.unshift(item);
    this.persist();
    return { ...item };
  }

  /**
   * Reabilita jobs marcados como falha definitiva para nova tentativa manual.
   */
  retryFailedItems(): number {
    let retried = 0;
    const now = this.now();
    for (const item of this.items) {
      if (item.status === 'failed') {
        item.status =
          item.localImagePath && existsSync(item.localImagePath)
            ? 'ready_to_print'
            : 'pending_download';
        item.attempts = 0;
        item.nextAttemptAtMs = now;
        item.lastError = null;
        item.updatedAt = new Date(now).toISOString();
        retried += 1;
      }
    }
    if (retried > 0) {
      this.persist();
    }
    return retried;
  }

  clearErrorLog(): void {
    this.errors = [];
    this.persist();
  }

  /**
   * Processa todos os itens cujo tempo de retry já venceu, inclusive itens cacheados sem internet.
   */
  async processDueItems(nowMs = this.now()): Promise<number> {
    if (this.processing) {
      return 0;
    }

    this.processing = true;
    let printedCount = 0;

    try {
      // Processa do mais antigo para o mais novo (FIFO)
      const candidates = [...this.items].reverse();
      for (const item of candidates) {
        if (item.status === 'printed' || item.status === 'failed') {
          continue;
        }
        if (item.nextAttemptAtMs > nowMs) {
          continue;
        }

        if (item.status === 'pending_download' || !item.localImagePath || !existsSync(item.localImagePath)) {
          const downloaded = await this.tryDownloadToCache(item, nowMs);
          if (!downloaded) {
            this.persist();
            continue;
          }
        }

        try {
          const imageDataUrl = this.readCachedImageAsDataUrl(item.localImagePath!);
          const html = renderPrintCardHtml({
            eventName: item.eventName,
            guestName: item.guestName,
            guestMessage: item.guestMessage,
            imageDataUrl,
            printedAt: new Date(nowMs),
            isTestCard: item.isTestCard,
          });

          await this.deps.executePrint({
            item: { ...item },
            html,
            copies: item.copies,
          });

          item.status = 'printed';
          item.printedAt = new Date(nowMs).toISOString();
          item.updatedAt = item.printedAt;
          item.lastError = null;
          printedCount += 1;
          this.persist();

          if (!item.isTestCard && this.deps.notifyPrinted) {
            await this.deps.notifyPrinted(item.jobId).catch(() => undefined);
          }
        } catch (error) {
          this.recordAttemptFailure(
            item,
            error instanceof Error ? error.message : 'Erro desconhecido ao imprimir',
            nowMs,
          );
          this.persist();
        }
      }
    } finally {
      this.processing = false;
    }

    return printedCount;
  }

  private async tryDownloadToCache(item: PrintQueueItem, nowMs = Date.now()): Promise<boolean> {
    if (item.localImagePath && existsSync(item.localImagePath)) {
      item.status = 'ready_to_print';
      return true;
    }

    try {
      const { buffer, mimeType } = await this.deps.downloadImage(item.imageUrl);
      const ext = mimeType.includes('svg')
        ? 'svg'
        : mimeType.includes('jpeg') || mimeType.includes('jpg')
          ? 'jpg'
          : 'png';
      const filePath = join(this.cacheDirPath, `${item.jobId}.${ext}`);
      const tempPath = `${filePath}.tmp`;
      writeFileSync(tempPath, buffer);
      renameSync(tempPath, filePath);

      item.localImagePath = filePath;
      item.status = 'ready_to_print';
      item.lastError = null;
      item.updatedAt = new Date(nowMs).toISOString();
      return true;
    } catch (error) {
      this.recordAttemptFailure(
        item,
        error instanceof Error ? error.message : 'Falha ao baixar imagem para impressão',
        nowMs,
      );
      return false;
    }
  }

  private recordAttemptFailure(item: PrintQueueItem, message: string, nowMs: number): void {
    item.attempts += 1;
    item.lastError = message;
    item.updatedAt = new Date(nowMs).toISOString();

    this.errors.unshift({
      id: `err_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: item.updatedAt,
      jobId: item.jobId,
      guestName: item.guestName,
      attempt: item.attempts,
      message,
    });
    if (this.errors.length > MAX_ERROR_LOG_ENTRIES) {
      this.errors.length = MAX_ERROR_LOG_ENTRIES;
    }

    if (item.attempts >= this.maxAttempts) {
      item.status = 'failed';
      return;
    }

    const backoffMs = Math.min(
      this.maxBackoffMs,
      this.baseBackoffMs * Math.pow(2, item.attempts - 1),
    );
    item.nextAttemptAtMs = nowMs + backoffMs;
  }

  private readCachedImageAsDataUrl(filePath: string): string {
    const buffer = readFileSync(filePath);
    const mime = filePath.endsWith('.svg')
      ? 'image/svg+xml'
      : filePath.endsWith('.jpg')
        ? 'image/jpeg'
        : 'image/png';
    return `data:${mime};base64,${buffer.toString('base64')}`;
  }

  private loadFromDisk(): void {
    if (existsSync(this.queueFilePath)) {
      try {
        this.items = JSON.parse(readFileSync(this.queueFilePath, 'utf8')) as PrintQueueItem[];
      } catch {
        this.items = [];
      }
    }

    if (existsSync(this.errorLogFilePath)) {
      try {
        this.errors = JSON.parse(
          readFileSync(this.errorLogFilePath, 'utf8'),
        ) as PrintErrorLogEntry[];
      } catch {
        this.errors = [];
      }
    }
  }

  private persist(): void {
    mkdirSync(this.deps.storageDir, { recursive: true });
    writeAtomicJson(this.queueFilePath, this.items);
    writeAtomicJson(this.errorLogFilePath, this.errors);
    this.deps.onChanged?.();
  }
}

function writeAtomicJson(filePath: string, data: unknown): void {
  const tempPath = `${filePath}.tmp`;
  writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf8');
  renameSync(tempPath, filePath);
}
