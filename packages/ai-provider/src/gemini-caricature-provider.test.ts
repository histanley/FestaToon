import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { createCaricatureProviderFromEnv } from './caricature-provider.js';
import {
  DEFAULT_GEMINI_IMAGE_MODEL,
  estimateImageCostUsd,
  GeminiCaricatureProvider,
} from './gemini-caricature-provider.js';

describe('GeminiCaricatureProvider (Nano Banana)', () => {
  it('gera caricatura colorida em 1 chamada única com store=false e extrai line art alinhado', async () => {
    const generatedPng = await sharp({
      create: { width: 400, height: 500, channels: 3, background: { r: 255, g: 140, b: 80 } },
    })
      .png()
      .toBuffer();

    const interactionsCreateSpy = vi.fn().mockResolvedValue({
      output_image: {
        data: generatedPng.toString('base64'),
        mime_type: 'image/png',
      },
    });

    const provider = new GeminiCaricatureProvider({
      model: DEFAULT_GEMINI_IMAGE_MODEL,
      client: {
        interactions: {
          create: interactionsCreateSpy,
        },
      },
    });

    const selfieJpeg = await sharp({
      create: { width: 120, height: 120, channels: 3, background: { r: 200, g: 160, b: 130 } },
    })
      .jpeg()
      .toBuffer();

    const color = await provider.generateCaricature({
      jobId: 'job_gemini_1',
      selfieBuffer: selfieJpeg,
      stylePreset: 'neon-night',
      guestName: 'Mariana',
    });

    expect(interactionsCreateSpy).toHaveBeenCalledTimes(1);
    const firstCallArg = interactionsCreateSpy.mock.calls[0]?.[0] as {
      model: string;
      store?: boolean;
      response_modalities?: string[];
    };
    expect(firstCallArg.model).toBe('gemini-nano-banana-2.1');
    expect(firstCallArg.store).toBe(false);
    expect(firstCallArg.response_modalities).toEqual(['image']);

    const colorMeta = await sharp(color.buffer).metadata();
    expect(colorMeta.width).toBe(400);
    expect(colorMeta.height).toBe(500);
  });

  it('rejeita modelos legados e exige GEMINI_API_KEY quando AI_PROVIDER=gemini', () => {
    expect(
      () => new GeminiCaricatureProvider({ model: 'gemini-2.5-flash-image', apiKey: 'test-key' }),
    ).toThrowError(/legado/i);

    expect(() => createCaricatureProviderFromEnv({ AI_PROVIDER: 'gemini' })).toThrowError(
      /GEMINI_API_KEY/,
    );

    const instantiated = createCaricatureProviderFromEnv({
      AI_PROVIDER: 'gemini',
      GEMINI_API_KEY: 'chave-teste-valida',
      GEMINI_IMAGE_MODEL: 'gemini-nano-banana-3',
    });
    expect(instantiated).toBeInstanceOf(GeminiCaricatureProvider);
    expect(estimateImageCostUsd('gemini', 'gemini-nano-banana-2.1')).toBeGreaterThan(0);
    expect(estimateImageCostUsd('mock')).toBe(0);
  });
});
