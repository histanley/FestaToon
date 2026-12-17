import { GoogleGenAI } from '@google/genai';
import sharp from 'sharp';
import type {
  CaricatureGenerationInput,
  CaricatureColorInput,
  CaricatureProvider,
  CaricatureStylePreset,
  GeneratedImageOutput,
} from './caricature-provider.js';
import { SharpLineArtExtractor, type LineArtExtractor } from './line-art-extractor.js';

export const DEFAULT_GEMINI_IMAGE_MODEL = 'gemini-nano-banana-2.1';

/**
 * Custo estimado em USD por imagem gerada (camada padrão 1K/2K) para projeção de custos e benchmark.
 */
export const GEMINI_IMAGE_ESTIMATED_COST_USD: Readonly<Record<string, number>> = {
  'gemini-nano-banana-3': 0.034,
  'gemini-nano-banana-2.1': 0.034,
  'gemini-3.1-flash-lite-image': 0.034,
  'gemini-3.1-flash-image': 0.067,
  'gemini-3-pro-image': 0.134,
};

const LEGACY_MODEL_PATTERN = /^gemini-(?:1\.5|2\.0|2\.5)-/i;

const STYLE_PROMPTS: Record<CaricatureStylePreset, string> = {
  'classic-toon':
    'Expressive hand-drawn festival caricature illustration with clean dark ink outlines, vibrant cel shading, exaggerated cheerful facial features while preserving exact likeness, hair, glasses, beard, clothing, and a clean warm celebratory background.',
  'comic-bold':
    'Bold comic-book caricature portrait with dynamic thick ink linework, punchy saturated colors, subtle halftone highlights, expressive smiling exaggeration, keeping unmistakable facial likeness of every person in the photo.',
  'watercolor-party':
    'Artistic party caricature painted in lively digital watercolor and ink linework, soft expressive brush strokes, luminous festive color splashes, warm paper texture, keeping faithful likeness and joyful expression.',
  'neon-night':
    'Vibrant neon nightlife caricature illustration with glowing magenta and cyan rim lights, clean dark comic outlines, glossy pop-art colors, keeping faithful likeness of every face, glasses, and outfit from the selfie.',
};

export interface GeminiInteractionsClientLike {
  interactions: {
    create(params: {
      model: string;
      store?: boolean;
      input: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: 'image/jpeg' | 'image/png' | 'image/webp'; data: string }
      >;
      response_modalities?: Array<'text' | 'image' | 'audio'>;
    }): Promise<{
      output_image?: { data?: string | undefined; mime_type?: string | undefined } | null | undefined;
      outputs?: Array<{
        type?: string | undefined;
        data?: string | undefined;
        mime_type?: string | undefined;
      }> | undefined;
    }>;
  };
}

export interface GeminiCaricatureProviderOptions {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  client?: GeminiInteractionsClientLike;
  lineArtExtractor?: LineArtExtractor;
}

/**
 * Retorna o custo estimado em USD por geração para o provedor e modelo informados.
 */
export function estimateImageCostUsd(providerName: string, model?: string): number {
  if (providerName === 'mock') {
    return 0;
  }
  if (model && GEMINI_IMAGE_ESTIMATED_COST_USD[model] !== undefined) {
    return GEMINI_IMAGE_ESTIMATED_COST_USD[model]!;
  }
  return 0.034;
}

function detectMimeType(buffer: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' {
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'image/png';
  }
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  return 'image/jpeg';
}

function extractImageBase64(response: {
  output_image?: { data?: string | undefined } | null | undefined;
  outputs?: Array<{ type?: string | undefined; data?: string | undefined }> | undefined;
}): string | null {
  if (response.output_image?.data) {
    return response.output_image.data;
  }

  for (const item of response.outputs ?? []) {
    if (item.type === 'image' && item.data) {
      return item.data;
    }
  }

  return null;
}

