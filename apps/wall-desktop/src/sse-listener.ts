import { WallEventSchema, type WallEvent } from '@festatoon/shared';

export interface SseListenerOptions {
  apiBaseUrl: string;
  pairingCode: string;
  onJobReady: (event: Extract<WallEvent, { type: 'job.ready' }>) => void | Promise<void>;
  onStatusChange?: (status: 'connecting' | 'live' | 'reconnecting') => void;
  onError?: (message: string) => void;
}

/**
 * Cliente SSE para o processo principal do Electron com reconexão automática exponencial.
 */
export class DesktopSseListener {
  private abortController: AbortController | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;
  private retryAttempt = 0;

  constructor(private readonly options: SseListenerOptions) {}

  start(): void {
    this.stopped = false;
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = undefined;
    }
    this.abortController?.abort();
    this.abortController = null;
  }

  private async connect(): Promise<void> {
    if (this.stopped || !this.options.pairingCode.trim()) {
      return;
    }

    this.options.onStatusChange?.(this.retryAttempt === 0 ? 'connecting' : 'reconnecting');
    const controller = new AbortController();
    this.abortController = controller;

    const base = this.options.apiBaseUrl.replace(/\/+$/, '');
    const code = encodeURIComponent(this.options.pairingCode.trim().toUpperCase());
    const url = `${base}/v1/events/${code}/stream`;

    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok || !response.body) {
        throw new Error(`Falha ao conectar no SSE (${response.status})`);
      }

      this.retryAttempt = 0;
      this.options.onStatusChange?.('live');

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!this.stopped) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const dataLine = frame.split('\n').find((line) => line.startsWith('data: '));
          if (!dataLine) {
            continue;
          }
          try {
            const parsed = WallEventSchema.parse(JSON.parse(dataLine.slice('data: '.length)));
            if (parsed.type === 'job.ready') {
              await this.options.onJobReady(parsed);
            }
          } catch {
            // Ignora quadros SSE desconhecidos ou incompletos
          }
        }
      }
    } catch (error) {
      if (this.stopped) {
        return;
      }
      const message = error instanceof Error ? error.message : 'Conexão SSE interrompida';
      this.options.onError?.(message);
    }

    if (!this.stopped) {
      this.options.onStatusChange?.('reconnecting');
      const delayMs = Math.min(15_000, 1_000 * Math.pow(2, this.retryAttempt));
      this.retryAttempt += 1;
      this.retryTimer = setTimeout(() => {
        void this.connect();
      }, delayMs);
    }
  }
}
