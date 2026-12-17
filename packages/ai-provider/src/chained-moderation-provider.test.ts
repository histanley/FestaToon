import { describe, expect, it, vi } from 'vitest';
import { ChainedModerationProvider } from './chained-moderation-provider.js';
import { GeminiTextModerationProvider } from './gemini-text-moderation-provider.js';
import { createModerationProviderFromEnv } from './moderation-provider.js';
import { RekognitionImageModerationProvider } from './rekognition-moderation-provider.js';

describe('Moderação em cadeia: Amazon Rekognition (imagem) -> Gemini (texto)', () => {
  it('executa short-circuit quando Rekognition reprova a imagem e NÃO chama o Gemini', async () => {
    const rekognitionSpy = vi.fn().mockResolvedValue({
      ModerationLabels: [{ Name: 'Explicit Nudity', Confidence: 92.4 }],
    });
    const geminiDecisionsSpy = vi.fn().mockResolvedValue({
      answers: {
        is_unsafe_for_public_wall: { type: 'noul', noul: 0.01, confidence: 0.99 },
      },
    });

    const imageModeration = new RekognitionImageModerationProvider({
      minConfidence: 75,
      executor: rekognitionSpy,
    });
    const textModeration = new GeminiTextModerationProvider({
      client: { decisions: { create: geminiDecisionsSpy } },
    });

    const chained = new ChainedModerationProvider([imageModeration, textModeration]);
    const decision = await chained.moderate({
      guestName: 'Convidado',
      guestMessage: 'Oi festa!',
      selfieBuffer: Buffer.from([0xff, 0xd8, 0xff]),
    });

    expect(decision.approved).toBe(false);
    expect(decision.flaggedBy).toBe('image');
    expect(rekognitionSpy).toHaveBeenCalledTimes(1);
    expect(geminiDecisionsSpy).not.toHaveBeenCalled();
  });

  it('avalia o texto no Gemini quando a imagem é aprovada no Rekognition', async () => {
    const rekognitionSpy = vi.fn().mockResolvedValue({
      ModerationLabels: [],
    });
    const geminiDecisionsSpy = vi
      .fn()
      .mockResolvedValueOnce({
        answers: {
          is_unsafe_for_public_wall: { type: 'noul', noul: 0.89, confidence: 0.89 },
        },
      })
      .mockResolvedValueOnce({
        answers: {
          is_unsafe_for_public_wall: { type: 'noul', noul: 0.05, confidence: 0.95 },
        },
      });

    const chained = new ChainedModerationProvider([
      new RekognitionImageModerationProvider({ executor: rekognitionSpy }),
      new GeminiTextModerationProvider({
        client: { decisions: { create: geminiDecisionsSpy } },
      }),
    ]);

    const rejectedText = await chained.moderate({
      guestName: 'Convidado',
      guestMessage: 'Mensagem ofensiva simulada',
      selfieBuffer: Buffer.from([0xff, 0xd8, 0xff]),
    });
    expect(rejectedText.approved).toBe(false);
    expect(rejectedText.flaggedBy).toBe('text');
    expect(rekognitionSpy).toHaveBeenCalledTimes(1);
    expect(geminiDecisionsSpy).toHaveBeenCalledTimes(1);

    const approvedBoth = await chained.moderate({
      guestName: 'Ana Paula',
      guestMessage: 'Parabéns aos noivos!',
      selfieBuffer: Buffer.from([0xff, 0xd8, 0xff]),
    });
    expect(approvedBoth.approved).toBe(true);
    expect(rekognitionSpy).toHaveBeenCalledTimes(2);
    expect(geminiDecisionsSpy).toHaveBeenCalledTimes(2);
  });

  it('instancia ChainedModerationProvider com MODERATION_PROVIDER=rekognition-gemini', () => {
    const provider = createModerationProviderFromEnv({
      MODERATION_PROVIDER: 'rekognition-gemini',
      GEMINI_API_KEY: 'chave-teste-mock',
      AWS_REGION: 'us-east-1',
    });

    expect(provider).toBeInstanceOf(ChainedModerationProvider);
  });
});
