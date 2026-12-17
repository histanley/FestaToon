import {
  DetectModerationLabelsCommand,
  RekognitionClient,
  type DetectModerationLabelsCommandOutput,
} from '@aws-sdk/client-rekognition';
import type { ModerationDecision, ModerationInput, ModerationProvider } from './moderation-provider.js';

export type RekognitionExecutor = (params: {
  imageBytes: Buffer;
  minConfidence: number;
  signal?: AbortSignal;
}) => Promise<DetectModerationLabelsCommandOutput>;

export interface RekognitionImageModerationOptions {
  region?: string;
  minConfidence?: number;
  executor?: RekognitionExecutor;
}

const DEFAULT_MIN_CONFIDENCE = 75;

/**
 * Moderação de imagem via AWS Amazon Rekognition (`DetectModerationLabels`).
 * Deve ser executada ANTES de qualquer envio de imagem ao provedor de IA generativa.
 */
export class RekognitionImageModerationProvider implements ModerationProvider {
  public readonly minConfidence: number;
  private readonly execute: RekognitionExecutor;

  constructor(options: RekognitionImageModerationOptions = {}) {
    const envConfidence = Number(process.env.REKOGNITION_MIN_CONFIDENCE);
    this.minConfidence =
      options.minConfidence ??
      (Number.isFinite(envConfidence) && envConfidence > 0 && envConfidence <= 100
        ? envConfidence
        : DEFAULT_MIN_CONFIDENCE);

    if (options.executor) {
      this.execute = options.executor;
      return;
    }

    const region = (options.region ?? process.env.AWS_REGION ?? 'us-east-1').trim();
    const client = new RekognitionClient({ region });

    this.execute = async ({ imageBytes, minConfidence, signal }) => {
      const command = new DetectModerationLabelsCommand({
        Image: { Bytes: imageBytes },
        MinConfidence: minConfidence,
      });
      return client.send(command, signal ? { abortSignal: signal } : undefined);
    };
  }

  async moderate(input: ModerationInput): Promise<ModerationDecision> {
    if (input.selfieBuffer.length === 0) {
      return {
        approved: false,
        reason: 'Imagem ausente ou corrompida',
        flaggedBy: 'image',
      };
    }

    const output = await this.execute({
      imageBytes: input.selfieBuffer,
      minConfidence: this.minConfidence,
      signal: input.signal,
    });

    const labels = output.ModerationLabels ?? [];
    if (labels.length > 0) {
      const topLabel = labels
        .slice()
        .sort((a, b) => (b.Confidence ?? 0) - (a.Confidence ?? 0))[0];
      const labelName = topLabel?.ParentName || topLabel?.Name || 'conteúdo inadequado';

      return {
        approved: false,
        reason: `A imagem enviada foi bloqueada pela moderação de segurança (${labelName})`,
        flaggedBy: 'image',
      };
    }

    return { approved: true };
  }
}
