import sharp from 'sharp';
import type { AllowedUploadMimeType } from '@festatoon/shared';

export const DEFAULT_MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const DEFAULT_MAX_IMAGE_DIMENSION = 1600;

export class ImageValidationError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'ImageValidationError';
  }
}

export interface SanitizedImageResult {
  buffer: Buffer;
  mimeType: 'image/jpeg';
  extension: 'jpg';
  width: number;
  height: number;
  sizeBytes: number;
}

/**
 * Detecta o tipo real da imagem inspecionando os magic bytes do cabeçalho binário.
 */
export function detectImageMimeByMagicBytes(buffer: Buffer): AllowedUploadMimeType | null {
  if (buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

/**
 * Valida magic bytes, tamanho máximo, remove metadados EXIF/GPS e redimensiona a selfie.
 */
export async function sanitizeSelfieImage(
  buffer: Buffer,
  options?: {
    maxBytes?: number;
    maxDimension?: number;
  },
): Promise<SanitizedImageResult> {
  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_UPLOAD_BYTES;
  const maxDimension = options?.maxDimension ?? DEFAULT_MAX_IMAGE_DIMENSION;

  if (buffer.length === 0) {
    throw new ImageValidationError(400, 'Arquivo de selfie vazio');
  }

  if (buffer.length > maxBytes) {
    const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    throw new ImageValidationError(
      413,
      `A imagem excede o limite máximo permitido de ${maxMb} MB`,
    );
  }

  const detectedMime = detectImageMimeByMagicBytes(buffer);
  if (!detectedMime) {
    throw new ImageValidationError(
      400,
      'Formato de arquivo inválido. Envie uma imagem real JPEG, PNG ou WebP',
    );
  }

  try {
    // `.rotate()` aplica a orientação EXIF antes de remover todos os metadados EXIF/GPS na recodificação JPEG
    const { data, info } = await sharp(buffer, {
      failOn: 'error',
      limitInputPixels: 25_000_000,
    })
      .rotate()
      .resize({
        width: maxDimension,
        height: maxDimension,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({
        quality: 88,
        mozjpeg: true,
      })
      .toBuffer({ resolveWithObject: true });

    return {
      buffer: data,
      mimeType: 'image/jpeg',
      extension: 'jpg',
      width: info.width,
      height: info.height,
      sizeBytes: data.length,
    };
  } catch {
    throw new ImageValidationError(
      400,
      'Não foi possível processar a imagem enviada. Tente tirar outra selfie',
    );
  }
}
