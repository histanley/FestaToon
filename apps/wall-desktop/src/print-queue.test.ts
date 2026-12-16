import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WallEvent } from '@festatoon/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PersistentPrintQueue, type PrintExecutorInput } from './print-queue.js';

describe('Fila local persistente de impressão (@festatoon/wall-desktop)', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  function createTempDir(): string {
    const dir = mkdtempSync(join(tmpdir(), 'festatoon-print-queue-'));
    tempDirs.push(dir);
    return dir;
  }

  function makeJobReadyEvent(overrides?: Partial<Extract<WallEvent, { type: 'job.ready' }>>) {
    return {
      type: 'job.ready' as const,
      eventId: 'evt_1',
      eventName: 'Festa Demo Impressão',
      jobId: 'job_print_1',
      guestName: 'Carlos Eduardo',
      guestMessage: 'Parabéns!',
      copies: 2,
      printEnabled: true,
      lineArtUrl: '/v1/guest/jobs/tok_1/assets/lineart',
      colorUrl: '/v1/guest/jobs/tok_1/assets/color',
      deliveryUrl: '/c/tok_1',
      timestamp: '2026-12-16T18:00:00.000Z',
      ...overrides,
    };
  }

  it('imprime cartão de teste e job do mock respeitando moldura e número de cópias', async () => {
    const storageDir = createTempDir();
    const printedPayloads: PrintExecutorInput[] = [];
    const notifyPrinted = vi.fn().mockResolvedValue(undefined);

    const queue = new PersistentPrintQueue({
      storageDir,
      downloadImage: async () => ({
        buffer: Buffer.from('fake-png-bytes'),
        mimeType: 'image/png',
      }),
      executePrint: async (input) => {
        printedPayloads.push(input);
      },
      notifyPrinted,
    });

    queue.enqueueTestPrint('Evento Teste');
    await queue.enqueueFromEvent(makeJobReadyEvent({ copies: 3 }), 'http://localhost:4000');

    const count = await queue.processDueItems();
    expect(count).toBe(2);
    expect(printedPayloads).toHaveLength(2);

    const testPrint = printedPayloads.find((p) => p.item.isTestCard);
    const guestPrint = printedPayloads.find((p) => !p.item.isTestCard);

    expect(testPrint?.copies).toBe(1);
    expect(testPrint?.html).toContain('IMPRESSÃO DE TESTE');
    expect(guestPrint?.copies).toBe(3);
    expect(guestPrint?.html).toContain('Festa Demo Impressão');
    expect(guestPrint?.html).toContain('Carlos Eduardo');
    expect(notifyPrinted).toHaveBeenCalledWith('job_print_1');
  });

  it('persiste em disco e continua imprimindo jobs já baixados mesmo sem internet', async () => {
    const storageDir = createTempDir();
    let clock = 10_000;
    const onlineQueue = new PersistentPrintQueue({
      storageDir,
      now: () => clock,
      downloadImage: async () => ({
        buffer: Buffer.from('cached-image-bytes'),
        mimeType: 'image/png',
      }),
      executePrint: async () => {
        throw new Error('Impressora desligada inicialmente');
      },
      baseBackoffMs: 1000,
    });

    await onlineQueue.enqueueFromEvent(makeJobReadyEvent(), 'http://localhost:4000');
    await onlineQueue.processDueItems(clock);

    // Simula reinício do app sem internet (download e notifyPrinted falham se chamados)
    clock = 15_000;
    const printedOffline: PrintExecutorInput[] = [];
    const offlineQueue = new PersistentPrintQueue({
      storageDir,
      now: () => clock,
      downloadImage: async () => {
        throw new Error('Sem conexão com a internet');
      },
      executePrint: async (input) => {
        printedOffline.push(input);
      },
      notifyPrinted: async () => {
        throw new Error('API inacessível offline');
      },
      baseBackoffMs: 1000,
    });

    const processed = await offlineQueue.processDueItems(clock);
    expect(processed).toBe(1);
    expect(printedOffline).toHaveLength(1);
    expect(offlineQueue.getSnapshot().counts.printed).toBe(1);
  });

  it('aplica retry com backoff exponencial e registra erros visíveis no log', async () => {
    const storageDir = createTempDir();
    let shouldFail = true;
    let clock = 1000;

    const queue = new PersistentPrintQueue({
      storageDir,
      now: () => clock,
      downloadImage: async () => ({
        buffer: Buffer.from('png-bytes'),
        mimeType: 'image/png',
      }),
      executePrint: async () => {
        if (shouldFail) {
          throw new Error('Sem papel na bandeja');
        }
      },
      maxAttempts: 3,
      baseBackoffMs: 1000,
    });

    await queue.enqueueFromEvent(makeJobReadyEvent(), 'http://localhost:4000');

    // Tentativa 1 falha em t=1000 -> próximo retry em t=2000
    await queue.processDueItems(1000);
    expect(queue.getSnapshot().errors).toHaveLength(1);
    expect(queue.getSnapshot().errors[0]?.message).toContain('Sem papel na bandeja');

    // Antes do backoff vencer (t=1500), não reprocessa
    clock = 1500;
    await queue.processDueItems(1500);
    expect(queue.getSnapshot().errors).toHaveLength(1);

    // Após vencer o backoff (t=2000), tenta novamente e imprime com sucesso
    clock = 2000;
    shouldFail = false;
    const processed = await queue.processDueItems(2000);
    expect(processed).toBe(1);
    expect(queue.getSnapshot().counts.printed).toBe(1);
  });
});
