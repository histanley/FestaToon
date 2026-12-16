'use client';

import { use, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import type { WallEvent, WallMuralItem, WallStateResponse } from '@festatoon/shared';
import { WallRevealStage } from '../../../components/WallRevealStage';
import {
  ApiClientError,
  getApiBaseUrl,
  getWallState,
  pairWallDevice,
} from '../../../lib/api-client';

export default function LiveWallPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const router = useRouter();
  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [wallState, setWallState] = useState<WallStateResponse | null>(null);
  const [muralItems, setMuralItems] = useState<WallMuralItem[]>([]);
  const [revealQueue, setRevealQueue] = useState<WallMuralItem[]>([]);
  const [activeReveal, setActiveReveal] = useState<WallMuralItem | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connectionState, setConnectionState] = useState<'connecting' | 'live' | 'reconnecting'>(
    'connecting',
  );
  const [pairingInput, setPairingInput] = useState(code.toUpperCase());
  const [showPairingModal, setShowPairingModal] = useState(false);

  const apiBaseUrl = getApiBaseUrl();

  const applyWallState = useCallback((state: WallStateResponse) => {
    setWallState(state);
    setMuralItems(state.items);
    setError(null);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function initPairing() {
      setLoading(true);
      try {
        const state = await pairWallDevice(code);
        if (!cancelled) {
          applyWallState(state);
          setShowPairingModal(false);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof ApiClientError
              ? err.message
              : 'Não foi possível parear este telão com a API',
          );
          setShowPairingModal(true);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void initPairing();
    return () => {
      cancelled = true;
    };
  }, [code, applyWallState]);

  // Fila FIFO: promove próximo convidado somente quando o palco estiver livre
  useEffect(() => {
    if (activeReveal || revealQueue.length === 0) {
      return;
    }
    const [nextItem, ...rest] = revealQueue;
    if (nextItem) {
      setActiveReveal(nextItem);
      setRevealQueue(rest);
    }
  }, [activeReveal, revealQueue]);

  // Desenha o QR Code de entrada do evento quando o telão estiver ocioso
  useEffect(() => {
    if (!wallState || activeReveal || !qrCanvasRef.current) {
      return;
    }
    const guestEntryUrl = `${window.location.origin}/g/${wallState.event.shortCode}`;
    void QRCode.toCanvas(qrCanvasRef.current, guestEntryUrl, {
      width: 260,
      margin: 2,
      color: {
        dark: '#0b0f19',
        light: '#ffffff',
      },
    });
  }, [wallState, activeReveal]);

  // Conexão SSE com reconexão automática exponencial e ressincronização do mural
  useEffect(() => {
    if (!wallState) {
      return;
    }

    const streamUrl = `${apiBaseUrl}${wallState.streamPath}`;
    let closed = false;
    let source: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let retryAttempt = 0;

    const handleWallEvent = (parsed: WallEvent) => {
      if (parsed.type === 'job.ready') {
        const nextItem: WallMuralItem = {
          jobId: parsed.jobId,
          guestName: parsed.guestName,
          guestMessage: parsed.guestMessage ?? null,
          lineArtUrl: parsed.lineArtUrl,
          colorUrl: parsed.colorUrl,
          deliveryUrl: parsed.deliveryUrl,
          wallPosition: 0,
          readyAt: new Date(parsed.timestamp),
        };
        setRevealQueue((prev) => {
          if (
            prev.some((item) => item.jobId === nextItem.jobId) ||
            activeReveal?.jobId === nextItem.jobId
          ) {
            return prev;
          }
          return [...prev, nextItem];
        });
      } else if (parsed.type === 'wall.item_removed') {
        setMuralItems((prev) => prev.filter((item) => item.jobId !== parsed.jobId));
        setRevealQueue((prev) => prev.filter((item) => item.jobId !== parsed.jobId));
      } else if (parsed.type === 'wall.order_updated') {
        setMuralItems((prev) => {
          const byId = new Map(prev.map((item) => [item.jobId, item]));
          const reordered: WallMuralItem[] = [];
          for (const id of parsed.orderedJobIds) {
            const match = byId.get(id);
            if (match) {
              reordered.push(match);
            }
          }
          return reordered;
        });
      }
    };

    const connect = () => {
      if (closed) {
        return;
      }
      setConnectionState(retryAttempt === 0 ? 'connecting' : 'reconnecting');

      source = new EventSource(streamUrl);
      source.onopen = () => {
        const wasReconnecting = retryAttempt > 0;
        retryAttempt = 0;
        setConnectionState('live');
        if (wasReconnecting) {
          void getWallState(code)
            .then((freshState) => {
              if (!closed) {
                setMuralItems(freshState.items);
              }
            })
            .catch(() => undefined);
        }
      };

      const bindType = (eventType: WallEvent['type']) => {
        source?.addEventListener(eventType, (msg) => {
          try {
            const parsed = JSON.parse((msg as MessageEvent<string>).data) as WallEvent;
            handleWallEvent(parsed);
          } catch {
            // Ignora payload inválido
          }
        });
      };

      bindType('wall.heartbeat');
      bindType('job.ready');
      bindType('wall.item_removed');
      bindType('wall.order_updated');

      source.onerror = () => {
        source?.close();
        if (closed) {
          return;
        }
        setConnectionState('reconnecting');
        const delayMs = Math.min(15_000, 1000 * Math.pow(2, retryAttempt));
        retryAttempt += 1;
        retryTimer = setTimeout(connect, delayMs);
      };
    };

    connect();

    return () => {
      closed = true;
      if (retryTimer) {
        clearTimeout(retryTimer);
      }
      source?.close();
    };
  }, [wallState, apiBaseUrl, code, activeReveal?.jobId]);

  const handleRevealComplete = useCallback((finished: WallMuralItem) => {
    setMuralItems((prev) => {
      if (prev.some((item) => item.jobId === finished.jobId)) {
        return prev;
      }
      return [finished, ...prev];
    });
    setActiveReveal(null);
  }, []);

  function handlePairSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cleaned = pairingInput.trim().toUpperCase();
    if (cleaned.length < 6) {
      return;
    }
    router.push(`/wall/${encodeURIComponent(cleaned)}`);
  }

  function handleToggleFullscreen() {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen().catch(() => undefined);
    } else {
      void document.exitFullscreen().catch(() => undefined);
    }
  }

  if (loading) {
    return (
      <main className="wall-screen">
        <div className="wall-idle-card">
          <span className="badge">FestaToon Telão</span>
          <h1>Pareando telão ({code.toUpperCase()})...</h1>
        </div>
      </main>
    );
  }

  if (!wallState || showPairingModal) {
    return (
      <main className="wall-screen">
        <section className="wall-idle-card" style={{ maxWidth: '460px' }}>
          <span className="badge">Pareamento do Telão</span>
          <h1 style={{ marginTop: '0.75rem' }}>Conectar TV ao Evento</h1>
          <p style={{ color: 'var(--muted)' }}>
            Informe o código de 8 caracteres gerado no painel do operador para parear esta tela.
          </p>
          {error && <div className="alert-error">{error}</div>}
          <form onSubmit={handlePairSubmit}>
            <div className="field">
              <label htmlFor="wall-pair-code">Código de pareamento</label>
              <input
                id="wall-pair-code"
                className="input"
                type="text"
                required
                minLength={6}
                maxLength={16}
                value={pairingInput}
                onChange={(e) => setPairingInput(e.target.value.toUpperCase())}
                placeholder="Ex.: AB12CD34"
                style={{ textTransform: 'uppercase', letterSpacing: '0.15em', fontWeight: 700 }}
              />
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
              Parear e abrir telão
            </button>
          </form>
        </section>
      </main>
    );
  }

  return (
    <main className="wall-screen">
      {/* Mural de caricaturas já reveladas ao fundo */}
      <div className="wall-mural-grid" aria-label="Mural de caricaturas do evento">
        {muralItems.map((item) => (
          <figure key={item.jobId} className="wall-mural-tile">
            <img
              src={`${apiBaseUrl}${item.colorUrl}`}
              alt={`Caricatura de ${item.guestName}`}
              className="wall-mural-img"
            />
            <figcaption className="wall-mural-caption">
              <strong>{item.guestName}</strong>
              {item.guestMessage && <span>{item.guestMessage}</span>}
            </figcaption>
          </figure>
        ))}
      </div>

      {/* Barra discreta de status e controles de TV */}
      <div className="wall-hud-bar">
        <span className="wall-status-chip">
          <span
            className="wall-status-dot"
            style={{
              background:
                connectionState === 'live'
                  ? 'var(--success)'
                  : connectionState === 'reconnecting'
                    ? '#f59e0b'
                    : 'var(--muted)',
            }}
          />
          {connectionState === 'live'
            ? 'Ao vivo'
            : connectionState === 'reconnecting'
              ? 'Reconectando SSE...'
              : 'Conectando...'}
          {wallState.device ? ` • ${wallState.device.name}` : ''}
        </span>

        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }}
            onClick={() => setShowPairingModal(true)}
          >
            Trocar código
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }}
            onClick={handleToggleFullscreen}
          >
            Tela cheia
          </button>
        </div>
      </div>

      {/* Modo Ocioso: QR Code de entrada do evento em destaque */}
      {!activeReveal && (
        <section className="wall-idle-overlay">
          <div className="wall-idle-card">
            <span className="badge">Aponte a câmera e faça sua caricatura!</span>
            <h1 className="wall-event-title">{wallState.event.name}</h1>

            <div className="wall-qr-frame">
              <canvas
                ref={qrCanvasRef}
                aria-label={`QR Code para participar do evento ${wallState.event.name}`}
              />
            </div>

            <div className="code-pill">{wallState.event.shortCode}</div>
            <p className="wall-idle-hint">
              {muralItems.length === 0
                ? 'Seja o primeiro convidado a aparecer aqui ao vivo!'
                : `${muralItems.length} ${muralItems.length === 1 ? 'caricatura no mural' : 'caricaturas no mural'}${revealQueue.length > 0 ? ` • ${revealQueue.length} na fila` : ''}`}
            </p>
          </div>
        </section>
      )}

      {/* Modo Reveal: um convidado por vez com line art -> cor em canvas */}
      {activeReveal && (
        <WallRevealStage
          item={activeReveal}
          apiBaseUrl={apiBaseUrl}
          onComplete={handleRevealComplete}
        />
      )}
    </main>
  );
}
