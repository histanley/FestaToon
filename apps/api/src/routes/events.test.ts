import { afterEach, describe, expect, it } from 'vitest';
import { InMemoryOperatorRepository } from '../repositories/operator.repository.js';
import { buildServer } from '../server.js';

describe('CRUD de Eventos e Autorização por Owner (/v1/events)', () => {
  const appsToClose: Array<{ close: () => Promise<void> }> = [];

  afterEach(async () => {
    while (appsToClose.length > 0) {
      const app = appsToClose.pop();
      if (app) {
        await app.close();
      }
    }
  });

  async function setupTwoOwners() {
    const app = buildServer({
      repository: new InMemoryOperatorRepository(),
      authRateLimitMax: 100,
      authConfig: {
        accessSecret: 'test-access-secret-com-32-caracteres-min',
        refreshSecret: 'test-refresh-secret-com-32-caracteres-min',
      },
    });
    appsToClose.push(app);

    const regA = await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: {
        name: 'Operador A',
        email: 'owner-a@festatoon.local',
        password: 'senha-segura-a',
      },
    });
    const regB = await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: {
        name: 'Operador B',
        email: 'owner-b@festatoon.local',
        password: 'senha-segura-b',
      },
    });

    const ownerA = regA.json() as { accessToken: string; owner: { id: string } };
    const ownerB = regB.json() as { accessToken: string; owner: { id: string } };

    return { app, ownerA, ownerB };
  }

  it('bloqueia acesso sem autenticação com HTTP 401', async () => {
    const { app } = await setupTwoOwners();

    const response = await app.inject({
      method: 'GET',
      url: '/v1/events',
    });

    expect(response.statusCode).toBe(401);
  });

  it('cria evento com shortCode aleatório e printEnabled=false por padrão e executa CRUD completo', async () => {
    const { app, ownerA } = await setupTwoOwners();

    const createResponse = await app.inject({
      method: 'POST',
      url: '/v1/events',
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
      payload: {
        name: 'Casamento Juliana e Marcos',
        retentionDays: 14,
        theme: 'comic-bold',
      },
    });

    expect(createResponse.statusCode).toBe(201);
    const created = (
      createResponse.json() as {
        event: {
          id: string;
          ownerId: string;
          name: string;
          shortCode: string;
          printEnabled: boolean;
          retentionDays: number;
          theme: string;
        };
      }
    ).event;

    expect(created.ownerId).toBe(ownerA.owner.id);
    expect(created.name).toBe('Casamento Juliana e Marcos');
    expect(created.shortCode).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(created.printEnabled).toBe(false);
    expect(created.retentionDays).toBe(14);
    expect(created.theme).toBe('comic-bold');

    const updateResponse = await app.inject({
      method: 'PATCH',
      url: `/v1/events/${created.id}`,
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
      payload: {
        printEnabled: true,
        retentionDays: 30,
      },
    });

    expect(updateResponse.statusCode).toBe(200);
    const updated = (
      updateResponse.json() as { event: { printEnabled: boolean; retentionDays: number } }
    ).event;
    expect(updated.printEnabled).toBe(true);
    expect(updated.retentionDays).toBe(30);

    const deleteResponse = await app.inject({
      method: 'DELETE',
      url: `/v1/events/${created.id}`,
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
    });
    expect(deleteResponse.statusCode).toBe(204);

    const afterDelete = await app.inject({
      method: 'GET',
      url: `/v1/events/${created.id}`,
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
    });
    expect(afterDelete.statusCode).toBe(404);
  });

  it('impede que um Owner acesse, liste, edite ou exclua eventos de outro Owner', async () => {
    const { app, ownerA, ownerB } = await setupTwoOwners();

    const createAResponse = await app.inject({
      method: 'POST',
      url: '/v1/events',
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
      payload: {
        name: 'Evento Privado do Operador A',
      },
    });
    const eventA = (createAResponse.json() as { event: { id: string } }).event;

    const listB = await app.inject({
      method: 'GET',
      url: '/v1/events',
      headers: { authorization: `Bearer ${ownerB.accessToken}` },
    });
    expect(listB.statusCode).toBe(200);
    expect((listB.json() as { events: unknown[] }).events).toHaveLength(0);

    const getB = await app.inject({
      method: 'GET',
      url: `/v1/events/${eventA.id}`,
      headers: { authorization: `Bearer ${ownerB.accessToken}` },
    });
    expect(getB.statusCode).toBe(403);

    const patchB = await app.inject({
      method: 'PATCH',
      url: `/v1/events/${eventA.id}`,
      headers: { authorization: `Bearer ${ownerB.accessToken}` },
      payload: { name: 'Tentativa Invasão' },
    });
    expect(patchB.statusCode).toBe(403);

    const deleteB = await app.inject({
      method: 'DELETE',
      url: `/v1/events/${eventA.id}`,
      headers: { authorization: `Bearer ${ownerB.accessToken}` },
    });
    expect(deleteB.statusCode).toBe(403);

    const getAAfter = await app.inject({
      method: 'GET',
      url: `/v1/events/${eventA.id}`,
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
    });
    expect(getAAfter.statusCode).toBe(200);
    expect((getAAfter.json() as { event: { name: string } }).event.name).toBe(
      'Evento Privado do Operador A',
    );
  });
});
