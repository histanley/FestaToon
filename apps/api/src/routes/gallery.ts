import type { FastifyInstance } from 'fastify';
import type { EventGalleryItem } from '@festatoon/shared';
import type { StorageProvider } from '../adapters/storage.js';
import { renderHighResMuralPng } from '../lib/mural-renderer.js';
import { createZipBuffer, type ZipEntryInput } from '../lib/zip-builder.js';
import type { OperatorRepository } from '../repositories/operator.repository.js';
import type { AuthService } from '../services/auth.service.js';
import type { RetentionService } from '../services/retention.service.js';
import { requireAuthOwner } from './auth.js';

export interface GalleryRoutesOptions {
  repository: OperatorRepository;
  storage: StorageProvider;
  authService: AuthService;
  retentionService: RetentionService;
}

function sanitizeZipFilenamePart(value: string): string {
  const normalized = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);

  return normalized.length > 0 ? normalized : 'convidado';
}

/**
 * Registra as rotas autenticadas de galeria, exportação (.zip e mural PNG) e expurgo LGPD do evento.
 */
export async function registerGalleryRoutes(
  app: FastifyInstance,
  options: GalleryRoutesOptions,
): Promise<void> {
  app.addHook('preHandler', async (request, reply) => {
    const owner = await requireAuthOwner(request, reply, options.authService);
    if (!owner) {
      return reply;
    }
  });

  app.get<{ Params: { id: string } }>('/:id/gallery', async (request, reply) => {
    const owner = request.authOwner!;
    const event = await options.repository.findEventById(request.params.id);
    if (!event) {
      return reply.status(404).send({ message: 'Evento não encontrado' });
    }
    if (event.ownerId !== owner.id) {
      return reply.status(403).send({
        message: 'Você não tem permissão para acessar a galeria deste evento',
      });
    }

    const [jobs, consents] = await Promise.all([
      options.repository.listJobsByEvent(event.id),
      options.repository.listConsentsByEvent(event.id),
    ]);

    const consentByJobId = new Map(consents.map((item) => [item.jobId, item]));
    const items: EventGalleryItem[] = jobs.map((job) => {
      const consent = consentByJobId.get(job.id);
      return {
        jobId: job.id,
        guestName: job.guestName,
        guestMessage: job.guestMessage,
        guestEmail: job.guestEmail,
        status: job.status,
        deliveryToken: job.deliveryToken,
        deliveryUrl: `/c/${job.deliveryToken}`,
        colorUrl:
          job.colorKey && !job.assetsPurgedAt
            ? `/v1/guest/jobs/${job.deliveryToken}/assets/color`
            : null,
        lineArtUrl:
          job.lineArtKey && !job.assetsPurgedAt
            ? `/v1/guest/jobs/${job.deliveryToken}/assets/lineart`
            : null,
        wallVisible: job.wallVisible,
        wallPosition: job.wallPosition,
        consentVersion: consent?.consentVersion ?? job.consentVersion,
        consentAcceptedAt: consent?.acceptedAt ?? job.consentAcceptedAt,
        readyAt: job.readyAt,
        assetsPurgedAt: job.assetsPurgedAt,
        createdAt: job.createdAt,
      };
    });

    return reply.status(200).send({
      items,
      consentsCount: consents.length,
    });
  });

  app.get<{ Params: { id: string } }>('/:id/gallery/export.zip', async (request, reply) => {
    const owner = request.authOwner!;
    const event = await options.repository.findEventById(request.params.id);
    if (!event) {
      return reply.status(404).send({ message: 'Evento não encontrado' });
    }
    if (event.ownerId !== owner.id) {
      return reply.status(403).send({
        message: 'Você não tem permissão para exportar este evento',
      });
    }

    const jobs = await options.repository.listJobsByEvent(event.id);
    const entries: ZipEntryInput[] = [];

    for (let index = 0; index < jobs.length; index += 1) {
      const job = jobs[index];
      if (
        !job ||
        job.assetsPurgedAt ||
        (job.status !== 'ready' && job.status !== 'printed') ||
        !job.colorKey
      ) {
        continue;
      }

      const imageBuffer = await options.storage.getObject(job.colorKey);
      if (!imageBuffer) {
        continue;
      }

      const safeGuest = sanitizeZipFilenamePart(job.guestName);
      const num = String(entries.length + 1).padStart(3, '0');
      entries.push({
        name: `${num}-${safeGuest}-${job.deliveryToken.slice(0, 8)}.png`,
        data: imageBuffer,
        modifiedAt: job.readyAt ?? job.createdAt,
      });
    }

    if (entries.length === 0) {
      return reply.status(404).send({
        message: 'Nenhuma caricatura pronta disponível para download em lote neste evento',
      });
    }

    const zipBuffer = createZipBuffer(entries);
    return reply
      .header('Content-Type', 'application/zip')
      .header(
        'Content-Disposition',
        `attachment; filename="festatoon-${event.shortCode}-galeria.zip"`,
      )
      .send(zipBuffer);
  });

  app.get<{ Params: { id: string } }>('/:id/gallery/mural.png', async (request, reply) => {
    const owner = request.authOwner!;
    const event = await options.repository.findEventById(request.params.id);
    if (!event) {
      return reply.status(404).send({ message: 'Evento não encontrado' });
    }
    if (event.ownerId !== owner.id) {
      return reply.status(403).send({
        message: 'Você não tem permissão para exportar o mural deste evento',
      });
    }

    const muralJobs = await options.repository.listWallMuralItems(event.id);
    const allJobs =
      muralJobs.length > 0 ? muralJobs : await options.repository.listJobsByEvent(event.id);

    const muralItems = [];
    for (const job of allJobs) {
      if (
        job.assetsPurgedAt ||
        (job.status !== 'ready' && job.status !== 'printed') ||
        !job.colorKey
      ) {
        continue;
      }
      const imageBuffer = await options.storage.getObject(job.colorKey);
      if (!imageBuffer) {
        continue;
      }
      muralItems.push({
        guestName: job.guestName,
        guestMessage: job.guestMessage,
        imageBuffer,
      });
    }

    const pngBuffer = await renderHighResMuralPng({
      eventName: event.name,
      eventCode: event.shortCode,
      theme: event.theme,
      items: muralItems,
    });

    return reply
      .header('Content-Type', 'image/png')
      .header(
        'Content-Disposition',
        `attachment; filename="festatoon-${event.shortCode}-mural.png"`,
      )
      .send(pngBuffer);
  });

  app.post<{ Params: { id: string } }>('/:id/purge', async (request, reply) => {
    const owner = request.authOwner!;
    const event = await options.repository.findEventById(request.params.id);
    if (!event) {
      return reply.status(404).send({ message: 'Evento não encontrado' });
    }
    if (event.ownerId !== owner.id) {
      return reply.status(403).send({
        message: 'Você não tem permissão para apagar os dados deste evento',
      });
    }

    const result = await options.retentionService.purgeEventData(event.id, {
      archiveEvent: true,
    });

    return reply.status(200).send({ result });
  });
}
