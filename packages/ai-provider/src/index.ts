export const CARICATURE_STYLE_PRESETS = [
  'classic-toon',
  'comic-bold',
  'watercolor-party',
] as const;

export type CaricatureStylePreset = (typeof CARICATURE_STYLE_PRESETS)[number];

export interface LineArtGenerationInput {
  jobId: string;
  selfieKey: string;
  stylePreset: string;
}

export interface ColorGenerationInput {
  jobId: string;
  lineArtKey: string;
  stylePreset: string;
}

export interface AiCaricatureProvider {
  generateLineArt(input: LineArtGenerationInput): Promise<{ lineArtKey: string }>;
  generateColor(input: ColorGenerationInput): Promise<{ colorKey: string }>;
}

/**
 * Deterministic mock AI caricature provider for local development and offline tests.
 */
export class MockAiCaricatureProvider implements AiCaricatureProvider {
  async generateLineArt(input: LineArtGenerationInput): Promise<{ lineArtKey: string }> {
    return { lineArtKey: `mock/${input.jobId}/lineart.png` };
  }

  async generateColor(input: ColorGenerationInput): Promise<{ colorKey: string }> {
    return { colorKey: `mock/${input.jobId}/color.png` };
  }
}
