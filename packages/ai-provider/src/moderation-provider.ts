import { sleepWithSignal } from './caricature-provider.js';
import { ChainedModerationProvider } from './chained-moderation-provider.js';
import { GeminiTextModerationProvider } from './gemini-text-moderation-provider.js';
import { RekognitionImageModerationProvider } from './rekognition-moderation-provider.js';

export interface ModerationInput {
  guestName: string;
  guestMessage?: string;
  selfieBuffer: Buffer;
  signal?: AbortSignal;
}

export interface ModerationDecision {
  approved: boolean;
  reason?: string;
  flaggedBy?: 'image' | 'text';
}

/**
 * Contrato para moderação obrigatória de imagem e texto antes da fila e do telão.
 */
export interface ModerationProvider {
  moderate(input: ModerationInput): Promise<ModerationDecision>;
}

export interface MockModerationProviderOptions {
  delayMs?: number;
  rejectAlways?: boolean;
  rejectReason?: string;
  blockedTerms?: string[];
}

const DEFAULT_BLOCKED_TERMS = ['[SIMULATE_REJECT]', 'proibido'];

/**
 * Provedor mock de moderação com atraso configurável e simulação de rejeição de imagem/texto.
 */
export class MockModerationProvider implements ModerationProvider {
  private readonly delayMs: number;
  private readonly rejectAlways: boolean;
  private readonly rejectReason: string;
  private readonly blockedTerms: string[];

  constructor(options?: MockModerationProviderOptions) {
    this.delayMs = options?.delayMs ?? 100;
    this.rejectAlways = options?.rejectAlways ?? false;
    this.rejectReason = options?.rejectReason ?? 'Conteúdo reprovado pela moderação automática';
    this.blockedTerms = (options?.blockedTerms ?? DEFAULT_BLOCKED_TERMS).map((term) =>
      term.toLowerCase(),
    );
  }

  async moderate(input: ModerationInput): Promise<ModerationDecision> {
    await sleepWithSignal(this.delayMs, input.signal);

    if (input.selfieBuffer.length === 0) {
      return {
        approved: false,
        reason: 'Imagem ausente ou corrompida',
        flaggedBy: 'image',
      };
    }

    if (this.rejectAlways) {
      return {
        approved: false,
        reason: this.rejectReason,
        flaggedBy: 'image',
      };
    }

    const combinedText = `${input.guestName} ${input.guestMessage ?? ''}`.toLowerCase();
    const matchedTerm = this.blockedTerms.find((term) => combinedText.includes(term));
    if (matchedTerm) {
      return {
        approved: false,
        reason: 'Texto ou envio bloqueado pelas regras de moderação do evento',
        flaggedBy: 'text',
      };
    }

    return { approved: true };
  }
}

/**
 * Instancia o provedor de moderação conforme a variável MODERATION_PROVIDER.
 */
export function createModerationProviderFromEnv(
  env: Record<string, string | undefined> = process.env,
): ModerationProvider {
  const providerName = (env.MODERATION_PROVIDER ?? 'mock').trim().toLowerCase();
  if (providerName === 'mock') {
    const parsedDelay = Number(env.MOCK_MODERATION_DELAY_MS);
    const delayMs = Number.isFinite(parsedDelay) && parsedDelay >= 0 ? parsedDelay : 100;
    return new MockModerationProvider({ delayMs });
  }

  if (providerName === 'rekognition-gemini' || providerName === 'aws-gemini') {
    const minConfidence = Number(env.REKOGNITION_MIN_CONFIDENCE);
    return new ChainedModerationProvider([
      new RekognitionImageModerationProvider({
        region: env.AWS_REGION,
        minConfidence:
          Number.isFinite(minConfidence) && minConfidence > 0 ? minConfidence : undefined,
      }),
      new GeminiTextModerationProvider({
        apiKey: env.GEMINI_API_KEY,
        model: env.GEMINI_MODERATION_MODEL,
      }),
    ]);
  }

  throw new Error(
    `Provedor de moderação "${providerName}" não reconhecido. Use MODERATION_PROVIDER=mock ou MODERATION_PROVIDER=rekognition-gemini`,
  );
}
