import type { FastifyInstance } from 'fastify';
import {
  assertValidJobTransition,
  CreateWallDeviceSchema,
  PairWallDeviceSchema,
  UpdateWallItemActionSchema,
  type WallMuralItem,
} from '@festatoon/shared';
import { generateShortCode } from '../lib/short-code.js';
import type {
  EventRecord,
  JobRecord,
  OperatorRepository,
  WallDeviceRecord,
} from '../repositories/operator.repository.js';
import type { AuthService } from '../services/auth.service.js';
import type { EventStreamBus } from '../services/event-stream-bus.js';
import { requireAuthOwner } from './auth.js';

export interface PublicWallRoutesOptions {
  repository: OperatorRepository;
}

export interface OperatorWallRoutesOptions {
  repository: OperatorRepository;
  authService: AuthService;
  eventBus: EventStreamBus;
}

const MAX_DEVICE_CODE_ATTEMPTS = 8;

function toWallMuralItem(job: JobRecord): WallMuralItem {
  return {
    jobId: job.id,
    guestName: job.guestName,
    guestMessage: job.guestMessage,
    lineArtUrl: `/v1/guest/jobs/${job.deliveryToken}/assets/lineart`,
    colorUrl: `/v1/guest/jobs/${job.deliveryToken}/assets/color`,
    deliveryUrl: `/c/${job.deliveryToken}`,
    wallPosition: job.wallPosition,
    readyAt: job.readyAt,
  };
}

async function generateUniqueDeviceCode(repository: OperatorRepository): Promise<string> {
  for (let attempt = 0; attempt < MAX_DEVICE_CODE_ATTEMPTS; attempt += 1) {
    const candidate = generateShortCode(8);
    const [existingDevice, existingEvent] = await Promise.all([
      repository.findWallDeviceByCode(candidate),
      repository.findEventByShortCode(candidate),
    ]);
    if (!existingDevice && !existingEvent) {
      return candidate;
    }
  }
  throw new Error('Não foi possível gerar um código de pareamento exclusivo para o telão');
}

async function resolveWallState(
  repository: OperatorRepository,
  rawCode: string,
): Promise<
  | {
      ok: true;
      device: WallDeviceRecord | null;
      event: EventRecord;
      items: WallMuralItem[];
      streamPath: string;
    }
  | { ok: false; statusCode: number; message: string }
> {
  const code = rawCode.trim().toUpperCase();
  let device = await repository.findWallDeviceByCode(code);
  let event: EventRecord | null = null;

  if (device) {
    if (device.status === 'revoked') {
      return {
        ok: false,
        statusCode: 403,
        message: 'Este código de telão foi revogado pelo operador',
      };
    }
    event = await repository.findEventById(device.eventId);
    device = await repository.touchWallDeviceHeartbeat(device.id, 'online');
  } else {
    event = await repository.findEventByShortCode(code);
  }

  if (!event) {
    return {
      ok: false,
      statusCode: 404,
      message: 'Código de telão ou evento não encontrado',
    };
  }

  const jobs = await repository.listWallMuralItems(event.id);
  return {
    ok: true,
    device,
    event,
    items: jobs.map(toWallMuralItem),
    streamPath: `/v1/events/${device ? device.deviceCode : event.shortCode}/stream`,
  };
}

/**
 * Rotas públicas usadas pela TV em `/wall/[code]` para pareamento e ressincronização do mural.
 */
