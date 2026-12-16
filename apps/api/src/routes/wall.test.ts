import { MockCaricatureProvider, MockModerationProvider } from '@festatoon/ai-provider';
import type { WallEvent } from '@festatoon/shared';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { InMemoryOperatorRepository } from '../repositories/operator.repository.js';
import { buildServer } from '../server.js';

describe('Telão ao vivo (/v1/wall) e controles do mural pelo operador', () => {
  const appsToClose: Array<{ close: () => Promise<void> }> = [];

  afterEach(async () => {
    while (appsToClose.length > 0) {
      const app = appsToClose.pop();
      if (app) {
        await app.close();
      }
    }
  });

  async function setupScenario() {
    const repository = new InMemoryOperatorRepository();
    const emitted: WallEvent[] = [];

    const app = buildServer({
      repository,
      moderationProvider: new MockModerationProvider({ delayMs: 0 }),
      caricatureProvider: new MockCaricatureProvider({ delayMs: 0 }),
      jobMaxRetries: 0,
      authRateLimitMax: 100,
      authConfig: {
        accessSecret: 'test-access-secret-com-32-caracteres-min',
        refreshSecret: 'test-refresh-secret-com-32-caracteres-min',
      },
    });
    appsToClose.push(app);

    const registerOwner = async (name: string, email: string) => {
      const res = await app.inject({
        method: 'POST',
        url: '/v1/auth/register',
        payload: { name, email, password: 'senha-segura-123' },
      });
      return res.json() as { accessToken: string; owner: { id: string } };
    };

    const ownerA = await registerOwner('Operador A', 'wall-a@festatoon.local');
    const ownerB = await registerOwner('Operador B', 'wall-b@festatoon.local');

    const evRes = await app.inject({
      method: 'POST',
      url: '/v1/events',
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
      payload: { name: 'Festa do Telão M5' },
    });
    const { event } = evRes.json() as { event: { id: string; shortCode: string } };

    return { app, repository, ownerA, ownerB, event, emitted };
  }

  async function sendGuestSelfie(
    app: ReturnType<typeof buildServer>,
    shortCode: string,
    guestName: string,
  ) {
    const selfie = await sharp({
      create: { width: 120, height: 120, channels: 3, background: { r: 220, g: 160, b: 120 } },
    })
      .jpeg()
      .toBuffer();

    const presignRes = await app.inject({
      method: 'POST',
      url: `/v1/guest/events/${shortCode}/uploads/presign`,
      payload: { contentType: 'image/jpeg', sizeBytes: selfie.length },
    });
    const presign = presignRes.json() as { uploadUrl: string; stagingKey: string };
    const uploadUrl = new URL(presign.uploadUrl);

    await app.inject({
      method: 'PUT',
      url: `${uploadUrl.pathname}${uploadUrl.search}`,
      headers: { 'content-type': 'image/jpeg' },
      payload: selfie,
    });

    const jobRes = await app.inject({
      method: 'POST',
      url: `/v1/guest/events/${shortCode}/jobs`,
      payload: {
        stagingKey: presign.stagingKey,
        guestName,
        guestMessage: `Olá de ${guestName}!`,
        consentAccepted: true,
        consentVersion: 'v1.0',
      },
    });
    return jobRes.json() as { jobId: string; deliveryToken: string };
  }

  async function waitUntilReady(
    repository: InMemoryOperatorRepository,
    jobIds: string[],
  ): Promise<void> {
    for (let i = 0; i < 40; i += 1) {
      const jobs = await Promise.all(jobIds.map((id) => repository.findJobById(id)));
      if (jobs.every((job) => job?.status === 'ready')) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
  }

  it('cria dispositivo com código de 8 caracteres, pareia TV e lista mural atualizado', async () => {
    const { app, repository, event, ownerA } = await setupScenario();

    const createDeviceRes = await app.inject({
      method: 'POST',
      url: `/v1/events/${event.id}/wall-devices`,
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
      payload: { name: 'TV Salão Principal' },
    });
    expect(createDeviceRes.statusCode).toBe(201);
    const { device } = createDeviceRes.json() as {
      device: { id: string; deviceCode: string; status: string };
    };
    expect(device.deviceCode).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(device.status).toBe('offline');

    const pairRes = await app.inject({
      method: 'POST',
      url: '/v1/wall/pair',
      payload: { code: device.deviceCode.toLowerCase() },
    });
    expect(pairRes.statusCode).toBe(200);
    const pairBody = pairRes.json() as {
      device: { status: string; deviceCode: string };
      event: { shortCode: string };
      items: unknown[];
      streamPath: string;
    };
    expect(pairBody.device.status).toBe('online');
    expect(pairBody.event.shortCode).toBe(event.shortCode);
    expect(pairBody.streamPath).toBe(`/v1/events/${device.deviceCode}/stream`);

    const j1 = await sendGuestSelfie(app, event.shortCode, 'Convidado 1');
    await waitUntilReady(repository, [j1.jobId]);

    const stateRes = await app.inject({
      method: 'GET',
      url: `/v1/wall/${device.deviceCode}/state`,
    });
    expect(stateRes.statusCode).toBe(200);
    const stateBody = stateRes.json() as {
      items: Array<{ jobId: string; guestName: string; colorUrl: string }>;
    };
    expect(stateBody.items).toHaveLength(1);
    expect(stateBody.items[0]?.jobId).toBe(j1.jobId);
    expect(stateBody.items[0]?.guestName).toBe('Convidado 1');
  });

  it('permite mover e remover caricaturas do mural em um toque e bloqueia outro Owner (403)', async () => {
    const { app, repository, event, ownerA, ownerB } = await setupScenario();

    const j1 = await sendGuestSelfie(app, event.shortCode, 'Ana');
    const j2 = await sendGuestSelfie(app, event.shortCode, 'Bruno');
    await waitUntilReady(repository, [j1.jobId, j2.jobId]);

    const initialListRes = await app.inject({
      method: 'GET',
      url: `/v1/events/${event.id}/wall/items`,
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
    });
    expect(initialListRes.statusCode).toBe(200);
    const initialIds = (
      initialListRes.json() as { items: Array<{ jobId: string }> }
    ).items.map((item) => item.jobId);
    expect(initialIds).toHaveLength(2);

    const secondId = initialIds[1]!;
    const moveTopRes = await app.inject({
      method: 'PATCH',
      url: `/v1/events/${event.id}/wall/items/${secondId}`,
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
      payload: { action: 'move', direction: 'top' },
    });
    expect(moveTopRes.statusCode).toBe(200);
    const reorderedIds = (
      moveTopRes.json() as { items: Array<{ jobId: string }> }
    ).items.map((item) => item.jobId);
    expect(reorderedIds[0]).toBe(secondId);

    // Owner B não pode controlar dispositivos nem mural de Owner A
    const crossDeviceRes = await app.inject({
      method: 'POST',
      url: `/v1/events/${event.id}/wall-devices`,
      headers: { authorization: `Bearer ${ownerB.accessToken}` },
      payload: { name: 'TV Invasora' },
    });
    expect(crossDeviceRes.statusCode).toBe(403);

    const crossRemoveRes = await app.inject({
      method: 'PATCH',
      url: `/v1/events/${event.id}/wall/items/${j1.jobId}`,
      headers: { authorization: `Bearer ${ownerB.accessToken}` },
      payload: { action: 'remove' },
    });
    expect(crossRemoveRes.statusCode).toBe(403);

    // Owner A remove do mural sem apagar a entrega digital do convidado
    const removeRes = await app.inject({
      method: 'PATCH',
      url: `/v1/events/${event.id}/wall/items/${j2.jobId}`,
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
      payload: { action: 'remove' },
    });
    expect(removeRes.statusCode).toBe(200);
    const remainingIds = (
      removeRes.json() as { items: Array<{ jobId: string }> }
    ).items.map((item) => item.jobId);
    expect(remainingIds).not.toContain(j2.jobId);

    const guestTrackingRes = await app.inject({
      method: 'GET',
      url: `/v1/guest/jobs/${j2.deliveryToken}`,
    });
    expect(guestTrackingRes.statusCode).toBe(200);

    const printedRes = await app.inject({
      method: 'POST',
      url: `/v1/wall/${event.shortCode}/jobs/${j1.jobId}/printed`,
    });
    expect(printedRes.statusCode).toBe(200);
    expect((printedRes.json() as { status: string }).status).toBe('printed');

    const printedIdempotentRes = await app.inject({
      method: 'POST',
      url: `/v1/wall/${event.shortCode}/jobs/${j1.jobId}/printed`,
    });
    expect(printedIdempotentRes.statusCode).toBe(200);
  });
});
