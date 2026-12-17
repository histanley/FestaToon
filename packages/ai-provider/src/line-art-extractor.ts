import sharp from 'sharp';
import type { GeneratedImageOutput } from './caricature-provider.js';

/**
 * Contrato substituível para extração de line art alinhado pixel-a-pixel à caricatura colorida.
 */
export interface LineArtExtractor {
  extractLineArt(colorBuffer: Buffer): Promise<GeneratedImageOutput>;
}

/**
 * Implementação local em `sharp` que extrai contornos em traço escuro sobre fundo branco,
 * preservando exatamente as dimensões e o alinhamento espacial da arte colorida.
 */
export class SharpLineArtExtractor implements LineArtExtractor {
  async extractLineArt(colorBuffer: Buffer): Promise<GeneratedImageOutput> {
    if (colorBuffer.length === 0) {
      throw new Error('Buffer da caricatura colorida está vazio para extração de line art');
    }

    const base = sharp(colorBuffer).ensureAlpha();
    const metadata = await base.metadata();
    if (!metadata.width || !metadata.height) {
      throw new Error('Não foi possível ler as dimensões da imagem para extração de line art');
    }

    // Kernel Laplaciano 3x3 para realçar bordas contínuas de desenho mantendo alinhamento exato
    const edgeBuffer = await sharp(colorBuffer)
      .removeAlpha()
      .grayscale()
      .blur(0.8)
      .convolve({
        width: 3,
        height: 3,
        kernel: [-1, -1, -1, -1, 8, -1, -1, -1, -1],
        scale: 1,
        offset: 0,
      })
      .negate({ alpha: false })
      .normalize()
      .linear(1.25, -24)
      .toColorspace('srgb')
      .png()
      .toBuffer();

    return {
      buffer: edgeBuffer,
      mimeType: 'image/png',
    };
  }
}
