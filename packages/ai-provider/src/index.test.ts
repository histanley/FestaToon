import { describe, expect, it } from 'vitest';
import { CARICATURE_STYLE_PRESETS, MockAiCaricatureProvider } from './index.js';

describe('@festatoon/ai-provider', () => {
  it('exposes default style presets', () => {
    expect(CARICATURE_STYLE_PRESETS).toContain('classic-toon');
  });

  it('generates deterministic line art and color keys via MockAiCaricatureProvider', async () => {
    const provider = new MockAiCaricatureProvider();

    const lineArt = await provider.generateLineArt({
      jobId: 'job_42',
      selfieKey: 'selfies/evt/job_42.jpg',
      stylePreset: 'classic-toon',
    });

    const color = await provider.generateColor({
      jobId: 'job_42',
      lineArtKey: lineArt.lineArtKey,
      stylePreset: 'classic-toon',
    });

    expect(lineArt.lineArtKey).toBe('mock/job_42/lineart.png');
    expect(color.colorKey).toBe('mock/job_42/color.png');
  });
});