export async function registerPublicWallRoutes(
  app: FastifyInstance,
  options: PublicWallRoutesOptions,
): Promise<void> {
  app.post('/pair', async (request, reply) => {
    const parsed = PairWallDeviceSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        message: parsed.error.issues[0]?.message ?? 'Código de pareamento inválido',
        issues: parsed.error.issues,
      });
    }

    const resolved = await resolveWallState(options.repository, parsed.data.code);
    if (!resolved.ok) {
      return reply.status(resolved.statusCode).send({ message: resolved.message });
    }

    return reply.status(200).send({
      device: resolved.device,
      event: {
        id: resolved.event.id,
        name: resolved.event.name,
        shortCode: resolved.event.shortCode,
        theme: resolved.event.theme,
        status: resolved.event.status,
      },
      items: resolved.items,
      streamPath: resolved.streamPath,
    });
  });

  app.get<{ Params: { code: string } }>('/:code/state', async (request, reply) => {
    const resolved = await resolveWallState(options.repository, request.params.code);
    if (!resolved.ok) {
      return reply.status(resolved.statusCode).send({ message: resolved.message });
    }

    return reply.status(200).send({
      device: resolved.device,
      event: {
        id: resolved.event.id,
        name: resolved.event.name,
        shortCode: resolved.event.shortCode,
        theme: resolved.event.theme,
        status: resolved.event.status,
      },
      items: resolved.items,
      streamPath: resolved.streamPath,
    });
  });

  app.post<{ Params: { code: string; jobId: string } }>(
    '/:code/jobs/:jobId/printed',
    async (request, reply) => {
      const resolved = await resolveWallState(options.repository, request.params.code);
      if (!resolved.ok) {
        return reply.status(resolved.statusCode).send({ message: resolved.message });
      }

      const job = await options.repository.findJobById(request.params.jobId);
      if (!job || job.eventId !== resolved.event.id) {
        return reply.status(404).send({ message: 'Caricatura não encontrada neste evento' });
      }

      if (job.status === 'printed') {
        return reply.status(200).send({
          jobId: job.id,
          status: job.status,
          printedAt: job.printedAt,
        });
      }

      let nextStatus;
      try {
        nextStatus = assertValidJobTransition(job.status, 'printed');
      } catch {
        return reply.status(409).send({
          message: `Não é possível marcar como impressa no estado atual (${job.status})`,
        });
      }

      const printedAt = new Date();
      const updated = await options.repository.updateJobState(job.id, {
        status: nextStatus,
        printedAt,
      });

      return reply.status(200).send({
        jobId: updated.id,
        status: updated.status,
        printedAt: updated.printedAt,
      });
    },
  );
}

/**
 * Rotas autenticadas do operador para gerenciar dispositivos de telão e controlar o mural em 1 toque.
 */
