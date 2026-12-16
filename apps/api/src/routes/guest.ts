import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  CreateGuestJobSchema,
  PresignUploadRequestSchema,
  SendGuestEmailSchema,
} from '@festatoon/shared';
import type { EmailProvider } from '../adapters/email.js';
import {
  MemoryStorageProvider,
  type StorageProvider,
} from '../adapters/storage.js';
import type { GuestRateLimiter } from '../lib/guest-rate-limiter.js';
import {
  DEFAULT_MAX_IMAGE_DIMENSION,
  DEFAULT_MAX_UPLOAD_BYTES,
  ImageValidationError,
  sanitizeSelfieImage,
} from '../lib/image-sanitizer.js';
import type { OperatorRepository } from '../repositories/operator.repository.js';
import type { GenerationQueueAdapter } from '../services/generation-worker.js';

export interface GuestRoutesOptions {
  repository: OperatorRepository;
  storage: StorageProvider;
  rateLimiter: GuestRateLimiter;
  emailProvider: EmailProvider;
  webPublicUrl?: string;
  generationQueue?: GenerationQueueAdapter;
  maxUploadBytes?: number;
  maxImageDimension?: number;
}

const MAX_COPIES = 4;

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Registra os endpoints públicos do convidado (evento, URL pré-assinada, sanitização e tracking).
 */
