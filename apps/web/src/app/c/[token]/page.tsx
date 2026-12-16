'use client';

import { use, useCallback, useEffect, useState } from 'react';
import type { GuestJobTracking, JobStatus } from '@festatoon/shared';
import { ApiClientError, getApiBaseUrl, getGuestJobTracking } from '../../../lib/api-client';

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

  const loadTracking = useCallback(async () => {
    try {
      const data = await getGuestJobTracking(token);
      setTracking(data);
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
  const lineArtFullUrl = tracking?.lineArtUrl ? `${apiBase}${tracking.lineArtUrl}` : null;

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

          {(colorFullUrl || lineArtFullUrl) && (
            <div style={{ margin: '1rem 0', textAlign: 'center' }}>
              <img
                src={colorFullUrl ?? lineArtFullUrl ?? ''}
                alt={`Caricatura de ${tracking.guestName}`}
                style={{
                  width: '100%',
                  maxWidth: '380px',
                  borderRadius: '14px',
                  border: '1px solid var(--border)',
                }}
              />
            </div>
          )}

          <p style={{ color: 'var(--muted)', fontSize: '0.9rem', marginBottom: '1rem' }}>
            Cópias solicitadas: {tracking.copies} • Status técnico: <code>{tracking.status}</code>
          </p>

          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void loadTracking()}
            >
              Atualizar status
            </button>
            {colorFullUrl && (
              <a
                href={colorFullUrl}
                download={`festatoon-${tracking.deliveryToken}.png`}
                className="btn btn-primary"
              >
                Baixar caricatura (PNG)
              </a>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