export async function registerOperatorWallRoutes(
  app: FastifyInstance,
  options: OperatorWallRoutesOptions,
): Promise<void> {
  app.addHook('preHandler', async (request, reply) => {
    const owner = await requireAuthOwner(request, reply, options.authService);
    if (!owner) {
      return reply;
    }
  });

  async function findOwnedEvent(eventId: string, ownerId: string) {
    const event = await options.repository.findEventById(eventId);
    if (!event) {
      return { ok: false as const, statusCode: 404, message: 'Evento não encontrado' };
    }
    if (event.ownerId !== ownerId) {
      return {
        ok: false as const,
        statusCode: 403,
        message: 'Você não tem permissão para gerenciar o telão deste evento',
      };
    }
    return { ok: true as const, event };
  }

  app.get<{ Params: { id: string } }>('/:id/wall-devices', async (request, reply) => {
    const check = await findOwnedEvent(request.params.id, request.authOwner!.id);
    if (!check.ok) {
      return reply.status(check.statusCode).send({ message: check.message });
    }

    const devices = await options.repository.listWallDevicesByEvent(check.event.id);
    return reply.status(200).send({ devices });
  });

  app.post<{ Params: { id: string } }>('/:id/wall-devices', async (request, reply) => {
    const check = await findOwnedEvent(request.params.id, request.authOwner!.id);
    if (!check.ok) {
      return reply.status(check.statusCode).send({ message: check.message });
    }

    const parsed = CreateWallDeviceSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        message: parsed.error.issues[0]?.message ?? 'Dados inválidos para criar o telão',
        issues: parsed.error.issues,
      });
    }

    const deviceCode = await generateUniqueDeviceCode(options.repository);
    const device = await options.repository.createWallDevice({
      ownerId: check.event.ownerId,
      eventId: check.event.id,
      name: parsed.data.name,
      deviceCode,
    });

    return reply.status(201).send({ device });
  });

  app.delete<{ Params: { id: string; deviceId: string } }>(
    '/:id/wall-devices/:deviceId',
    async (request, reply) => {
      const check = await findOwnedEvent(request.params.id, request.authOwner!.id);
      if (!check.ok) {
        return reply.status(check.statusCode).send({ message: check.message });
      }

      const device = await options.repository.findWallDeviceById(request.params.deviceId);
      if (!device || device.eventId !== check.event.id) {
        return reply.status(404).send({ message: 'Dispositivo de telão não encontrado' });
      }

      await options.repository.deleteWallDevice(device.id);
      return reply.status(204).send();
    },
  );

  app.get<{ Params: { id: string } }>('/:id/wall/items', async (request, reply) => {
    const check = await findOwnedEvent(request.params.id, request.authOwner!.id);
    if (!check.ok) {
      return reply.status(check.statusCode).send({ message: check.message });
    }

    const jobs = await options.repository.listWallMuralItems(check.event.id);
    return reply.status(200).send({ items: jobs.map(toWallMuralItem) });
  });

  app.patch<{ Params: { id: string; jobId: string } }>(
    '/:id/wall/items/:jobId',
    async (request, reply) => {
      const check = await findOwnedEvent(request.params.id, request.authOwner!.id);
      if (!check.ok) {
        return reply.status(check.statusCode).send({ message: check.message });
      }

      const job = await options.repository.findJobById(request.params.jobId);
      if (!job || job.eventId !== check.event.id) {
        return reply.status(404).send({ message: 'Imagem não encontrada neste evento' });
      }

      const parsed = UpdateWallItemActionSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          message: parsed.error.issues[0]?.message ?? 'Ação inválida para o mural',
          issues: parsed.error.issues,
        });
      }

      const nowIso = new Date().toISOString();

      if (parsed.data.action === 'remove') {
        await options.repository.setJobWallVisibility(job.id, false);
        await options.eventBus.publish({
          type: 'wall.item_removed',
          eventId: check.event.id,
          jobId: job.id,
          timestamp: nowIso,
        });
        const items = (await options.repository.listWallMuralItems(check.event.id)).map(
          toWallMuralItem,
        );
        return reply.status(200).send({ items });
      }

      if (parsed.data.action === 'restore') {
        await options.repository.setJobWallVisibility(job.id, true);
        const items = (await options.repository.listWallMuralItems(check.event.id)).map(
          toWallMuralItem,
        );
        await options.eventBus.publish({
          type: 'wall.order_updated',
          eventId: check.event.id,
          orderedJobIds: items.map((item) => item.jobId),
          timestamp: nowIso,
        });
        return reply.status(200).send({ items });
      }

      // action === 'move'
      const currentJobs = await options.repository.listWallMuralItems(check.event.id);
      const orderedIds = currentJobs.map((item) => item.id);
      const index = orderedIds.indexOf(job.id);
      if (index === -1) {
        return reply.status(404).send({
          message: 'Esta imagem não está visível no mural no momento',
        });
      }

      if (parsed.data.direction === 'top' && index > 0) {
        orderedIds.splice(index, 1);
        orderedIds.unshift(job.id);
      } else if (parsed.data.direction === 'up' && index > 0) {
        const previous = orderedIds[index - 1]!;
        orderedIds[index - 1] = job.id;
        orderedIds[index] = previous;
      } else if (parsed.data.direction === 'down' && index < orderedIds.length - 1) {
        const next = orderedIds[index + 1]!;
        orderedIds[index + 1] = job.id;
        orderedIds[index] = next;
      }

      const reordered = await options.repository.reorderWallMuralItems(check.event.id, orderedIds);
      await options.eventBus.publish({
        type: 'wall.order_updated',
        eventId: check.event.id,
        orderedJobIds: reordered.map((item) => item.id),
        timestamp: nowIso,
      });

      return reply.status(200).send({ items: reordered.map(toWallMuralItem) });
    },
  );
}
