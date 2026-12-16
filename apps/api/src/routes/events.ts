import type { FastifyInstance } from 'fastify';
import { CreateEventSchema, UpdateEventSchema } from '@festatoon/shared';
import { generateShortCode } from '../lib/short-code.js';
import type { OperatorRepository } from '../repositories/operator.repository.js';
import type { AuthService } from '../services/auth.service.js';
import type { RetentionService } from '../services/retention.service.js';
import { requireAuthOwner } from './auth.js';

export interface EventRoutesOptions {
  repository: OperatorRepository;
  authService: AuthService;
  retentionService?: RetentionService;
}

const MAX_SHORT_CODE_ATTEMPTS = 8;

async function generateUniqueShortCode(repository: OperatorRepository): Promise<string> {
  for (let attempt = 0; attempt < MAX_SHORT_CODE_ATTEMPTS; attempt += 1) {
    const candidate = generateShortCode(8);
    const existing = await repository.findEventByShortCode(candidate);
    if (!existing) {
      return candidate;
    }
  }
  throw new Error('Não foi possível gerar um código curto exclusivo para o evento');
}

/**
 * Registra as rotas autenticadas de CRUD de eventos, estritamente isoladas por operador.
 */
export async function registerEventRoutes(
  app: FastifyInstance,
  options: EventRoutesOptions,
): Promise<void> {
  app.addHook('preHandler', async (request, reply) => {
    const owner = await requireAuthOwner(request, reply, options.authService);
    if (!owner) {
      return reply;
    }
  });

  app.get('/', async (request, reply) => {
    const owner = request.authOwner!;
    const events = await options.repository.listEventsByOwner(owner.id);
    return reply.status(200).send({ events });
  });

  app.post('/', async (request, reply) => {
    const owner = request.authOwner!;
    const parsed = CreateEventSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        message: parsed.error.issues[0]?.message ?? 'Dados inválidos para criar o evento',
        issues: parsed.error.issues,
      });
    }

    const shortCode = await generateUniqueShortCode(options.repository);
    const event = await options.repository.createEvent({
      ownerId: owner.id,
      name: parsed.data.name,
      shortCode,
      status: parsed.data.status,
      theme: parsed.data.theme,
      printEnabled: parsed.data.printEnabled,
      retentionDays: parsed.data.retentionDays,
    });

    return reply.status(201).send({ event });
  });

  app.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const owner = request.authOwner!;
    const event = await options.repository.findEventById(request.params.id);
    if (!event) {
      return reply.status(404).send({ message: 'Evento não encontrado' });
    }
    if (event.ownerId !== owner.id) {
      return reply.status(403).send({
        message: 'Você não tem permissão para acessar este evento',
      });
    }

    return reply.status(200).send({ event });
  });

  app.patch<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const owner = request.authOwner!;
    const existing = await options.repository.findEventById(request.params.id);
    if (!existing) {
      return reply.status(404).send({ message: 'Evento não encontrado' });
    }
    if (existing.ownerId !== owner.id) {
      return reply.status(403).send({
        message: 'Você não tem permissão para editar este evento',
      });
    }

    const parsed = UpdateEventSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        message: parsed.error.issues[0]?.message ?? 'Dados inválidos para atualizar o evento',
        issues: parsed.error.issues,
      });
    }

    const updated = await options.repository.updateEvent(existing.id, parsed.data);
    return reply.status(200).send({ event: updated });
  });

  app.delete<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const owner = request.authOwner!;
    const existing = await options.repository.findEventById(request.params.id);
    if (!existing) {
      return reply.status(404).send({ message: 'Evento não encontrado' });
    }
    if (existing.ownerId !== owner.id) {
      return reply.status(403).send({
        message: 'Você não tem permissão para excluir este evento',
      });
    }

    if (options.retentionService) {
      await options.retentionService.deleteEventWithAssets(existing.id);
    } else {
      await options.repository.deleteEvent(existing.id);
    }
    return reply.status(204).send();
  });
}