export async function registerGuestRoutes(
  app: FastifyInstance,
  options: GuestRoutesOptions,
): Promise<void> {
  const maxUploadBytes = options.maxUploadBytes ?? DEFAULT_MAX_UPLOAD_BYTES;
  const maxImageDimension = options.maxImageDimension ?? DEFAULT_MAX_IMAGE_DIMENSION;

  for (const contentType of [
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/octet-stream',
  ] as const) {
    app.addContentTypeParser(
      contentType,
      { parseAs: 'buffer', bodyLimit: maxUploadBytes + 1024 },
      (_request, payload, done) => {
        done(null, payload);
      },
    );
  }

  app.get<{ Params: { code: string } }>('/events/:code', async (request, reply) => {
    const code = request.params.code.trim().toUpperCase();
    const event = await options.repository.findEventByShortCode(code);
    if (!event) {
      return reply.status(404).send({ message: 'Evento não encontrado' });
    }
    if (event.status !== 'live') {
      return reply.status(410).send({
        message: 'Este evento não está aberto para novos envios no momento',
      });
    }

    return reply.status(200).send({
      event: {
        id: event.id,
        name: event.name,
        shortCode: event.shortCode,
        status: event.status,
        theme: event.theme,
        printEnabled: event.printEnabled,
        consentVersion: event.consentVersion,
        maxUploadBytes,
        maxCopies: event.printEnabled ? MAX_COPIES : 1,
      },
    });
  });

  app.post<{ Params: { code: string } }>(
    '/events/:code/uploads/presign',
    async (request, reply) => {
      const code = request.params.code.trim().toUpperCase();
      const event = await options.repository.findEventByShortCode(code);
      if (!event) {
        return reply.status(404).send({ message: 'Evento não encontrado' });
      }
      if (event.status !== 'live') {
        return reply.status(410).send({
          message: 'Este evento não está aberto para novos envios no momento',
        });
      }

      const limit = options.rateLimiter.checkAndConsume({
        ip: request.ip,
        eventId: event.id,
      });
      if (!limit.allowed) {
        return reply.status(429).send({
          message:
            limit.scope === 'event'
              ? `O evento atingiu o limite temporário de envios. Tente novamente em ${limit.retryAfterSeconds}s`
              : `Muitos envios deste dispositivo. Aguarde ${limit.retryAfterSeconds}s e tente novamente`,
        });
      }

      const parsed = PresignUploadRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          message: parsed.error.issues[0]?.message ?? 'Dados de upload inválidos',
          issues: parsed.error.issues,
        });
      }

      if (parsed.data.sizeBytes > maxUploadBytes) {
        const maxMb = Math.round((maxUploadBytes / (1024 * 1024)) * 10) / 10;
        return reply.status(413).send({
          message: `O arquivo excede o limite máximo permitido de ${maxMb} MB`,
        });
      }

      const stagingKey = `staging/${event.id}/${randomUUID()}`;
      const forwardedProto = request.headers['x-forwarded-proto'];
      const protocol =
        typeof forwardedProto === 'string' && forwardedProto.length > 0
          ? forwardedProto.split(',')[0]?.trim()
          : request.protocol;
      const host = request.headers.host;
      const baseUrl = host ? `${protocol}://${host}` : undefined;

      const target = await options.storage.createPresignedUploadUrl({
        key: stagingKey,
        contentType: parsed.data.contentType,
        maxBytes: maxUploadBytes,
        expiresInSeconds: 300,
        baseUrl,
      });

      return reply.status(200).send({
        uploadUrl: target.uploadUrl,
        stagingKey: target.key,
        method: target.method,
        expiresInSeconds: target.expiresInSeconds,
        requiredHeaders: target.requiredHeaders,
      });
    },
  );

  app.put<{ Querystring: { token?: string } }>('/uploads/local', async (request, reply) => {
    if (!(options.storage instanceof MemoryStorageProvider)) {
      return reply.status(404).send({ message: 'Endpoint de upload local desativado' });
    }

    const token = request.query.token;
    const tokenPayload = token ? options.storage.verifyLocalUploadToken(token) : null;
    if (!tokenPayload) {
      return reply.status(403).send({
        message: 'URL de upload inválida ou expirada',
      });
    }

    const body = request.body;
    if (!Buffer.isBuffer(body) || body.length === 0) {
      return reply.status(400).send({ message: 'Envie os bytes da imagem no corpo da requisição' });
    }

    if (body.length > tokenPayload.maxBytes) {
      return reply.status(413).send({
        message: 'Arquivo enviado excede o tamanho máximo autorizado',
      });
    }

    await options.storage.putObject({
      key: tokenPayload.key,
      body,
      contentType: tokenPayload.contentType,
    });

    return reply.status(200).send({ ok: true, stagingKey: tokenPayload.key });
  });

  app.post<{ Params: { code: string } }>('/events/:code/jobs', async (request, reply) => {
    const code = request.params.code.trim().toUpperCase();
    const event = await options.repository.findEventByShortCode(code);
    if (!event) {
      return reply.status(404).send({ message: 'Evento não encontrado' });
    }
    if (event.status !== 'live') {
      return reply.status(410).send({
        message: 'Este evento não está aberto para novos envios no momento',
      });
    }

    const ownerBalance = await options.repository.getOwnerCreditBalance(event.ownerId);
    if (ownerBalance <= 0) {
      return reply.status(402).send({
        message:
          'Este evento está sem créditos disponíveis no momento. Avise o organizador para recarregar o saldo',
      });
    }

    const limit = options.rateLimiter.checkAndConsume({
      ip: request.ip,
      eventId: event.id,
    });
    if (!limit.allowed) {
      return reply.status(429).send({
        message:
          limit.scope === 'event'
            ? `O evento atingiu o limite temporário de envios. Tente novamente em ${limit.retryAfterSeconds}s`
            : `Muitos envios deste dispositivo. Aguarde ${limit.retryAfterSeconds}s e tente novamente`,
      });
    }

    const parsed = CreateGuestJobSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        message: parsed.error.issues[0]?.message ?? 'Dados do convidado inválidos',
        issues: parsed.error.issues,
      });
    }

    const expectedPrefix = `staging/${event.id}/`;
    if (!parsed.data.stagingKey.startsWith(expectedPrefix)) {
      return reply.status(400).send({
        message: 'Chave de upload inválida para este evento',
      });
    }

    let rawBuffer: Buffer | null = null;
    try {
      rawBuffer = await options.storage.getObject(parsed.data.stagingKey);
    } finally {
      await options.storage.deleteObject(parsed.data.stagingKey).catch(() => undefined);
    }

    if (!rawBuffer) {
      return reply.status(404).send({
        message: 'Selfie não encontrada no armazenamento temporário. Tente enviar novamente',
      });
    }

    let sanitized;
    try {
      sanitized = await sanitizeSelfieImage(rawBuffer, {
        maxBytes: maxUploadBytes,
        maxDimension: maxImageDimension,
      });
    } catch (error) {
      if (error instanceof ImageValidationError) {
        return reply.status(error.statusCode).send({ message: error.message });
      }
      throw error;
    }

    const randomKey = randomBytes(16).toString('hex');
    const finalSelfieKey = `selfies/${event.ownerId}/${event.id}/${randomKey}.${sanitized.extension}`;
    await options.storage.putObject({
      key: finalSelfieKey,
      body: sanitized.buffer,
      contentType: sanitized.mimeType,
    });

    const effectiveCopies = event.printEnabled ? parsed.data.copies : 1;
    const deliveryToken = randomBytes(16).toString('hex');
    const consentIpHash = createHash('sha256').update(request.ip).digest('hex');
    const userAgentHeader = request.headers['user-agent'];
    const consentUserAgent =
      typeof userAgentHeader === 'string' ? userAgentHeader.slice(0, 255) : null;
    const selfiePurgeAt = new Date(Date.now() + event.retentionDays * 24 * 60 * 60 * 1000);

    const job = await options.repository.createJob({
      ownerId: event.ownerId,
      eventId: event.id,
      guestName: parsed.data.guestName,
      guestMessage: parsed.data.guestMessage ?? null,
      guestEmail: parsed.data.guestEmail ?? null,
      copies: effectiveCopies,
      deliveryToken,
      selfieKey: finalSelfieKey,
      consentAccepted: parsed.data.consentAccepted,
      consentVersion: parsed.data.consentVersion,
      consentIpHash,
      consentUserAgent,
      selfiePurgeAt,
    });

    await options.generationQueue?.enqueue(job.id);

    return reply.status(201).send({
      jobId: job.id,
      status: job.status,
      copies: job.copies,
      deliveryToken: job.deliveryToken,
      trackingUrl: `/c/${job.deliveryToken}`,
    });
  });

  app.get<{ Params: { deliveryToken: string } }>('/jobs/:deliveryToken', async (request, reply) => {
    const job = await options.repository.findJobByDeliveryToken(request.params.deliveryToken);
    if (!job) {
      return reply.status(404).send({ message: 'Caricatura não encontrada' });
    }

    const event = await options.repository.findEventById(job.eventId);

    return reply.status(200).send({
      job: {
        jobId: job.id,
        eventName: event?.name ?? 'Evento FestaToon',
        eventCode: event?.shortCode ?? '',
        guestName: job.guestName,
        guestMessage: job.guestMessage,
        guestEmail: job.guestEmail,
        status: job.status,
        copies: job.copies,
        deliveryToken: job.deliveryToken,
        trackingUrl: `/c/${job.deliveryToken}`,
        lineArtUrl: job.lineArtKey ? `/v1/guest/jobs/${job.deliveryToken}/assets/lineart` : null,
        colorUrl: job.colorKey ? `/v1/guest/jobs/${job.deliveryToken}/assets/color` : null,
        rejectionReason: job.rejectionReason,
        errorMessage: job.errorMessage,
        consentVersion: job.consentVersion,
        consentAcceptedAt: job.consentAcceptedAt,
        assetsPurgedAt: job.assetsPurgedAt,
        createdAt: job.createdAt,
      },
    });
  });

  app.get<{ Params: { deliveryToken: string; kind: string }; Querystring: { download?: string } }>(
    '/jobs/:deliveryToken/assets/:kind',
    async (request, reply) => {
      const { deliveryToken, kind } = request.params;
      if (kind !== 'lineart' && kind !== 'color') {
        return reply.status(400).send({ message: 'Tipo de arte inválido' });
      }

      const job = await options.repository.findJobByDeliveryToken(deliveryToken);
      if (!job) {
        return reply.status(404).send({ message: 'Caricatura não encontrada' });
      }

      if (job.assetsPurgedAt) {
        return reply.status(410).send({
          message: 'Os arquivos desta caricatura foram removidos conforme a política de retenção LGPD',
        });
      }

      const assetKey = kind === 'lineart' ? job.lineArtKey : job.colorKey;
      if (!assetKey) {
        return reply.status(404).send({ message: 'Arte ainda não disponível' });
      }

      const buffer = await options.storage.getObject(assetKey);
      if (!buffer) {
        return reply.status(404).send({ message: 'Arquivo de arte não encontrado no storage' });
      }

      const shouldDownload =
        request.query.download === '1' || request.query.download === 'true';
      if (shouldDownload) {
        reply.header(
          'Content-Disposition',
          `attachment; filename="festatoon-${deliveryToken}-${kind}.png"`,
        );
      }

      return reply.header('Cache-Control', 'private, max-age=300').type('image/png').send(buffer);
    },
  );

  app.post<{ Params: { deliveryToken: string } }>(
    '/jobs/:deliveryToken/email',
    async (request, reply) => {
      const job = await options.repository.findJobByDeliveryToken(request.params.deliveryToken);
      if (!job) {
        return reply.status(404).send({ message: 'Caricatura não encontrada' });
      }

      if (job.assetsPurgedAt) {
        return reply.status(410).send({
          message: 'Esta caricatura já foi expirada e removida conforme a política LGPD',
        });
      }

      const limit = options.rateLimiter.checkAndConsume({
        ip: request.ip,
        eventId: job.eventId,
      });
      if (!limit.allowed) {
        return reply.status(429).send({
          message: `Muitas solicitações de envio. Aguarde ${limit.retryAfterSeconds}s e tente novamente`,
        });
      }

      const parsed = SendGuestEmailSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          message: parsed.error.issues[0]?.message ?? 'Informe um e-mail válido',
          issues: parsed.error.issues,
        });
      }

      if ((job.status !== 'ready' && job.status !== 'printed') || !job.colorKey) {
        return reply.status(409).send({
          message: 'Sua caricatura ainda está em processamento. Aguarde ficar pronta para enviar por e-mail',
        });
      }

      const colorBuffer = await options.storage.getObject(job.colorKey);
      if (!colorBuffer) {
        return reply.status(404).send({
          message: 'Arquivo da caricatura não encontrado no storage',
        });
      }

      const event = await options.repository.findEventById(job.eventId);
      const eventName = event?.name ?? 'FestaToon';
      const baseWebUrl = (
        options.webPublicUrl ??
        process.env.WEB_PUBLIC_URL ??
        'http://localhost:3000'
      ).replace(/\/+$/, '');
      const deliveryLink = `${baseWebUrl}/c/${job.deliveryToken}`;

      const safeGuestName = escapeHtml(job.guestName);
      const safeEventName = escapeHtml(eventName);

      const sendResult = await options.emailProvider.send({
        to: parsed.data.email,
        subject: `Sua caricatura FestaToon — ${eventName}`,
        text: [
          `Olá, ${job.guestName}!`,
          '',
          `Sua caricatura do evento ${eventName} está anexada neste e-mail.`,
          `Você também pode visualizar ou baixar em tamanho real pelo link: ${deliveryLink}`,
          '',
          'Obrigado por participar com o FestaToon!',
        ].join('\n'),
        html: [
          `<div style="font-family: Arial, sans-serif; color: #111827; max-width: 560px; margin: 0 auto;">`,
          `<h2 style="color: #ea580c;">Olá, ${safeGuestName}!</h2>`,
          `<p>Sua caricatura gerada ao vivo no evento <strong>${safeEventName}</strong> ficou pronta e segue em anexo em tamanho real.</p>`,
          `<p><a href="${deliveryLink}" style="display: inline-block; padding: 10px 18px; background: #ea580c; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: bold;">Abrir página da caricatura</a></p>`,
          `<p style="color: #6b7280; font-size: 12px;">Link direto: ${escapeHtml(deliveryLink)}</p>`,
          `</div>`,
        ].join(''),
        attachments: [
          {
            filename: `festatoon-${job.deliveryToken}.png`,
            content: colorBuffer,
            contentType: 'image/png',
          },
        ],
      });

      await options.repository.updateJobGuestEmail(job.id, parsed.data.email);

      return reply.status(200).send({
        ok: true,
        sentTo: parsed.data.email,
        messageId: sendResult.messageId,
      });
    },
  );
}
