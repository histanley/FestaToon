import type { ModerationDecision, ModerationInput, ModerationProvider } from './moderation-provider.js';

/**
 * Executa múltiplos provedores de moderação em ordem estrita com short-circuit:
 * quando um provedor anterior reprova (ex.: imagem no Rekognition), os seguintes não são chamados.
 */
export class ChainedModerationProvider implements ModerationProvider {
  private readonly providers: readonly ModerationProvider[];

  constructor(providers: readonly ModerationProvider[]) {
    if (providers.length === 0) {
      throw new Error('ChainedModerationProvider requer ao menos um provedor de moderação');
    }
    this.providers = providers;
  }

  async moderate(input: ModerationInput): Promise<ModerationDecision> {
    for (const provider of this.providers) {
      const decision = await provider.moderate(input);
      if (!decision.approved) {
        return decision;
      }
    }

    return { approved: true };
  }
}
