export interface PrintCardTemplateInput {
  eventName: string;
  guestName: string;
  guestMessage?: string | null;
  imageDataUrl: string;
  printedAt?: Date;
  isTestCard?: boolean;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Gera uma imagem SVG offline em data URL para validação do botão "Testar impressão".
 */
export function createTestPrintImageDataUrl(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000" viewBox="0 0 800 1000">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#1e1b4b"/>
        <stop offset="100%" stop-color="#ff6b35"/>
      </linearGradient>
    </defs>
    <rect width="800" height="1000" fill="url(#bg)"/>
    <rect x="34" y="34" width="732" height="932" rx="28" fill="#fff7ed" stroke="#111827" stroke-width="8"/>
    <circle cx="400" cy="370" r="175" fill="#fde68a" stroke="#111827" stroke-width="10"/>
    <circle cx="340" cy="355" r="22" fill="#111827"/>
    <circle cx="460" cy="355" r="22" fill="#111827"/>
    <path d="M325 440 Q400 515 475 440" fill="none" stroke="#be123c" stroke-width="12" stroke-linecap="round"/>
    <path d="M230 760 C250 580 550 580 570 760 Z" fill="#fb923c" stroke="#111827" stroke-width="10"/>
  </svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

/**
 * Renderiza o cartão HTML 10x15cm (moldura, logotipo FestaToon, nome do evento, convidado e arte).
 */
export function renderPrintCardHtml(input: PrintCardTemplateInput): string {
  const safeEventName = escapeHtml(input.eventName);
  const safeGuestName = escapeHtml(input.guestName);
  const safeMessage = input.guestMessage ? escapeHtml(input.guestMessage) : '';
  const dateLabel = (input.printedAt ?? new Date()).toLocaleDateString('pt-BR');
  const badgeText = input.isTestCard ? 'IMPRESSÃO DE TESTE' : 'CARICATURA AO VIVO';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>FestaToon — ${safeGuestName}</title>
  <style>
    @page {
      size: 100mm 150mm;
      margin: 0;
    }
    * {
      box-sizing: border-box;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: 100mm;
      height: 150mm;
      background: #fff7ed;
      color: #0f172a;
      font-family: 'Segoe UI', Arial, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .frame {
      width: 100%;
      height: 100%;
      padding: 5mm;
      background: linear-gradient(155deg, #0b0f19 0%, #1e293b 55%, #ff6b35 100%);
      display: flex;
    }
    .card {
      width: 100%;
      height: 100%;
      background: #ffffff;
      border-radius: 4mm;
      padding: 4mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      border: 0.7mm solid #ff6b35;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 2mm;
      border-bottom: 0.4mm solid #fed7aa;
      padding-bottom: 2.5mm;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 2mm;
      font-weight: 800;
      font-size: 10pt;
      color: #0b0f19;
    }
    .event-title {
      font-size: 8.5pt;
      font-weight: 700;
      color: #ea580c;
      text-align: right;
      max-width: 52mm;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .art-box {
      flex: 1;
      margin: 2.5mm 0;
      border-radius: 3mm;
      overflow: hidden;
      border: 0.5mm solid #0f172a;
      background: #fff7ed;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .art-box img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .footer {
      border-top: 0.4mm solid #fed7aa;
      padding-top: 2mm;
      text-align: center;
    }
    .guest-name {
      margin: 0;
      font-size: 12pt;
      font-weight: 800;
      color: #0f172a;
    }
    .guest-message {
      margin: 1mm 0 0;
      font-size: 8.5pt;
      color: #475569;
      font-style: italic;
    }
    .meta {
      margin-top: 1.5mm;
      font-size: 6.5pt;
      letter-spacing: 0.08em;
      color: #9a3412;
      font-weight: 700;
    }
  </style>
</head>
<body>
  <div class="frame">
    <div class="card">
      <header class="header">
        <div class="brand">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect width="24" height="24" rx="6" fill="#ff6b35"/>
            <circle cx="9" cy="10" r="1.8" fill="#0b0f19"/>
            <circle cx="15" cy="10" r="1.8" fill="#0b0f19"/>
            <path d="M7.5 14.5C9 17 15 17 16.5 14.5" stroke="#0b0f19" stroke-width="2" stroke-linecap="round"/>
          </svg>
          <span>FestaToon</span>
        </div>
        <div class="event-title">${safeEventName}</div>
      </header>

      <div class="art-box">
        <img src="${input.imageDataUrl}" alt="Caricatura de ${safeGuestName}" />
      </div>

      <footer class="footer">
        <p class="guest-name">${safeGuestName}</p>
        ${safeMessage ? `<p class="guest-message">&ldquo;${safeMessage}&rdquo;</p>` : ''}
        <div class="meta">${badgeText} • ${dateLabel}</div>
      </footer>
    </div>
  </div>
</body>
</html>`;
}
