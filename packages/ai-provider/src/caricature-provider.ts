import sharp from 'sharp';
import { GeminiCaricatureProvider } from './gemini-caricature-provider.js';

export const CARICATURE_STYLE_PRESETS = [
  'classic-toon',
  'comic-bold',
  'watercolor-party',
  'neon-night',
] as const;

export type CaricatureStylePreset = (typeof CARICATURE_STYLE_PRESETS)[number];

export interface CaricatureGenerationInput {
  jobId: string;
  selfieBuffer: Buffer;
  stylePreset: string;
  guestName: string;
  guestMessage?: string;
  signal?: AbortSignal;
}

export interface CaricatureColorInput extends CaricatureGenerationInput {
  lineArtBuffer: Buffer;
}

export interface GeneratedImageOutput {
  buffer: Buffer;
  mimeType: 'image/png';
}

/**
 * Contrato para provedores de geração de caricatura.
 * No fluxo padrão (1 chamada IA + extração local), `generateCaricature` / `generateColor`
 * gera a arte colorida e o `LineArtExtractor` deriva o traço alinhado localmente.
 */
export interface CaricatureProvider {
  generateLineArt(input: CaricatureGenerationInput): Promise<GeneratedImageOutput>;
  generateColor(input: CaricatureColorInput): Promise<GeneratedImageOutput>;
  generateCaricature?(input: CaricatureGenerationInput): Promise<GeneratedImageOutput>;
}

export interface MockCaricatureProviderOptions {
  delayMs?: number;
  failAlways?: boolean;
  failTimes?: number;
  failureTriggerKeyword?: string;
}

/**
 * Provedor mock de caricatura que gera PNGs reais após atraso configurável e simula falhas.
 */
export class MockCaricatureProvider implements CaricatureProvider {
  private readonly delayMs: number;
  private readonly failAlways: boolean;
  private readonly failTimes: number;
  private readonly failureTriggerKeyword: string;
  private readonly lineArtAttempts = new Map<string, number>();
  private readonly colorAttempts = new Map<string, number>();

  constructor(options?: MockCaricatureProviderOptions) {
    this.delayMs = options?.delayMs ?? 300;
    this.failAlways = options?.failAlways ?? false;
    this.failTimes = options?.failTimes ?? 0;
    this.failureTriggerKeyword = options?.failureTriggerKeyword ?? '[SIMULATE_FAIL]';
  }

