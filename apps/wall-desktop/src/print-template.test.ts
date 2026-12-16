import { describe, expect, it } from 'vitest';
import { createTestPrintImageDataUrl, renderPrintCardHtml } from './print-template.js';

describe('Template de impressão do evento (@festatoon/wall-desktop)', () => {
  it('renderiza cartão 10x15cm com moldura, logotipo FestaToon, evento, nome e mensagem escapados', () => {
    const html = renderPrintCardHtml({
      eventName: 'Casamento Ana & Pedro',
      guestName: 'Mariana <VIP>',
      guestMessage: 'Felicidades mil!',
      imageDataUrl: createTestPrintImageDataUrl(),
      printedAt: new Date('2026-12-16T18:00:00.000Z'),
    });

    expect(html).toContain('100mm 150mm');
    expect(html).toContain('FestaToon');
    expect(html).toContain('Casamento Ana &amp; Pedro');
    expect(html).toContain('Mariana &lt;VIP&gt;');
    expect(html).toContain('Felicidades mil!');
    expect(html).toContain('data:image/svg+xml;base64,');
  });
});
