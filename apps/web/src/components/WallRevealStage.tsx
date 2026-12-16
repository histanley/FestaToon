'use client';

import { useEffect, useRef, useState } from 'react';
import type { WallMuralItem } from '@festatoon/shared';

export interface WallRevealStageProps {
  item: WallMuralItem;
  apiBaseUrl: string;
  onComplete: (item: WallMuralItem) => void;
}

type RevealPhase = 'lineart' | 'color';

const LINE_ART_DURATION_MS = 3200;
const COLOR_FADE_DURATION_MS = 1400;
const SPOTLIGHT_HOLD_MS = 2800;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Falha ao carregar imagem: ${src}`));
    img.src = src;
  });
}

/**
 * Palco de revelação ao vivo no telão:
 * 1) Máscara/stroke reveal progressivo do traço (line art) em canvas
 * 2) Crossfade suave para a versão colorida com nome e mensagem do convidado
 */
export function WallRevealStage({ item, apiBaseUrl, onComplete }: WallRevealStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [phase, setPhase] = useState<RevealPhase>('lineart');
  const [colorOpacity, setColorOpacity] = useState(0);

  const lineArtSrc = `${apiBaseUrl}${item.lineArtUrl}`;
  const colorSrc = `${apiBaseUrl}${item.colorUrl}`;

  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    let holdTimer: ReturnType<typeof setTimeout> | undefined;

    setPhase('lineart');
    setColorOpacity(0);

    async function runAnimation() {
      const canvas = canvasRef.current;
      if (!canvas) {
        return;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return;
      }

      let lineImg: HTMLImageElement;
      let colorImg: HTMLImageElement;
      try {
        [lineImg, colorImg] = await Promise.all([loadImage(lineArtSrc), loadImage(colorSrc)]);
      } catch {
        if (!cancelled) {
          onComplete(item);
        }
        return;
      }

      if (cancelled) {
        return;
      }

      canvas.width = 800;
      canvas.height = 1000;
      const startTime = performance.now();

      const renderFrame = (now: number) => {
        if (cancelled) {
          return;
        }

        const elapsed = now - startTime;

        if (elapsed < LINE_ART_DURATION_MS) {
          const progress = Math.min(1, elapsed / LINE_ART_DURATION_MS);
          const eased = 1 - Math.pow(1 - progress, 2);

          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          // Máscara em faixas diagonais revelando o traço da line art ao vivo
          ctx.save();
          ctx.beginPath();
          const sweepX = eased * (canvas.width + canvas.height * 0.45);
          ctx.moveTo(0, 0);
          ctx.lineTo(sweepX, 0);
          ctx.lineTo(sweepX - canvas.height * 0.35, canvas.height);
          ctx.lineTo(0, canvas.height);
          ctx.closePath();
          ctx.clip();
          ctx.drawImage(lineImg, 0, 0, canvas.width, canvas.height);
          ctx.restore();

          // Linha guia luminosa simulando a caneta desenhando na tela
          ctx.save();
          ctx.strokeStyle = 'rgba(255, 107, 53, 0.85)';
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(sweepX, 0);
          ctx.lineTo(sweepX - canvas.height * 0.35, canvas.height);
          ctx.stroke();
          ctx.restore();

          rafId = requestAnimationFrame(renderFrame);
          return;
        }

        const fadeElapsed = elapsed - LINE_ART_DURATION_MS;
        const fadeProgress = Math.min(1, fadeElapsed / COLOR_FADE_DURATION_MS);
        setPhase('color');
        setColorOpacity(fadeProgress);

        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(lineImg, 0, 0, canvas.width, canvas.height);
        ctx.save();
        ctx.globalAlpha = fadeProgress;
        ctx.drawImage(colorImg, 0, 0, canvas.width, canvas.height);
        ctx.restore();

        if (fadeProgress < 1) {
          rafId = requestAnimationFrame(renderFrame);
          return;
        }

        holdTimer = setTimeout(() => {
          if (!cancelled) {
            onComplete(item);
          }
        }, SPOTLIGHT_HOLD_MS);
      };

      rafId = requestAnimationFrame(renderFrame);
    }

    void runAnimation();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (holdTimer) {
        clearTimeout(holdTimer);
      }
    };
  }, [item, lineArtSrc, colorSrc, onComplete]);

  return (
    <div className="wall-reveal-overlay">
      <div className="wall-reveal-card">
        <div className="wall-reveal-canvas-wrap">
          <canvas
            ref={canvasRef}
            className="wall-reveal-canvas"
            aria-label={`Revelação ao vivo da caricatura de ${item.guestName}`}
          />
          <span className="wall-phase-pill">
            {phase === 'lineart' ? 'Desenhando traço ao vivo...' : 'Aplicando cores...'}
          </span>
        </div>

        <div
          className="wall-reveal-caption"
          style={{ opacity: phase === 'lineart' ? 0.92 : 0.92 + colorOpacity * 0.08 }}
        >
          <h2 className="wall-guest-name">{item.guestName}</h2>
          {item.guestMessage && (
            <p className="wall-guest-message">&ldquo;{item.guestMessage}&rdquo;</p>
          )}
        </div>
      </div>
    </div>
  );
}
