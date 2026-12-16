import {
  MockAiCaricatureProvider,
  type AiCaricatureProvider,
} from '@festatoon/ai-provider';
import {
  assertValidJobTransition,
  type CaricatureJobStatus,
} from '@festatoon/shared';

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
  onStatusChange?: (status: CaricatureJobStatus, details?: Record<string, string>) => void;
}

export interface PipelineResult {
  status: CaricatureJobStatus;
  lineArtKey?: string;
  colorKey?: string;
  rejectionReason?: string;
}

/**
 * Executes the two-stage caricature pipeline (moderation -> line art -> color)
 * while enforcing strict state transitions.
 */
export async function executeCaricaturePipeline(
  payload: CaricatureJobPayload,
  deps: PipelineDependencies,
): Promise<PipelineResult> {
  let currentStatus: CaricatureJobStatus = 'QUEUED';

  const transition = (
    nextStatus: CaricatureJobStatus,
    details?: Record<string, string>,
  ): void => {
    currentStatus = assertValidJobTransition(currentStatus, nextStatus);
    deps.onStatusChange?.(currentStatus, details);
  };

  transition('MODERATING');

  const moderation = await deps.moderationProvider.moderate({
    guestName: payload.guestName,
    guestMessage: payload.guestMessage,
    selfieKey: payload.selfieKey,
  });

  if (!moderation.approved) {
    const rejectionReason = moderation.reason ?? 'Conteúdo reprovado na moderação';
    transition('REJECTED', { rejectionReason });
    return {
      status: currentStatus,
      rejectionReason,
    };
  }

  transition('GENERATING_LINEART');
  const { lineArtKey } = await deps.aiProvider.generateLineArt({
    jobId: payload.jobId,
    selfieKey: payload.selfieKey,
    stylePreset: payload.stylePreset,
  });

  transition('GENERATING_COLOR', { lineArtKey });
  const { colorKey } = await deps.aiProvider.generateColor({
    jobId: payload.jobId,
    lineArtKey,
    stylePreset: payload.stylePreset,
  });

  transition('COMPLETED', { lineArtKey, colorKey });

  return {
    status: currentStatus,
    lineArtKey,
    colorKey,
  };
}
