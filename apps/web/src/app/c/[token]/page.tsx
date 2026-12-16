'use client';

import { use, useCallback, useEffect, useState } from 'react';
import type { GuestJobTracking, JobStatus } from '@festatoon/shared';
import { ApiClientError, getGuestJobTracking } from '../../../lib/api-client';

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

  return (
    <main className="container" style={{ maxWidth: '520px' }}>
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
          <p style={{ color: 'var(--muted)', fontSize: '0.9rem', marginBottom: '1rem' }}>
            Cópias solicitadas: {tracking.copies} • Status técnico: <code>{tracking.status}</code>
          </p>
          <button type="button" className="btn btn-secondary" onClick={() => void loadTracking()}>
            Atualizar status
          </button>
        </section>
      )}
    </main>
  );
}
