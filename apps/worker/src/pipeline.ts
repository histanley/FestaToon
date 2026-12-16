import {
  MockCaricatureProvider,
  MockModerationProvider,
  type CaricatureProvider,
  type ModerationProvider,
} from '@festatoon/ai-provider';
import { assertValidJobTransition, type JobStatus } from '@festatoon/shared';

export {
  MockCaricatureProvider,
  MockModerationProvider,
  type CaricatureProvider,
  type ModerationProvider,
};

export const CARICATURE_QUEUE_NAME = 'caricature-generation';

export interface CaricatureJobPayload {
  jobId: string;
  eventId: string;
  guestName: string;
  guestMessage?: string;
  selfieBuffer: Buffer;
  stylePreset: string;
}

export interface PipelineDependencies {
  moderationProvider: ModerationProvider;
  caricatureProvider: CaricatureProvider;
  onStatusChange?: (status: JobStatus, details?: Record<string, string>) => void;
  onLineArtReady?: (lineArtBuffer: Buffer) => void;
}

export interface PipelineResult {
  status: JobStatus;
  lineArtBuffer?: Buffer;
  colorBuffer?: Buffer;
  rejectionReason?: string;
  errorMessage?: string;
}

/**
 * Executa o pipeline de geração seguindo:
 * uploaded -> moderating -> (rejected | queued) -> generating -> (failed | ready)
 */
export async function executeCaricaturePipeline(
  payload: CaricatureJobPayload,
  deps: PipelineDependencies,
): Promise<PipelineResult> {
  let currentStatus: JobStatus = 'uploaded';

  const transition = (nextStatus: JobStatus, details?: Record<string, string>): void => {
    currentStatus = assertValidJobTransition(currentStatus, nextStatus);
    deps.onStatusChange?.(currentStatus, details);
  };

  transition('moderating');

  const moderation = await deps.moderationProvider.moderate({
    guestName: payload.guestName,
    guestMessage: payload.guestMessage,
    selfieBuffer: payload.selfieBuffer,
  });

  if (!moderation.approved) {
    const rejectionReason = moderation.reason ?? 'Conteúdo reprovado na moderação';
    transition('rejected', { rejectionReason });
    return {
      status: currentStatus,
      rejectionReason,
    };
  }

  transition('queued');
  transition('generating');

  try {
    const lineArt = await deps.caricatureProvider.generateLineArt({
      jobId: payload.jobId,
      selfieBuffer: payload.selfieBuffer,
      stylePreset: payload.stylePreset,
      guestName: payload.guestName,
      guestMessage: payload.guestMessage,
    });
    deps.onLineArtReady?.(lineArt.buffer);

    const color = await deps.caricatureProvider.generateColor({
      jobId: payload.jobId,
      selfieBuffer: payload.selfieBuffer,
      lineArtBuffer: lineArt.buffer,
      stylePreset: payload.stylePreset,
      guestName: payload.guestName,
      guestMessage: payload.guestMessage,
    });

    transition('ready');

    return {
      status: currentStatus,
      lineArtBuffer: lineArt.buffer,
      colorBuffer: color.buffer,
    };
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : 'Falha inesperada ao gerar caricatura';
    transition('failed', { errorMessage });
    return {
      status: currentStatus,
      errorMessage,
    };
  }
}
