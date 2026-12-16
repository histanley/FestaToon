import sharp from 'sharp';

const overlayCache = new Map<string, Buffer>();

async function buildWatermarkOverlay(width: number, height: number): Promise<Buffer> {
  const cacheKey = `${width}x${height}`;
  const cached = overlayCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const ribbonHeight = Math.max(48, Math.round(height * 0.14));
  const ribbonY = Math.round((height - ribbonHeight) / 2);
  const wordScale = Math.max(1, (ribbonHeight * 0.62) / 40);
  const wordWidth = 186 * wordScale;
  const wordHeight = 40 * wordScale;
  const wordX = (width - wordWidth) / 2;
  const wordY = ribbonY + (ribbonHeight - wordHeight) / 2;

  // Renderização puramente vetorial (<path>) para evitar inicialização pesada de fontconfig em runtime
  const overlaySvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <g transform="rotate(-24 ${width / 2} ${height / 2})">
      <rect x="${-width * 0.25}" y="${ribbonY}" width="${width * 1.5}" height="${ribbonHeight}" fill="#0f172a" fill-opacity="0.52" />
      <line x1="${-width * 0.25}" y1="${ribbonY + 4}" x2="${width * 1.25}" y2="${ribbonY + 4}" stroke="#ff6b35" stroke-opacity="0.85" stroke-width="3" />
      <line x1="${-width * 0.25}" y1="${ribbonY + ribbonHeight - 4}" x2="${width * 1.25}" y2="${ribbonY + ribbonHeight - 4}" stroke="#ff6b35" stroke-opacity="0.85" stroke-width="3" />
      <g transform="translate(${wordX} ${wordY}) scale(${wordScale})" fill="#ffffff" fill-opacity="0.92">
        <path fill-rule="evenodd" d="M 10 4 H 28 C 40 4 40 36 28 36 H 10 Z M 17 10 V 30 H 27 C 32 30 32 10 27 10 Z" />
        <path d="M 52 4 H 78 V 11 H 59 V 16 H 74 V 23 H 59 V 29 H 78 V 36 H 52 Z" />
        <path d="M 90 36 V 4 H 98 L 109 21 L 120 4 H 128 V 36 H 121 V 16 L 111 31 H 107 L 97 16 V 36 Z" />
        <path fill-rule="evenodd" d="M 142 20 C 142 7 150 4 159 4 C 168 4 176 7 176 20 C 176 33 168 36 159 36 C 150 36 142 33 142 20 Z M 149 20 C 149 28 153 30 159 30 C 165 30 169 28 169 20 C 169 12 165 10 159 10 C 153 10 149 12 149 20 Z" />
      </g>
    </g>
  </svg>`;

  const rendered = await sharp(Buffer.from(overlaySvg, 'utf8')).png().toBuffer();
  overlayCache.set(cacheKey, rendered);
  return rendered;
}

/**
 * Aplica marca d'água diagonal translúcida `DEMO` sobre a caricatura
 * enquanto a conta do organizador não tiver uma compra de pacote confirmada.
 */
export async function applyDemoWatermark(imageBuffer: Buffer): Promise<Buffer> {
  const image = sharp(imageBuffer);
  const meta = await image.metadata();
  const width = meta.width && meta.width > 0 ? meta.width : 512;
  const height = meta.height && meta.height > 0 ? meta.height : 512;

  const overlay = await buildWatermarkOverlay(width, height);
  return image
    .composite([{ input: overlay, top: 0, left: 0 }])
    .png()
    .toBuffer();
}
