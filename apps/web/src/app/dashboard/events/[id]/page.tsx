'use client';

import { use, useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import {
  EVENT_STATUSES,
  EVENT_THEMES,
  type Event,
  type EventGalleryItem,
  type EventStatus,
  type EventTheme,
  type WallDevice,
  type WallMuralItem,
} from '@festatoon/shared';
import {
  ApiClientError,
  createWallDevice,
  deleteEvent,
  deleteWallDevice,
  downloadEventGalleryZip,
  downloadEventMuralPng,
  getApiBaseUrl,
  getEvent,
  listEventGallery,
  listEventWallItems,
  listWallDevices,
  loadStoredSession,
  purgeEventData,
  updateEvent,
  updateEventWallItem,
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

  const [wallDevices, setWallDevices] = useState<WallDevice[]>([]);
  const [newDeviceName, setNewDeviceName] = useState('');
  const [creatingDevice, setCreatingDevice] = useState(false);
  const [muralItems, setMuralItems] = useState<WallMuralItem[]>([]);
  const [galleryItems, setGalleryItems] = useState<EventGalleryItem[]>([]);
  const [consentsCount, setConsentsCount] = useState(0);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [exportingZip, setExportingZip] = useState(false);
  const [exportingMural, setExportingMural] = useState(false);
  const [purgingEvent, setPurgingEvent] = useState(false);

  useEffect(() => {
    const session = loadStoredSession();
    if (!session) {
      router.replace('/login');
      return;
    }

    let cancelled = false;
    async function load() {
      try {
        const [fetched, devices, items, gallery] = await Promise.all([
          getEvent(id),
          listWallDevices(id),
          listEventWallItems(id),
          listEventGallery(id),
        ]);
        if (!cancelled) {
          setEventData(fetched);
          setName(fetched.name);
          setTheme(fetched.theme);
          setStatus(fetched.status);
          setRetentionDays(fetched.retentionDays);
          setPrintEnabled(fetched.printEnabled);
          setGuestUrl(`${window.location.origin}/g/${fetched.shortCode}`);
          setWallDevices(devices);
          setMuralItems(items);
          setGalleryItems(gallery.items);
          setConsentsCount(gallery.consentsCount);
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
    if (
      !window.confirm(
        'Tem certeza que deseja excluir este evento? Todos os arquivos do storage, caricaturas e dados pessoais serão removidos permanentemente.',
      )
    ) {
      return;
    }

    try {
      await deleteEvent(id);
      router.push('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível excluir o evento');
    }
  }

  function triggerBlobDownload(blob: Blob, filename: string) {
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(objectUrl);
  }

  async function handleRefreshGallery() {
    try {
      const gallery = await listEventGallery(id);
      setGalleryItems(gallery.items);
      setConsentsCount(gallery.consentsCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar galeria do evento');
    }
  }

  async function handleDownloadZip() {
    if (!eventData) {
      return;
    }
    setError(null);
    setFeedback(null);
    setExportingZip(true);
    try {
      const blob = await downloadEventGalleryZip(id);
      triggerBlobDownload(blob, `festatoon-${eventData.shortCode}-galeria.zip`);
      setFeedback('Download em lote (.zip) iniciado com sucesso!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar arquivo .zip do evento');
    } finally {
      setExportingZip(false);
    }
  }

  async function handleDownloadMuralPng() {
    if (!eventData) {
      return;
    }
    setError(null);
    setFeedback(null);
    setExportingMural(true);
    try {
      const blob = await downloadEventMuralPng(id);
      triggerBlobDownload(blob, `festatoon-${eventData.shortCode}-mural.png`);
      setFeedback('Mural em alta resolução (PNG) gerado com sucesso!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar o mural PNG do evento');
    } finally {
      setExportingMural(false);
    }
  }

  async function handlePurgeEvent() {
    if (
      !window.confirm(
        'Ação irreversível (LGPD): apagar todas as selfies, caricaturas do storage, consentimentos e dados pessoais deste evento?',
      )
    ) {
      return;
    }

    setError(null);
    setFeedback(null);
    setPurgingEvent(true);
    try {
      const result = await purgeEventData(id);
      setStatus('archived');
      setEventData((prev) => (prev ? { ...prev, status: 'archived' } : prev));
      setMuralItems([]);
      setGalleryItems([]);
      setConsentsCount(0);
      setFeedback(
        `Expurgo concluído: ${result.deletedStorageKeys} arquivo(s) removido(s) do storage, ${result.removedJobs} pedido(s) e ${result.removedConsents} registro(s) de consentimento apagados.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao apagar os dados do evento');
    } finally {
      setPurgingEvent(false);
    }
  }

  async function handleCreateWallDevice(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setCreatingDevice(true);
    try {
      const created = await createWallDevice(id, newDeviceName);
      setWallDevices((prev) => [created, ...prev]);
      setNewDeviceName('');
      setFeedback(`Telão "${created.name}" criado com código ${created.deviceCode}!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar dispositivo de telão');
    } finally {
      setCreatingDevice(false);
    }
  }

  async function handleDeleteWallDevice(deviceId: string) {
    try {
      await deleteWallDevice(id, deviceId);
      setWallDevices((prev) => prev.filter((item) => item.id !== deviceId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover dispositivo de telão');
    }
  }

  async function handleRefreshMural() {
    try {
      const items = await listEventWallItems(id);
      setMuralItems(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar itens do mural');
    }
  }

  async function handleMuralMove(jobId: string, direction: 'up' | 'down' | 'top') {
    setBusyJobId(jobId);
    setError(null);
    try {
      const items = await updateEventWallItem(id, jobId, { action: 'move', direction });
      setMuralItems(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao mover caricatura no mural');
    } finally {
      setBusyJobId(null);
    }
  }

  async function handleMuralRemove(jobId: string) {
    setBusyJobId(jobId);
    setError(null);
    try {
      const items = await updateEventWallItem(id, jobId, { action: 'remove' });
      setMuralItems(items);
      setFeedback('Caricatura removida do telão (a entrega digital do convidado continua ativa).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover caricatura do mural');
    } finally {
      setBusyJobId(null);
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
          <Link href={`/g/${eventData.shortCode}`} className="btn btn-secondary">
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

      <div className="grid" style={{ alignItems: 'start', marginTop: '1.25rem' }}>
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Telões pareados (código de 8 caracteres)</h2>
          <p style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>
            Gere um código exclusivo para cada TV ou telão e abra <code>/wall/CODIGO</code> na tela
            em modo tela cheia.
          </p>

          <form
            onSubmit={handleCreateWallDevice}
            style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}
          >
            <input
              className="input"
              style={{ flex: 1, minWidth: '180px' }}
              type="text"
              required
              minLength={2}
              placeholder="Ex.: TV Vertical Entrada"
              value={newDeviceName}
              onChange={(e) => setNewDeviceName(e.target.value)}
            />
            <button type="submit" className="btn btn-primary" disabled={creatingDevice}>
              {creatingDevice ? 'Gerando...' : 'Gerar telão'}
            </button>
          </form>

          {wallDevices.length === 0 ? (
            <p style={{ color: 'var(--muted)', margin: 0, fontSize: '0.9rem' }}>
              Nenhum telão cadastrado ainda. Você também pode abrir o preview direto com o código do
              evento ({eventData.shortCode}).
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              {wallDevices.map((device) => (
                <div
                  key={device.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.75rem',
                    flexWrap: 'wrap',
                    padding: '0.75rem',
                    borderRadius: '10px',
                    background: 'var(--bg)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div>
                    <strong>{device.name}</strong>
                    <div style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>
                      Código: <code>{device.deviceCode}</code> • Status:{' '}
                      {device.status === 'online' ? 'Online' : 'Offline'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '0.4rem 0.65rem', fontSize: '0.82rem' }}
                      onClick={() => handleCopy(device.deviceCode, 'Código do telão')}
                    >
                      Copiar
                    </button>
                    <Link
                      href={`/wall/${device.deviceCode}`}
                      className="btn btn-primary"
                      style={{ padding: '0.4rem 0.65rem', fontSize: '0.82rem' }}
                    >
                      Abrir TV
                    </Link>
                    <button
                      type="button"
                      className="btn btn-danger"
                      style={{ padding: '0.4rem 0.65rem', fontSize: '0.82rem' }}
                      onClick={() => void handleDeleteWallDevice(device.id)}
                    >
                      Excluir
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card">
          <div className="header-bar" style={{ marginBottom: '0.75rem' }}>
            <h2 style={{ margin: 0 }}>Mural ao vivo ({muralItems.length})</h2>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '0.4rem 0.75rem', fontSize: '0.85rem' }}
              onClick={() => void handleRefreshMural()}
            >
              Atualizar mural
            </button>
          </div>
          <p style={{ color: 'var(--muted)', fontSize: '0.9rem', marginTop: 0 }}>
            Controles em um toque para reordenar ou remover caricaturas do telão instantaneamente.
          </p>

          {muralItems.length === 0 ? (
            <p style={{ color: 'var(--muted)', margin: 0, fontSize: '0.9rem' }}>
              Nenhuma caricatura visível no mural ainda.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              {muralItems.map((item, idx) => (
                <div
                  key={item.jobId}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.75rem',
                    padding: '0.65rem',
                    borderRadius: '10px',
                    background: 'var(--bg)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', minWidth: 0 }}>
                    <img
                      src={`${getApiBaseUrl()}${item.colorUrl}`}
                      alt={item.guestName}
                      style={{
                        width: '48px',
                        height: '60px',
                        objectFit: 'cover',
                        borderRadius: '8px',
                        flexShrink: 0,
                      }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ display: 'block' }}>
                        #{idx + 1} {item.guestName}
                      </strong>
                      {item.guestMessage && (
                        <span
                          style={{
                            color: 'var(--muted)',
                            fontSize: '0.82rem',
                            display: 'block',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {item.guestMessage}
                        </span>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '0.35rem', flexShrink: 0 }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '0.35rem 0.55rem', fontSize: '0.8rem' }}
                      disabled={busyJobId === item.jobId || idx === 0}
                      onClick={() => void handleMuralMove(item.jobId, 'top')}
                      title="Mover para o topo"
                    >
                      Topo
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '0.35rem 0.55rem', fontSize: '0.8rem' }}
                      disabled={busyJobId === item.jobId || idx === 0}
                      onClick={() => void handleMuralMove(item.jobId, 'up')}
                      title="Subir uma posição"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '0.35rem 0.55rem', fontSize: '0.8rem' }}
                      disabled={busyJobId === item.jobId || idx === muralItems.length - 1}
                      onClick={() => void handleMuralMove(item.jobId, 'down')}
                      title="Descer uma posição"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      style={{ padding: '0.35rem 0.55rem', fontSize: '0.8rem' }}
                      disabled={busyJobId === item.jobId}
                      onClick={() => void handleMuralRemove(item.jobId)}
                      title="Remover do telão"
                    >
                      Remover
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="card" style={{ marginTop: '1.25rem' }}>
        <div className="header-bar" style={{ marginBottom: '0.75rem' }}>
          <div>
            <h2 style={{ margin: 0 }}>Galeria &amp; Pós-Evento (LGPD)</h2>
            <p style={{ color: 'var(--muted)', fontSize: '0.88rem', margin: '0.25rem 0 0' }}>
              {galleryItems.length} pedido(s) • {consentsCount} registro(s) de consentimento LGPD
              armazenado(s)
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void handleRefreshGallery()}
            >
              Atualizar galeria
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={exportingZip || galleryItems.length === 0}
              onClick={() => void handleDownloadZip()}
            >
              {exportingZip ? 'Gerando .zip...' : 'Baixar todas (.zip)'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={exportingMural}
              onClick={() => void handleDownloadMuralPng()}
            >
              {exportingMural ? 'Gerando mural...' : 'Baixar Mural PNG (Alta Res.)'}
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={purgingEvent}
              onClick={() => void handlePurgeEvent()}
            >
              {purgingEvent ? 'Apagando...' : 'Apagar tudo do evento'}
            </button>
          </div>
        </div>

        {galleryItems.length === 0 ? (
          <p style={{ color: 'var(--muted)', margin: 0, fontSize: '0.9rem' }}>
            Nenhuma caricatura registrada neste evento ainda.
          </p>
        ) : (
          <div className="grid" style={{ marginTop: '1rem' }}>
            {galleryItems.map((item) => (
              <div
                key={item.jobId}
                style={{
                  padding: '0.85rem',
                  borderRadius: '12px',
                  background: 'var(--bg)',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.6rem',
                }}
              >
                {item.colorUrl ? (
                  <img
                    src={`${getApiBaseUrl()}${item.colorUrl}`}
                    alt={`Caricatura de ${item.guestName}`}
                    style={{
                      width: '100%',
                      aspectRatio: '4 / 5',
                      objectFit: 'cover',
                      borderRadius: '10px',
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: '100%',
                      aspectRatio: '4 / 5',
                      borderRadius: '10px',
                      border: '1px dashed var(--border)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--muted)',
                      fontSize: '0.85rem',
                    }}
                  >
                    {item.assetsPurgedAt ? 'Arquivos expurgados (LGPD)' : `Status: ${item.status}`}
                  </div>
                )}

                <div>
                  <strong>{item.guestName}</strong>
                  {item.guestMessage && (
                    <p style={{ color: 'var(--muted)', fontSize: '0.84rem', margin: '0.2rem 0' }}>
                      &ldquo;{item.guestMessage}&rdquo;
                    </p>
                  )}
                  <p style={{ color: 'var(--muted)', fontSize: '0.78rem', margin: '0.25rem 0 0' }}>
                    LGPD {item.consentVersion} •{' '}
                    {new Date(item.consentAcceptedAt).toLocaleString('pt-BR')}
                  </p>
                </div>

                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <Link
                    href={item.deliveryUrl}
                    className="btn btn-secondary"
                    style={{ padding: '0.35rem 0.65rem', fontSize: '0.82rem' }}
                  >
                    Abrir página do convidado
                  </Link>
                  {item.colorUrl && (
                    <a
                      href={`${getApiBaseUrl()}${item.colorUrl}?download=1`}
                      download={`festatoon-${item.deliveryToken}.png`}
                      className="btn btn-primary"
                      style={{ padding: '0.35rem 0.65rem', fontSize: '0.82rem' }}
                    >
                      Baixar PNG
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
