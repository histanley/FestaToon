'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  EVENT_THEMES,
  type CreditSummaryResponse,
  type Event,
  type EventTheme,
} from '@festatoon/shared';
import {
  ApiClientError,
  createEvent,
  getBillingSummary,
  getCurrentOwner,
  listEvents,
  loadStoredSession,
  logoutOwner,
} from '../../lib/api-client';

const THEME_LABELS: Record<EventTheme, string> = {
  'classic-toon': 'Toon Clássico',
  'comic-bold': 'HQ Vibrante',
  'watercolor-party': 'Aquarela Festa',
  'neon-night': 'Neon Balada',
};

export default function DashboardPage() {
  const router = useRouter();
  const [ownerName, setOwnerName] = useState<string>('');
  const [events, setEvents] = useState<Event[]>([]);
  const [billing, setBilling] = useState<CreditSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [theme, setTheme] = useState<EventTheme>('classic-toon');
  const [retentionDays, setRetentionDays] = useState(7);
  const [printEnabled, setPrintEnabled] = useState(false);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const session = loadStoredSession();
    if (!session) {
      router.replace('/login');
      return;
    }

    let cancelled = false;
    async function loadData() {
      try {
        const [owner, ownerEvents, billingSummary] = await Promise.all([
          getCurrentOwner(),
          listEvents(),
          getBillingSummary(),
        ]);
        if (!cancelled) {
          setOwnerName(owner.name);
          setEvents(ownerEvents);
          setBilling(billingSummary);
        }
      } catch (err) {
        if (!cancelled) {
          if (err instanceof ApiClientError && err.statusCode === 401) {
            router.replace('/login');
            return;
          }
          setError(err instanceof Error ? err.message : 'Falha ao carregar seus eventos');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadData();
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function handleCreateEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setCreating(true);

    try {
      const created = await createEvent({
        name,
        theme,
        retentionDays,
        printEnabled,
        status: 'live',
      });
      setEvents((prev) => [created, ...prev]);
      setName('');
      setPrintEnabled(false);
      router.push(`/dashboard/events/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível criar o evento');
    } finally {
      setCreating(false);
    }
  }

  async function handleLogout() {
    await logoutOwner();
    router.push('/login');
  }

  if (loading) {
    return (
      <main className="container">
        <p style={{ color: 'var(--muted)' }}>Carregando painel do operador...</p>
      </main>
    );
  }

  return (
    <main className="container">
      <header className="header-bar">
        <div>
          <span className="badge">Painel do Operador</span>
          <h1 style={{ margin: '0.5rem 0 0.2rem' }}>Meus Eventos</h1>
          <p style={{ color: 'var(--muted)', margin: 0 }}>
            Conectado como <strong>{ownerName}</strong>
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
          {billing && (
            <Link href="/dashboard/credits" className="btn btn-secondary">
              Saldo: {billing.balance} {billing.isDemoMode ? '• DEMO' : ''}
            </Link>
          )}
          <Link href="/dashboard/credits" className="btn btn-primary">
            Créditos e Pacotes
          </Link>
          <Link href="/" className="btn btn-secondary">
            Início
          </Link>
          <button type="button" className="btn btn-secondary" onClick={handleLogout}>
            Sair
          </button>
        </div>
      </header>

      {error && <div className="alert-error">{error}</div>}

      <section className="card" style={{ marginBottom: '1.75rem' }}>
        <h2 style={{ marginTop: 0 }}>Criar novo evento</h2>
        <form onSubmit={handleCreateEvent}>
          <div className="grid">
            <div className="field">
              <label htmlFor="event-name">Nome do evento</label>
              <input
                id="event-name"
                className="input"
                type="text"
                required
                minLength={2}
                placeholder="Ex.: Casamento Marina & Pedro"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="event-theme">Tema visual</label>
              <select
                id="event-theme"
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
              <label htmlFor="event-retention">Retenção LGPD (dias)</label>
              <input
                id="event-retention"
                className="input"
                type="number"
                min={1}
                max={90}
                value={retentionDays}
                onChange={(e) => setRetentionDays(Number(e.target.value) || 7)}
              />
            </div>
          </div>

          <label className="checkbox-row" htmlFor="event-print">
            <input
              id="event-print"
              type="checkbox"
              checked={printEnabled}
              onChange={(e) => setPrintEnabled(e.target.checked)}
            />
            <span>Habilitar impressão automática ao concluir caricatura</span>
          </label>

          <button type="submit" className="btn btn-primary" disabled={creating}>
            {creating ? 'Criando evento...' : 'Criar evento e gerar QR Code'}
          </button>
        </form>
      </section>

      <section>
        <h2>Eventos cadastrados ({events.length})</h2>
        {events.length === 0 ? (
          <div className="card">
            <p style={{ color: 'var(--muted)', margin: 0 }}>
              Você ainda não criou nenhum evento. Use o formulário acima para gerar o primeiro código
              e QR Code.
            </p>
          </div>
        ) : (
          <div className="grid">
            {events.map((item) => (
              <Link key={item.id} href={`/dashboard/events/${item.id}`} className="card">
                <span className="badge">{item.shortCode}</span>
                <h3 style={{ marginBottom: '0.4rem' }}>{item.name}</h3>
                <p style={{ color: 'var(--muted)', margin: '0.25rem 0', fontSize: '0.9rem' }}>
                  Tema: {THEME_LABELS[item.theme]} • Retenção: {item.retentionDays} dias
                </p>
                <p style={{ color: 'var(--muted)', margin: '0.25rem 0 0', fontSize: '0.9rem' }}>
                  Impressão: {item.printEnabled ? 'Ativa' : 'Desativada'} • Status: {item.status}
                </p>
              </Link>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