/**
 * Provedor real de caricatura usando a família Google Gemini Nano Banana (`@google/genai`),
 * executando 1 única chamada de IA para gerar a arte colorida e preservando `store: false` (LGPD).
 */
export class GeminiCaricatureProvider implements CaricatureProvider {
  public readonly model: string;
  private readonly client: GeminiInteractionsClientLike;
  private readonly lineArtExtractor: LineArtExtractor;

  constructor(options: GeminiCaricatureProviderOptions = {}) {
    const model = (options.model ?? process.env.GEMINI_IMAGE_MODEL ?? DEFAULT_GEMINI_IMAGE_MODEL).trim();
    if (LEGACY_MODEL_PATTERN.test(model)) {
      throw new Error(
        `Modelo legado "${model}" não é suportado. Utilize a família Nano Banana (ex.: ${DEFAULT_GEMINI_IMAGE_MODEL} ou gemini-nano-banana-3).`,
      );
    }

    this.model = model;
    this.lineArtExtractor = options.lineArtExtractor ?? new SharpLineArtExtractor();

    if (options.client) {
      this.client = options.client;
      return;
    }

    const apiKey = (options.apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
    if (!apiKey) {
      throw new Error(
        'GEMINI_API_KEY não configurada. Defina GEMINI_API_KEY no ambiente ou use AI_PROVIDER=mock.',
      );
    }

    this.client = new GoogleGenAI({
      apiKey,
      httpOptions: {
        timeout: options.timeoutMs ?? 60_000,
      },
    }) as unknown as GeminiInteractionsClientLike;
  }

  async generateCaricature(input: CaricatureGenerationInput): Promise<GeneratedImageOutput> {
    if (input.signal?.aborted) {
      throw new Error('Operação cancelada por timeout');
    }

    const preset = (
      input.stylePreset in STYLE_PROMPTS ? input.stylePreset : 'classic-toon'
    ) as CaricatureStylePreset;

    const styleGuidance = STYLE_PROMPTS[preset];
    const prompt = [
      'Create a single high-quality cartoon caricature portrait based strictly on the people in the attached selfie photo.',
      styleGuidance,
      'Requirements:',
      '- Preserve the identity, facial proportions, hairstyle, glasses, facial hair, expression, and number of people in the reference selfie.',
      '- Do NOT add any text, captions, speech bubbles, logos, or watermarks inside the artwork.',
      '- Use a vertical 4:5 framing centered on the subjects so it looks great on a live event wall and photo print.',
    ].join('\n');

    const mimeType = detectMimeType(input.selfieBuffer);
    const base64Image = input.selfieBuffer.toString('base64');

    const generationPromise = this.client.interactions.create({
      model: this.model,
      store: false,
      input: [
        { type: 'text', text: prompt },
        { type: 'image', mime_type: mimeType, data: base64Image },
      ],
      response_modalities: ['image'],
    });

    const response = await raceAbort(generationPromise, input.signal);
    const imageBase64 = extractImageBase64(response);
    if (!imageBase64) {
      throw new Error('Gemini Nano Banana não retornou dados de imagem na resposta');
    }

    const rawBuffer = Buffer.from(imageBase64, 'base64');
    const pngBuffer = await sharp(rawBuffer).png().toBuffer();

    return {
      buffer: pngBuffer,
      mimeType: 'image/png',
    };
  }

  async generateColor(input: CaricatureColorInput): Promise<GeneratedImageOutput> {
    return this.generateCaricature(input);
  }

  async generateLineArt(input: CaricatureGenerationInput): Promise<GeneratedImageOutput> {
    const color = await this.generateCaricature(input);
    return this.lineArtExtractor.extractLineArt(color.buffer);
  }
}

async function raceAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) {
    return promise;
  }
  if (signal.aborted) {
    throw new Error('Operação cancelada por timeout');
  }

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(new Error('Operação cancelada por timeout'));
    };
    signal.addEventListener('abort', onAbort, { once: true });

    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}
