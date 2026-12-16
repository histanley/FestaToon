'use client';

import { use, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  type AllowedUploadMimeType,
  type PublicEventInfo,
} from '@festatoon/shared';
import { ApiClientError, getGuestEvent, submitGuestSelfie } from '../../../lib/api-client';

function resolveMimeType(rawType: string): AllowedUploadMimeType | null {
  return (ALLOWED_UPLOAD_MIME_TYPES as readonly string[]).includes(rawType)
    ? (rawType as AllowedUploadMimeType)
    : null;
}

export default function GuestBoothPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const router = useRouter();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [eventInfo, setEventInfo] = useState<PublicEventInfo | null>(null);
  const [loadingEvent, setLoadingEvent] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [step, setStep] = useState<'welcome' | 'capture' | 'details'>('welcome');
  const [consentAccepted, setConsentAccepted] = useState(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [selfieBlob, setSelfieBlob] = useState<Blob | null>(null);
  const [selfieMimeType, setSelfieMimeType] = useState<AllowedUploadMimeType>('image/jpeg');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [guestName, setGuestName] = useState('');
  const [guestMessage, setGuestMessage] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [copies, setCopies] = useState(1);
  const [submitting, setSubmitting] = useState(false);

  function stopCameraStream() {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraActive(false);
  }

  useEffect(() => {
    let cancelled = false;
    async function loadEvent() {
      try {
        const info = await getGuestEvent(code);
        if (!cancelled) {
          setEventInfo(info);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof ApiClientError
              ? err.message
              : 'Não foi possível carregar os dados deste evento',
          );
        }
      } finally {
        if (!cancelled) {
          setLoadingEvent(false);
        }
      }
    }

    void loadEvent();
    return () => {
      cancelled = true;
      stopCameraStream();
    };
  }, [code]);

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  async function startFrontCamera() {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Câmera ao vivo indisponível neste navegador. Use a opção de escolher foto.');
      return;
    }

    try {
      stopCameraStream();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 1280 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => undefined);
        }
      });
    } catch {
      setCameraError(
        'Não foi possível acessar sua câmera frontal. Você pode escolher ou tirar uma foto pela galeria abaixo.',
      );
    }
  }

  function handleEnterCaptureStep() {
    if (!consentAccepted) {
      setError('Você precisa aceitar o termo LGPD antes de tirar sua selfie');
      return;
    }
    setError(null);
    setStep('capture');
    void startFrontCamera();
  }

  function setSelectedPhoto(blob: Blob, mimeType: AllowedUploadMimeType) {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelfieBlob(blob);
    setSelfieMimeType(mimeType);
    setPreviewUrl(URL.createObjectURL(blob));
    stopCameraStream();
    setStep('details');
  }

  function handleTakeSnapshot() {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setCameraError('A câmera ainda está carregando. Aguarde um instante e tente novamente.');
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    // Desespelha a imagem capturada para ficar natural para a IA
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (blob) {
          setSelectedPhoto(blob, 'image/jpeg');
        }
      },
      'image/jpeg',
      0.92,
    );
  }

  function handleFileFallback(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !eventInfo) {
      return;
    }

    const mime = resolveMimeType(file.type);
    if (!mime) {
      setError('Escolha uma imagem JPEG, PNG ou WebP');
      return;
    }

    if (file.size > eventInfo.maxUploadBytes) {
      const maxMb = Math.round((eventInfo.maxUploadBytes / (1024 * 1024)) * 10) / 10;
      setError(`A foto selecionada ultrapassa o limite de ${maxMb} MB`);
      return;
    }

    setError(null);
    setSelectedPhoto(file, mime);
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!eventInfo || !selfieBlob) {
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      const result = await submitGuestSelfie({
        code: eventInfo.shortCode,
        file: selfieBlob,
        contentType: selfieMimeType,
        guestName,
        guestMessage: guestMessage.trim() || undefined,
        guestEmail: guestEmail.trim() || undefined,
        copies: eventInfo.printEnabled ? copies : 1,
        consentAccepted: true,
        consentVersion: eventInfo.consentVersion,
      });

      router.push(result.trackingUrl);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Não foi possível enviar sua selfie. Tente novamente',
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loadingEvent) {
    return (
      <main className="container" style={{ maxWidth: '480px' }}>
        <p style={{ color: 'var(--muted)' }}>Carregando cabine FestaToon...</p>
      </main>
    );
  }

  if (!eventInfo) {
    return (
      <main className="container" style={{ maxWidth: '480px' }}>
        <section className="card">
          <span className="badge">FestaToon</span>
          <h1 style={{ marginTop: '0.75rem' }}>Evento indisponível</h1>
          <div className="alert-error">{error ?? 'Evento não encontrado'}</div>
        </section>
      </main>
    );
  }

  return (
    <main className="container" style={{ maxWidth: '480px', paddingTop: '1.25rem' }}>
      <header style={{ textAlign: 'center', marginBottom: '1rem' }}>
        <span className="badge">{eventInfo.shortCode}</span>
        <h1 style={{ margin: '0.5rem 0 0.25rem', fontSize: '1.5rem' }}>{eventInfo.name}</h1>
        <p style={{ color: 'var(--muted)', margin: 0, fontSize: '0.92rem' }}>
          Sua selfie vira caricatura ao vivo no telão!
        </p>
      </header>

      {error && <div className="alert-error">{error}</div>}

      {step === 'welcome' && (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Bem-vindo(a)!</h2>
          <p style={{ color: 'var(--muted)', lineHeight: 1.55 }}>
            Em poucos segundos você tira uma selfie, escreve um recado e acompanha sua caricatura
            sendo desenhada ao vivo no telão da festa.
          </p>

          <div
            style={{
              background: 'var(--bg)',
              border: '1px solid var(--border)',
              borderRadius: '10px',
              padding: '0.9rem',
              marginBottom: '1rem',
              fontSize: '0.88rem',
              color: 'var(--muted)',
              lineHeight: 1.5,
            }}
          >
            <strong style={{ color: 'var(--text)' }}>
              Termo de Consentimento LGPD ({eventInfo.consentVersion})
            </strong>
            <p style={{ margin: '0.4rem 0 0' }}>
              Ao continuar, você autoriza o uso temporário da sua selfie exclusivamente para gerar
              sua caricatura com IA, exibi-la no telão deste evento e disponibilizar o download
              digital. Removemos metadados de localização (EXIF/GPS) antes de armazenar e excluímos
              a foto original automaticamente após o evento. Consulte nossa{' '}
              <Link
                href="/privacidade"
                style={{ color: 'var(--accent)', textDecoration: 'underline' }}
              >
                Política de Privacidade
              </Link>{' '}
              e os{' '}
              <Link href="/termos" style={{ color: 'var(--accent)', textDecoration: 'underline' }}>
                Termos de Uso
              </Link>
              .
            </p>
          </div>

          <label className="checkbox-row" htmlFor="lgpd-consent">
            <input
              id="lgpd-consent"
              type="checkbox"
              checked={consentAccepted}
              onChange={(e) => setConsentAccepted(e.target.checked)}
            />
            <span>Li e aceito o termo de uso da imagem (LGPD)</span>
          </label>

          <button
            type="button"
            className="btn btn-primary"
            style={{ width: '100%' }}
            disabled={!consentAccepted}
            onClick={handleEnterCaptureStep}
          >
            Continuar para tirar selfie
          </button>
        </section>
      )}

      {step === 'capture' && (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Tire sua selfie</h2>

          {cameraError && <div className="alert-error">{cameraError}</div>}

          {cameraActive && (
            <div style={{ marginBottom: '1rem' }}>
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                style={{
                  width: '100%',
                  borderRadius: '12px',
                  background: '#000',
                  transform: 'scaleX(-1)',
                  aspectRatio: '3 / 4',
                  objectFit: 'cover',
                }}
              />
              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%', marginTop: '0.75rem' }}
                onClick={handleTakeSnapshot}
              >
                Capturar selfie agora
              </button>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="user"
            style={{ display: 'none' }}
            onChange={handleFileFallback}
          />

          <button
            type="button"
            className="btn btn-secondary"
            style={{ width: '100%' }}
            onClick={() => fileInputRef.current?.click()}
          >
            Escolher foto da galeria ou câmera nativa
          </button>
        </section>
      )}

      {step === 'details' && (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Seus dados para o telão</h2>

          {previewUrl && (
            <div style={{ textAlign: 'center', marginBottom: '1rem' }}>
              <img
                src={previewUrl}
                alt="Prévia da sua selfie"
                style={{
                  width: '100%',
                  maxHeight: '280px',
                  objectFit: 'cover',
                  borderRadius: '12px',
                  border: '1px solid var(--border)',
                }}
              />
              <button
                type="button"
                className="btn btn-secondary"
                style={{ marginTop: '0.6rem', width: '100%' }}
                onClick={() => {
                  setStep('capture');
                  void startFrontCamera();
                }}
              >
                Tirar outra foto
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="guest-name">Seu nome</label>
              <input
                id="guest-name"
                className="input"
                type="text"
                required
                minLength={2}
                maxLength={60}
                placeholder="Como você quer aparecer no telão"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="guest-message">Mensagem para o telão (opcional)</label>
              <input
                id="guest-message"
                className="input"
                type="text"
                maxLength={140}
                placeholder="Ex.: Parabéns aos noivos!"
                value={guestMessage}
                onChange={(e) => setGuestMessage(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="guest-email">Seu e-mail para receber o link (opcional)</label>
              <input
                id="guest-email"
                className="input"
                type="email"
                placeholder="voce@email.com"
                value={guestEmail}
                onChange={(e) => setGuestEmail(e.target.value)}
              />
            </div>

            {eventInfo.printEnabled && (
              <div className="field">
                <label htmlFor="guest-copies">Quantidade de cópias impressas</label>
                <select
                  id="guest-copies"
                  className="select"
                  value={copies}
                  onChange={(e) => setCopies(Number(e.target.value) || 1)}
                >
                  {Array.from({ length: eventInfo.maxCopies }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n} {n === 1 ? 'cópia' : 'cópias'}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%' }}
              disabled={submitting}
            >
              {submitting ? 'Enviando selfie com segurança...' : 'Gerar minha caricatura!'}
            </button>
          </form>
        </section>
      )}
    </main>
  );
}
