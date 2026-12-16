import {
  MockAiCaricatureProvider,
  type AiCaricatureProvider,
} from '@festatoon/ai-provider';
import { assertValidJobTransition, type JobStatus } from '@festatoon/shared';

export { MockAiCaricatureProvider, type AiCaricatureProvider };

export const CARICATURE_QUEUE_NAME = 'caricature-generation';

export interface CaricatureJobPayload {
  jobId: string;
  eventId: string;
  guestName: string;
  guestMessage?: string;
  selfieKey: string;
  stylePreset: string;
}

export interface ModerationResult {
  approved: boolean;
  reason?: string;
}

export interface ModerationProvider {
  moderate(input: {
    guestName: string;
    guestMessage?: string;
    selfieKey: string;
  }): Promise<ModerationResult>;
}

export class MockModerationProvider implements ModerationProvider {
  async moderate(input: {
    guestName: string;
    guestMessage?: string;
    selfieKey: string;
  }): Promise<ModerationResult> {
    if (!input.selfieKey.trim()) {
      return { approved: false, reason: 'Selfie ausente' };
    }
    return { approved: true };
  }
}

export interface PipelineDependencies {
  moderationProvider: ModerationProvider;
  aiProvider: AiCaricatureProvider;
  onStatusChange?: (status: JobStatus, details?: Record<string, string>) => void;
  onLineArtReady?: (lineArtKey: string) => void;
}

export interface PipelineResult {
  status: JobStatus;
  lineArtKey?: string;
  colorKey?: string;
  rejectionReason?: string;
  errorMessage?: string;
}

/**
 * Executes the caricature pipeline following:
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
    selfieKey: payload.selfieKey,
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
    const { lineArtKey } = await deps.aiProvider.generateLineArt({
      jobId: payload.jobId,
      selfieKey: payload.selfieKey,
      stylePreset: payload.stylePreset,
    });
    deps.onLineArtReady?.(lineArtKey);

    const { colorKey } = await deps.aiProvider.generateColor({
      jobId: payload.jobId,
      lineArtKey,
      stylePreset: payload.stylePreset,
    });

    transition('ready', { lineArtKey, colorKey });

    return {
      status: currentStatus,
      lineArtKey,
      colorKey,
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
