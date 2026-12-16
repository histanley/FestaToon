'use client';

import { use, useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import {
  EVENT_STATUSES,
  EVENT_THEMES,
  type Event,
  type EventStatus,
  type EventTheme,
} from '@festatoon/shared';
import {
  ApiClientError,
  deleteEvent,
  getEvent,
  loadStoredSession,
  updateEvent,
} from '../../../../lib/api-client';

const THEME_LABELS: Record<EventTheme, string> = {
  'classic-toon': 'Toon Clássico',
  'comic-bold': 'HQ Vibrante',
  'watercolor-party': 'Aquarela Festa',
  'neon-night': 'Neon Balada',
};

const STATUS_LABELS: Record<EventStatus, string> = {
  draft: 'Rascunho',
  live: 'Ao vivo',
  ended: 'Encerrado',
  archived: 'Arquivado',
};

export default function EventDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [eventData, setEventData] = useState<Event | null>(null);
  const [guestUrl, setGuestUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [theme, setTheme] = useState<EventTheme>('classic-toon');
  const [status, setStatus] = useState<EventStatus>('live');
  const [retentionDays, setRetentionDays] = useState(7);
  const [printEnabled, setPrintEnabled] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const session = loadStoredSession();
    if (!session) {
      router.replace('/login');
      return;
    }

    let cancelled = false;
    async function load() {
      try {
        const fetched = await getEvent(id);
        if (!cancelled) {
          setEventData(fetched);
          setName(fetched.name);
          setTheme(fetched.theme);
          setStatus(fetched.status);
          setRetentionDays(fetched.retentionDays);
          setPrintEnabled(fetched.printEnabled);
          setGuestUrl(`${window.location.origin}/e/${fetched.shortCode}`);
        }
      } catch (err) {
        if (!cancelled) {
          if (err instanceof ApiClientError && err.statusCode === 401) {
            router.replace('/login');
            return;
          }
          setError(err instanceof Error ? err.message : 'Não foi possível carregar o evento');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [id, router]);

  useEffect(() => {
    if (!guestUrl || !canvasRef.current) {
      return;
    }

    void QRCode.toCanvas(canvasRef.current, guestUrl, {
      width: 240,
      margin: 2,
      color: {
        dark: '#0b0f19',
        light: '#ffffff',
      },
    });
  }, [guestUrl]);

  async function handleCopy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setFeedback(`${label} copiado para a área de transferência!`);
    } catch {
      setFeedback(`Não foi possível copiar automaticamente. Valor: ${text}`);
    }
  }

  function handleDownloadQr() {
    if (!canvasRef.current || !eventData) {
      return;
    }
    const url = canvasRef.current.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = url;
    link.download = `festatoon-qr-${eventData.shortCode}.png`;
    link.click();
  }

  async function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setSaving(true);

    try {
      const updated = await updateEvent(id, {
        name,
        theme,
        status,
        retentionDays,
        printEnabled,
      });
      setEventData(updated);
      setFeedback('Configurações do evento atualizadas com sucesso!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar o evento');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!window.confirm('Tem certeza que deseja excluir este evento?')) {
      return;
    }

    try {
      await deleteEvent(id);
      router.push('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível excluir o evento');
    }
  }

  if (loading) {
    return (
      <main className="container">
        <p style={{ color: 'var(--muted)' }}>Carregando evento...</p>
      </main>
    );
  }

  if (!eventData) {
    return (
      <main className="container">
        <div className="alert-error">{error ?? 'Evento não encontrado'}</div>
        <Link href="/dashboard" className="btn btn-secondary">
          ← Voltar ao painel
        </Link>
      </main>
    );
  }

  return (
    <main className="container">
      <header className="header-bar">
        <div>
          <Link href="/dashboard" style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>
            ← Voltar aos meus eventos
          </Link>
          <h1 style={{ margin: '0.4rem 0 0' }}>{eventData.name}</h1>
        </div>

        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <Link href={`/e/${eventData.shortCode}`} className="btn btn-secondary">
            Abrir captura
          </Link>
          <Link href={`/wall/${eventData.shortCode}`} className="btn btn-primary">
            Abrir Telão (Wall)
          </Link>
        </div>
      </header>

      {error && <div className="alert-error">{error}</div>}
      {feedback && <div className="alert-success">{feedback}</div>}

      <div className="grid" style={{ alignItems: 'start' }}>
        <section className="card" style={{ textAlign: 'center' }}>
          <span className="badge">Código e QR do Convidado</span>
          <div style={{ margin: '1rem 0' }}>
            <span className="code-pill" data-testid="event-short-code">
              {eventData.shortCode}
            </span>
          </div>

          <div
            style={{
              display: 'inline-block',
              padding: '0.75rem',
              borderRadius: '14px',
              background: '#ffffff',
            }}
          >
            <canvas ref={canvasRef} aria-label={`QR Code do evento ${eventData.name}`} />
          </div>

          <p
            style={{
              color: 'var(--muted)',
              fontSize: '0.85rem',
              wordBreak: 'break-all',
              margin: '0.9rem 0',
            }}
          >
            {guestUrl}
          </p>

          <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => handleCopy(eventData.shortCode, 'Código')}
            >
              Copiar código
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => handleCopy(guestUrl, 'Link do convidado')}
            >
              Copiar link
            </button>
            <button type="button" className="btn btn-primary" onClick={handleDownloadQr}>
              Baixar QR (PNG)
            </button>
          </div>
        </section>

        <section className="card">
          <h2 style={{ marginTop: 0 }}>Configurações do evento</h2>
          <form onSubmit={handleSave}>
            <div className="field">
              <label htmlFor="detail-name">Nome do evento</label>
              <input
                id="detail-name"
                className="input"
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="detail-status">Status</label>
              <select
                id="detail-status"
                className="select"
                value={status}
                onChange={(e) => setStatus(e.target.value as EventStatus)}
              >
                {EVENT_STATUSES.map((item) => (
                  <option key={item} value={item}>
                    {STATUS_LABELS[item]}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="detail-theme">Tema</label>
              <select
                id="detail-theme"
                className="select"
                value={theme}
                onChange={(e) => setTheme(e.target.value as EventTheme)}
              >
                {EVENT_THEMES.map((item) => (
                  <option key={item} value={item}>
                    {THEME_LABELS[item]}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="detail-retention">Retenção das selfies (dias)</label>
              <input
                id="detail-retention"
                className="input"
                type="number"
                min={1}
                max={90}
                value={retentionDays}
                onChange={(e) => setRetentionDays(Number(e.target.value) || 7)}
              />
            </div>

            <label className="checkbox-row" htmlFor="detail-print">
              <input
                id="detail-print"
                type="checkbox"
                checked={printEnabled}
                onChange={(e) => setPrintEnabled(e.target.checked)}
              />
              <span>Impressão automática habilitada</span>
            </label>

            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Salvando...' : 'Salvar alterações'}
              </button>
              <button type="button" className="btn btn-danger" onClick={handleDelete}>
                Excluir evento
              </button>
            </div>
          </form>
        </section>
      </div>
    </main>
  );
}
