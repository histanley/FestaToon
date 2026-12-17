import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { SharpLineArtExtractor } from './line-art-extractor.js';

describe('SharpLineArtExtractor', () => {
  it('extrai line art PNG válido preservando exatamente as dimensões da arte colorida', async () => {
    const colorBuffer = await sharp({
      create: {
        width: 320,
        height: 400,
        channels: 3,
        background: { r: 240, g: 180, b: 90 },
      },
    })
      .composite([
        {
          input: await sharp({
            create: { width: 120, height: 120, channels: 3, background: { r: 20, g: 20, b: 30 } },
          })
            .png()
            .toBuffer(),
          top: 100,
          left: 100,
        },
      ])
      .png()
      .toBuffer();

    const extractor = new SharpLineArtExtractor();
    const result = await extractor.extractLineArt(colorBuffer);

    expect(result.mimeType).toBe('image/png');
    const meta = await sharp(result.buffer).metadata();
    expect(meta.format).toBe('png');
    expect(meta.width).toBe(320);
    expect(meta.height).toBe(400);
  });

  it('rejeita buffer vazio com erro descritivo', async () => {
    const extractor = new SharpLineArtExtractor();
    await expect(extractor.extractLineArt(Buffer.alloc(0))).rejects.toThrowError(/vazio/i);
  });
});
