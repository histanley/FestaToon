import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  CARICATURE_STYLE_PRESETS,
  createCaricatureProviderFromEnv,
  createModerationProviderFromEnv,
  MockCaricatureProvider,
  MockModerationProvider,
} from './index.js';

describe('@festatoon/ai-provider', () => {
  it('gera buffers PNG válidos de line art e versão colorida após atraso configurável', async () => {
    expect(CARICATURE_STYLE_PRESETS).toContain('classic-toon');

    const provider = new MockCaricatureProvider({ delayMs: 25 });
    const selfieBuffer = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 200, g: 150, b: 120 } },
    })
      .jpeg()
      .toBuffer();

    const start = Date.now();
    const lineArt = await provider.generateLineArt({
      jobId: 'job_42',
      selfieBuffer,
      stylePreset: 'classic-toon',
      guestName: 'Ana & Lucas',
    });
    const elapsedMs = Date.now() - start;

    expect(elapsedMs).toBeGreaterThanOrEqual(15);
    expect(lineArt.mimeType).toBe('image/png');
    const lineArtMeta = await sharp(lineArt.buffer).metadata();
    expect(lineArtMeta.format).toBe('png');
    expect(lineArtMeta.width).toBe(800);

    const color = await provider.generateColor({
      jobId: 'job_42',
      selfieBuffer,
      lineArtBuffer: lineArt.buffer,
      stylePreset: 'classic-toon',
      guestName: 'Ana & Lucas',
    });

    expect(color.mimeType).toBe('image/png');
    const colorMeta = await sharp(color.buffer).metadata();
    expect(colorMeta.format).toBe('png');
  });

  it('simula falha configurável e recuperação após retries', async () => {
    const provider = new MockCaricatureProvider({ delayMs: 0, failTimes: 1 });
    const input = {
      jobId: 'job_retry',
      selfieBuffer: Buffer.from([0xff, 0xd8, 0xff]),
      stylePreset: 'comic-bold',
      guestName: 'Rafael',
    };

    await expect(provider.generateLineArt(input)).rejects.toThrowError(/Falha simulada/);
    const recovered = await provider.generateLineArt(input);
    expect(recovered.mimeType).toBe('image/png');

    const alwaysFail = new MockCaricatureProvider({ delayMs: 0, failAlways: true });
    await expect(alwaysFail.generateLineArt(input)).rejects.toThrowError(/Falha simulada/);
  });

  it('modera imagem e texto com suporte a simulação de rejeição', async () => {
    const moderation = new MockModerationProvider({ delayMs: 0 });

    const approved = await moderation.moderate({
      guestName: 'Camila',
      guestMessage: 'Festa linda!',
      selfieBuffer: Buffer.from([1, 2, 3]),
    });
    expect(approved.approved).toBe(true);

    const rejectedText = await moderation.moderate({
      guestName: 'Convidado [SIMULATE_REJECT]',
      selfieBuffer: Buffer.from([1, 2, 3]),
    });
    expect(rejectedText.approved).toBe(false);
    expect(rejectedText.flaggedBy).toBe('text');

    const strictModeration = new MockModerationProvider({ delayMs: 0, rejectAlways: true });
    const rejectedImage = await strictModeration.moderate({
      guestName: 'Normal',
      selfieBuffer: Buffer.from([1, 2, 3]),
    });
    expect(rejectedImage.approved).toBe(false);
    expect(rejectedImage.flaggedBy).toBe('image');
  });

  it('seleciona providers pelas variáveis de ambiente AI_PROVIDER e MODERATION_PROVIDER', () => {
    expect(createCaricatureProviderFromEnv({ AI_PROVIDER: 'mock', MOCK_AI_DELAY_MS: '0' })).toBeInstanceOf(
      MockCaricatureProvider,
    );
    expect(
      createModerationProviderFromEnv({ MODERATION_PROVIDER: 'mock', MOCK_MODERATION_DELAY_MS: '0' }),
    ).toBeInstanceOf(MockModerationProvider);

    expect(() => createCaricatureProviderFromEnv({ AI_PROVIDER: 'desconhecido' })).toThrowError(
      /AI_PROVIDER=mock/,
    );
    expect(() =>
      createModerationProviderFromEnv({ MODERATION_PROVIDER: 'desconhecido' }),
    ).toThrowError(/MODERATION_PROVIDER=mock/);
  });
});
