'use client';

import { use, useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import type { GuestJobTracking, JobStatus } from '@festatoon/shared';
import {
  ApiClientError,
  getApiBaseUrl,
  getGuestJobTracking,
  sendGuestResultEmail,
} from '../../../lib/api-client';

const STATUS_LABELS: Record<JobStatus, string> = {
  uploaded: 'Selfie recebida com segurança',
  moderating: 'Verificando imagem e mensagem',
  rejected: 'Envio não aprovado na moderação',
  queued: 'Na fila para o artista de IA',
  generating: 'Desenhando sua caricatura ao vivo...',
  failed: 'Falha ao gerar caricatura',
  ready: 'Caricatura pronta!',
  printed: 'Caricatura pronta e impressa!',
};

const ACTIVE_STATUSES: ReadonlySet<JobStatus> = new Set([
  'uploaded',
  'moderating',
  'queued',
  'generating',
]);

export default function CaricatureDeliveryPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const [tracking, setTracking] = useState<GuestJobTracking | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [emailInput, setEmailInput] = useState('');
  const [emailSending, setEmailSending] = useState(false);
  const [emailFeedback, setEmailFeedback] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  const loadTracking = useCallback(async () => {
    try {
      const data = await getGuestJobTracking(token);
      setTracking(data);
      if (data.guestEmail) {
        setEmailInput((prev) => prev || data.guestEmail || '');
      }
      setError(null);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Não foi possível consultar o status da sua caricatura',
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadTracking();
  }, [loadTracking]);

  useEffect(() => {
    if (!tracking || !ACTIVE_STATUSES.has(tracking.status)) {
      return;
    }

    const timer = setInterval(() => {
      void loadTracking();
    }, 1500);

    return () => {
      clearInterval(timer);
    };
  }, [tracking, loadTracking]);

  const apiBase = getApiBaseUrl();
  const colorFullUrl = tracking?.colorUrl ? `${apiBase}${tracking.colorUrl}` : null;
  const colorDownloadUrl = colorFullUrl ? `${colorFullUrl}?download=1` : null;
  const lineArtFullUrl = tracking?.lineArtUrl ? `${apiBase}${tracking.lineArtUrl}` : null;
  const lineArtDownloadUrl = lineArtFullUrl ? `${lineArtFullUrl}?download=1` : null;
  const isReadyForDelivery =
    tracking !== null &&
    (tracking.status === 'ready' || tracking.status === 'printed') &&
    !tracking.assetsPurgedAt &&
    colorFullUrl !== null;

  async function handleShare() {
    if (!tracking) {
      return;
    }

    setShareFeedback(null);
    const shareUrl = window.location.href;
    const shareTitle = `Minha caricatura FestaToon — ${tracking.eventName}`;
    const shareText = `Confira minha caricatura feita ao vivo no evento ${tracking.eventName}!`;

    try {
      if (navigator.share) {
        if (colorFullUrl && navigator.canShare) {
          try {
            const imgResponse = await fetch(colorFullUrl);
            if (imgResponse.ok) {
              const blob = await imgResponse.blob();
              const file = new File([blob], `festatoon-${tracking.deliveryToken}.png`, {
                type: 'image/png',
              });
              if (navigator.canShare({ files: [file] })) {
                await navigator.share({
                  title: shareTitle,
                  text: shareText,
                  files: [file],
                });
                setShareFeedback('Caricatura compartilhada!');
                return;
              }
            }
          } catch {
            // Prossegue para compartilhamento por link caso o navegador bloqueie arquivo
          }
        }

        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl,
        });
        setShareFeedback('Link compartilhado!');
        return;
      }

      await navigator.clipboard.writeText(shareUrl);
      setShareFeedback('Link da sua caricatura copiado para a área de transferência!');
    } catch {
      setShareFeedback(`Copie e compartilhe este link: ${shareUrl}`);
    }
  }

  async function handleSendEmail(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!tracking) {
      return;
    }

    setEmailError(null);
    setEmailFeedback(null);
    setEmailSending(true);

    try {
      const result = await sendGuestResultEmail(tracking.deliveryToken, emailInput);
      setEmailFeedback(`Caricatura enviada com sucesso para ${result.sentTo}!`);
    } catch (err) {
      setEmailError(
        err instanceof ApiClientError
          ? err.message
          : 'Não foi possível enviar a caricatura por e-mail',
      );
    } finally {
      setEmailSending(false);
    }
  }

  return (
    <main className="container" style={{ maxWidth: '540px' }}>
      <span className="badge">Acompanhamento do Convidado</span>
      <h1 style={{ marginTop: '0.6rem' }}>Sua Caricatura FestaToon</h1>

      {loading && <p style={{ color: 'var(--muted)' }}>Consultando pedido...</p>}
      {error && <div className="alert-error">{error}</div>}

      {tracking && (
        <section className="card">
          <p style={{ color: 'var(--muted)', marginTop: 0 }}>
            Evento: <strong style={{ color: 'var(--text)' }}>{tracking.eventName}</strong>
          </p>
          <p style={{ margin: '0.4rem 0' }}>
            Convidado: <strong>{tracking.guestName}</strong>
          </p>
          {tracking.guestMessage && (
            <p style={{ color: 'var(--muted)', margin: '0.4rem 0' }}>
              Mensagem: &ldquo;{tracking.guestMessage}&rdquo;
            </p>
          )}
          <div style={{ margin: '1rem 0' }}>
            <span className="badge">{STATUS_LABELS[tracking.status]}</span>
          </div>

          {tracking.status === 'rejected' && tracking.rejectionReason && (
            <div className="alert-error">{tracking.rejectionReason}</div>
          )}

          {tracking.status === 'failed' && tracking.errorMessage && (
            <div className="alert-error">{tracking.errorMessage}</div>
          )}

          {tracking.assetsPurgedAt && (
            <div className="alert-error" style={{ marginBottom: '1rem' }}>
              Os arquivos desta caricatura foram removidos conforme a política de retenção LGPD deste
              evento.
            </div>
          )}

          {(colorFullUrl || lineArtFullUrl) && !tracking.assetsPurgedAt && (
            <div style={{ margin: '1rem 0', textAlign: 'center' }}>
              <img
                src={colorFullUrl ?? lineArtFullUrl ?? ''}
                alt={`Caricatura de ${tracking.guestName}`}
                style={{
                  width: '100%',
                  maxWidth: '420px',
                  borderRadius: '14px',
                  border: '1px solid var(--border)',
                }}
              />
            </div>
          )}

          <p style={{ color: 'var(--muted)', fontSize: '0.9rem', marginBottom: '1rem' }}>
            Cópias solicitadas: {tracking.copies} • Status técnico: <code>{tracking.status}</code>
          </p>

          {shareFeedback && <div className="alert-success">{shareFeedback}</div>}

          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void loadTracking()}
            >
              Atualizar status
            </button>
            {colorDownloadUrl && !tracking.assetsPurgedAt && (
              <a
                href={colorDownloadUrl}
                download={`festatoon-${tracking.deliveryToken}.png`}
                className="btn btn-primary"
              >
                Baixar tamanho real (PNG)
              </a>
            )}
            {lineArtDownloadUrl && !tracking.assetsPurgedAt && (
              <a
                href={lineArtDownloadUrl}
                download={`festatoon-${tracking.deliveryToken}-lineart.png`}
                className="btn btn-secondary"
              >
                Baixar traço (PNG)
              </a>
            )}
            {isReadyForDelivery && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void handleShare()}
              >
                Compartilhar
              </button>
            )}
          </div>

          {isReadyForDelivery && (
            <form
              onSubmit={handleSendEmail}
              style={{
                marginTop: '1.25rem',
                paddingTop: '1.1rem',
                borderTop: '1px solid var(--border)',
              }}
            >
              <h2 style={{ margin: '0 0 0.4rem', fontSize: '1.05rem' }}>
                Receber caricatura por e-mail
              </h2>
              <p style={{ color: 'var(--muted)', fontSize: '0.88rem', marginTop: 0 }}>
                Enviamos o arquivo PNG em tamanho real em anexo para guardar para sempre.
              </p>

              {emailError && <div className="alert-error">{emailError}</div>}
              {emailFeedback && <div className="alert-success">{emailFeedback}</div>}

              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <input
                  type="email"
                  required
                  className="input"
                  style={{ flex: 1, minWidth: '210px' }}
                  placeholder="seuemail@exemplo.com"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                />
                <button type="submit" className="btn btn-primary" disabled={emailSending}>
                  {emailSending ? 'Enviando...' : 'Enviar por e-mail'}
                </button>
              </div>
            </form>
          )}

          <p
            style={{
              color: 'var(--muted)',
              fontSize: '0.8rem',
              marginTop: '1.2rem',
              marginBottom: 0,
            }}
          >
            Consentimento LGPD registrado
            {tracking.consentVersion ? ` (${tracking.consentVersion})` : ''}.{' '}
            <Link href="/privacidade" style={{ textDecoration: 'underline' }}>
              Política de Privacidade
            </Link>{' '}
            •{' '}
            <Link href="/termos" style={{ textDecoration: 'underline' }}>
              Termos de Uso
            </Link>
            .
          </p>
        </section>
      )}
    </main>
  );
}
