import sharp from 'sharp';
import type { EventTheme } from '@festatoon/shared';

export interface MuralRenderItem {
  guestName: string;
  guestMessage?: string | null;
  imageBuffer: Buffer;
}

export interface RenderHighResMuralParams {
  eventName: string;
  eventCode: string;
  theme: EventTheme;
  items: MuralRenderItem[];
}

interface ThemePalette {
  bgStart: string;
  bgEnd: string;
  accent: string;
  cardBg: string;
  textPrimary: string;
  textMuted: string;
}

const THEME_PALETTES: Record<EventTheme, ThemePalette> = {
  'classic-toon': {
    bgStart: '#0b1020',
    bgEnd: '#19223c',
    accent: '#ff6b35',
    cardBg: '#131a2f',
    textPrimary: '#f8fafc',
    textMuted: '#94a3b8',
  },
  'comic-bold': {
    bgStart: '#160d2e',
    bgEnd: '#2e1647',
    accent: '#facc15',
    cardBg: '#1f123d',
    textPrimary: '#ffffff',
    textMuted: '#cbd5e1',
  },
  'watercolor-party': {
    bgStart: '#13242b',
    bgEnd: '#223e48',
    accent: '#38bdf8',
    cardBg: '#19313a',
    textPrimary: '#f8fafc',
    textMuted: '#cbd5e1',
  },
  'neon-night': {
    bgStart: '#06070f',
    bgEnd: '#190b2e',
    accent: '#e879f9',
    cardBg: '#110d24',
    textPrimary: '#f8fafc',
    textMuted: '#a5b4fc',
  },
};

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function truncateText(value: string, maxLength: number): string {
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength - 1)}…`;
}

/**
 * Compõe o mural final do evento em PNG de alta resolução (largura fixa de 2400 px).
 */
export async function renderHighResMuralPng(
  params: RenderHighResMuralParams,
): Promise<Buffer> {
  const width = 2400;
  const headerHeight = 260;
  const footerHeight = 110;
  const paddingX = 96;
  const gapX = 48;
  const gapY = 48;
  const columns = 4;
  const cardWidth = Math.floor((width - paddingX * 2 - gapX * (columns - 1)) / columns);
  const imageWidth = cardWidth - 32;
  const imageHeight = Math.round(imageWidth * 1.15);
  const cardHeight = imageHeight + 128;

  const rows = Math.max(1, Math.ceil(params.items.length / columns));
  const contentHeight =
    params.items.length === 0 ? 1230 : rows * cardHeight + Math.max(0, rows - 1) * gapY;
  const height = Math.max(1600, headerHeight + contentHeight + footerHeight);

  const palette = THEME_PALETTES[params.theme];
  const safeEventName = escapeXml(truncateText(params.eventName, 44));
  const safeCode = escapeXml(params.eventCode);
  const subtitle =
    params.items.length === 1
      ? '1 caricatura gerada ao vivo'
      : `${params.items.length} caricaturas geradas ao vivo`;

  const cardBackgroundRects: string[] = [];
  const labelTexts: string[] = [];
  const composites: sharp.OverlayOptions[] = [];

  for (let index = 0; index < params.items.length; index += 1) {
    const item = params.items[index];
    if (!item) {
      continue;
    }

    const col = index % columns;
    const row = Math.floor(index / columns);
    const cardX = paddingX + col * (cardWidth + gapX);
    const cardY = headerHeight + row * (cardHeight + gapY);

    cardBackgroundRects.push(
      `<rect x="${cardX}" y="${cardY}" width="${cardWidth}" height="${cardHeight}" rx="24" fill="${palette.cardBg}" stroke="${palette.accent}" stroke-opacity="0.38" stroke-width="3" />`,
    );

    const safeName = escapeXml(truncateText(item.guestName, 26));
    const safeMsg = item.guestMessage
      ? escapeXml(truncateText(item.guestMessage, 34))
      : '';
    const textCenterX = cardX + Math.floor(cardWidth / 2);
    const nameY = cardY + imageHeight + 58;
    const msgY = cardY + imageHeight + 96;

    labelTexts.push(
      `<text x="${textCenterX}" y="${nameY}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="30" font-weight="700" fill="${palette.textPrimary}">${safeName}</text>`,
    );
    if (safeMsg) {
      labelTexts.push(
        `<text x="${textCenterX}" y="${msgY}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="22" fill="${palette.textMuted}">${safeMsg}</text>`,
      );
    }

    const resizedTile = await sharp(item.imageBuffer)
      .resize(imageWidth, imageHeight, { fit: 'cover', position: 'attention' })
      .png()
      .toBuffer();

    composites.push({
      input: resizedTile,
      left: cardX + 16,
      top: cardY + 16,
    });
  }

  const emptyStateSvg =
    params.items.length === 0
      ? `<g>
          <rect x="240" y="520" width="1920" height="520" rx="32" fill="${palette.cardBg}" stroke="${palette.accent}" stroke-opacity="0.4" stroke-width="3" />
          <text x="${width / 2}" y="760" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="48" font-weight="700" fill="${palette.textPrimary}">Nenhuma caricatura pronta ainda neste mural</text>
          <text x="${width / 2}" y="830" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="30" fill="${palette.textMuted}">Assim que os convidados participarem, todas as artes aparecerão aqui.</text>
        </g>`
      : '';

  const baseSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <linearGradient id="muralBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${palette.bgStart}" />
        <stop offset="100%" stop-color="${palette.bgEnd}" />
      </linearGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="url(#muralBg)" />
    <rect x="${paddingX}" y="58" width="220" height="44" rx="22" fill="${palette.accent}" fill-opacity="0.2" stroke="${palette.accent}" stroke-width="2" />
    <text x="${paddingX + 110}" y="88" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="22" font-weight="700" fill="${palette.accent}">FESTATOON</text>
    <text x="${paddingX}" y="168" font-family="Arial, Helvetica, sans-serif" font-size="64" font-weight="800" fill="${palette.textPrimary}">${safeEventName}</text>
    <text x="${paddingX}" y="216" font-family="Arial, Helvetica, sans-serif" font-size="28" fill="${palette.textMuted}">${escapeXml(subtitle)} • Código ${safeCode}</text>
    ${cardBackgroundRects.join('\n    ')}
    ${labelTexts.join('\n    ')}
    ${emptyStateSvg}
    <text x="${width / 2}" y="${height - 46}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="24" fill="${palette.textMuted}">Mural Oficial FestaToon — Gerado em alta resolução</text>
  </svg>`;

  const backgroundBuffer = await sharp(Buffer.from(baseSvg)).png().toBuffer();

  if (composites.length === 0) {
    return backgroundBuffer;
  }

  return sharp(backgroundBuffer).composite(composites).png().toBuffer();
}
