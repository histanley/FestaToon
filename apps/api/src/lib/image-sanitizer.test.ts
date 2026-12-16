import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  detectImageMimeByMagicBytes,
  ImageValidationError,
  sanitizeSelfieImage,
} from './image-sanitizer.js';

describe('Higienização de selfie (magic bytes, limite, remoção EXIF e redimensionamento)', () => {
  it('remove metadados EXIF/GPS e redimensiona mantendo JPEG válido', async () => {
    const rawWithExif = await sharp({
      create: {
        width: 2400,
        height: 1800,
        channels: 3,
        background: { r: 220, g: 140, b: 90 },
      },
    })
      .jpeg({ quality: 92 })
      .withExif({
        IFD0: {
          Make: 'FestaToonPhone',
          Model: 'CameraTest',
        },
        IFD3: {
          GPSLatitudeRef: 'S',
          GPSLongitudeRef: 'W',
        },
      })
      .toBuffer();

    const originalMeta = await sharp(rawWithExif).metadata();
    expect(originalMeta.exif).toBeDefined();
    expect(detectImageMimeByMagicBytes(rawWithExif)).toBe('image/jpeg');

    const sanitized = await sanitizeSelfieImage(rawWithExif, {
      maxBytes: 10 * 1024 * 1024,
      maxDimension: 1200,
    });

    expect(sanitized.mimeType).toBe('image/jpeg');
    expect(sanitized.width).toBe(1200);
    expect(sanitized.height).toBe(900);
    expect(detectImageMimeByMagicBytes(sanitized.buffer)).toBe('image/jpeg');

    const sanitizedMeta = await sharp(sanitized.buffer).metadata();
    expect(sanitizedMeta.exif).toBeUndefined();
  });

  it('rejeita arquivo com assinatura falsa (magic bytes inválidos)', async () => {
    const fakeBuffer = Buffer.from('isto nao eh uma imagem png ou jpeg', 'utf8');

    expect(detectImageMimeByMagicBytes(fakeBuffer)).toBeNull();
    await expect(sanitizeSelfieImage(fakeBuffer)).rejects.toThrowError(ImageValidationError);
  });

  it('rejeita arquivo acima do limite máximo de bytes', async () => {
    const validPng = await sharp({
      create: {
        width: 200,
        height: 200,
        channels: 3,
        background: { r: 10, g: 20, b: 30 },
      },
    })
      .png()
      .toBuffer();

    await expect(sanitizeSelfieImage(validPng, { maxBytes: 100 })).rejects.toThrowError(
      /limite máximo/,
    );
  });
});
