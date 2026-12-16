import type { FastifyInstance } from 'fastify';
import type { WallEvent } from '@festatoon/shared';
import type { OperatorRepository } from '../repositories/operator.repository.js';
import type { EventStreamBus } from '../services/event-stream-bus.js';

export interface StreamRoutesOptions {
  repository: OperatorRepository;
  eventBus: EventStreamBus;
  heartbeatIntervalMs?: number;
}

/**
 * Registra o endpoint SSE em tempo real por evento ou dispositivo pareado (`/v1/events/:code/stream`).
 */
export async function registerStreamRoutes(
  app: FastifyInstance,
  options: StreamRoutesOptions,
): Promise<void> {
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? 15_000;
  const activeCleanups = new Set<() => Promise<void>>();

  app.addHook('onClose', async () => {
    for (const cleanup of Array.from(activeCleanups)) {
      await cleanup();
    }
  });

  app.get<{ Params: { code: string } }>('/:code/stream', async (request, reply) => {
    const code = request.params.code.trim().toUpperCase();
    const device = await options.repository.findWallDeviceByCode(code);

    if (device && device.status === 'revoked') {
      return reply.status(403).send({ message: 'Dispositivo de telão revogado' });
    }

    const event = device
      ? await options.repository.findEventById(device.eventId)
      : await options.repository.findEventByShortCode(code);

    if (!event) {
      return reply.status(404).send({ message: 'Evento não encontrado' });
    }

    if (device) {
      await options.repository.touchWallDeviceHeartbeat(device.id, 'online');
    }

    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Access-Control-Allow-Origin': '*',
    });

    let closed = false;
    const writeEvent = (wallEvent: WallEvent): void => {
      if (closed || reply.raw.writableEnded) {
        return;
      }
      reply.raw.write(`event: ${wallEvent.type}\ndata: ${JSON.stringify(wallEvent)}\n\n`);
    };

    writeEvent({
      type: 'wall.heartbeat',
      eventId: event.id,
      timestamp: new Date().toISOString(),
    });

    const unsubscribe = await options.eventBus.subscribe(event.id, writeEvent);

    const heartbeatTimer = setInterval(() => {
      if (device) {
        void options.repository.touchWallDeviceHeartbeat(device.id, 'online').catch(() => undefined);
      }
      writeEvent({
        type: 'wall.heartbeat',
        eventId: event.id,
        timestamp: new Date().toISOString(),
      });
    }, heartbeatIntervalMs);

    const cleanup = async (): Promise<void> => {
      if (closed) {
        return;
      }
      closed = true;
      clearInterval(heartbeatTimer);
      activeCleanups.delete(cleanup);
      await unsubscribe();
      if (!reply.raw.writableEnded) {
        reply.raw.end();
      }
    };

    activeCleanups.add(cleanup);
    request.raw.on('close', () => {
      void cleanup();
    });
  });
}