  async generateLineArt(input: CaricatureGenerationInput): Promise<GeneratedImageOutput> {
    await sleepWithSignal(this.delayMs, input.signal);

    const attemptCount = (this.lineArtAttempts.get(input.jobId) ?? 0) + 1;
    this.lineArtAttempts.set(input.jobId, attemptCount);

    if (this.shouldFail(input, attemptCount)) {
      throw new Error('Falha simulada na geração da caricatura (mock)');
    }

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000" viewBox="0 0 800 1000">
      <rect width="800" height="1000" fill="#ffffff"/>
      <rect x="32" y="32" width="736" height="936" rx="28" fill="none" stroke="#111827" stroke-width="8"/>
      <circle cx="400" cy="370" r="175" fill="none" stroke="#111827" stroke-width="10"/>
      <path d="M260 280 Q400 160 540 280" fill="none" stroke="#111827" stroke-width="10"/>
      <circle cx="340" cy="355" r="20" fill="#111827"/>
      <circle cx="460" cy="355" r="20" fill="#111827"/>
      <path d="M330 440 Q400 505 470 440" fill="none" stroke="#111827" stroke-width="10" stroke-linecap="round"/>
      <path d="M230 760 C250 580 550 580 570 760" fill="none" stroke="#111827" stroke-width="10"/>
      <rect x="220" y="830" width="360" height="24" rx="12" fill="#111827"/>
      <rect x="290" y="875" width="220" height="14" rx="7" fill="#6b7280"/>
    </svg>`;

    const buffer = await sharp(Buffer.from(svg, 'utf8')).png().toBuffer();
    return { buffer, mimeType: 'image/png' };
  }

  async generateColor(input: CaricatureColorInput): Promise<GeneratedImageOutput> {
    await sleepWithSignal(this.delayMs, input.signal);

    const attemptCount = (this.colorAttempts.get(input.jobId) ?? 0) + 1;
    this.colorAttempts.set(input.jobId, attemptCount);

    if (this.shouldFail(input, attemptCount)) {
      throw new Error('Falha simulada na colorização da caricatura (mock)');
    }

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000" viewBox="0 0 800 1000">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#1e1b4b"/>
          <stop offset="100%" stop-color="#ff6b35"/>
        </linearGradient>
      </defs>
      <rect width="800" height="1000" fill="url(#bg)"/>
      <rect x="32" y="32" width="736" height="936" rx="28" fill="#fff7ed" stroke="#111827" stroke-width="8"/>
      <circle cx="400" cy="370" r="175" fill="#fde68a" stroke="#111827" stroke-width="10"/>
      <path d="M250 285 Q400 140 550 285" fill="#9a3412" stroke="#111827" stroke-width="10"/>
      <circle cx="340" cy="355" r="22" fill="#111827"/>
      <circle cx="460" cy="355" r="22" fill="#111827"/>
      <path d="M330 440 Q400 510 470 440" fill="none" stroke="#be123c" stroke-width="12" stroke-linecap="round"/>
      <path d="M230 760 C250 580 550 580 570 760 Z" fill="#fb923c" stroke="#111827" stroke-width="10"/>
      <rect x="220" y="830" width="360" height="24" rx="12" fill="#111827"/>
      <rect x="290" y="875" width="220" height="14" rx="7" fill="#ea580c"/>
    </svg>`;

    const buffer = await sharp(Buffer.from(svg, 'utf8')).png().toBuffer();
    return { buffer, mimeType: 'image/png' };
  }

  async generateCaricature(input: CaricatureGenerationInput): Promise<GeneratedImageOutput> {
    return this.generateColor({
      ...input,
      lineArtBuffer: Buffer.alloc(0),
    });
  }

  private shouldFail(input: CaricatureGenerationInput, attemptCount: number): boolean {
    if (this.failAlways || this.containsFailureKeyword(input)) {
      return true;
    }
    return attemptCount <= this.failTimes;
  }

  private containsFailureKeyword(input: CaricatureGenerationInput): boolean {
    const keyword = this.failureTriggerKeyword;
    return (
      input.guestName.includes(keyword) || Boolean(input.guestMessage?.includes(keyword))
    );
  }
}

/**
 * Instancia o provedor de geração de caricatura conforme a variável AI_PROVIDER.
 */
export function createCaricatureProviderFromEnv(
  env: Record<string, string | undefined> = process.env,
): CaricatureProvider {
  const providerName = (env.AI_PROVIDER ?? 'mock').trim().toLowerCase();
  if (providerName === 'mock') {
    const parsedDelay = Number(env.MOCK_AI_DELAY_MS);
    const delayMs = Number.isFinite(parsedDelay) && parsedDelay >= 0 ? parsedDelay : 300;
    return new MockCaricatureProvider({ delayMs });
  }

  if (providerName === 'gemini' || providerName === 'nano-banana') {
    return new GeminiCaricatureProvider({
      apiKey: env.GEMINI_API_KEY,
      model: env.GEMINI_IMAGE_MODEL,
    });
  }

  throw new Error(
    `Provedor de IA "${providerName}" não reconhecido. Use AI_PROVIDER=mock ou AI_PROVIDER=gemini`,
  );
}

export async function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    throw new Error('Operação cancelada por timeout');
  }
  if (ms <= 0) {
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    function onAbort() {
      clearTimeout(timer);
      reject(new Error('Operação cancelada por timeout'));
    }

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
