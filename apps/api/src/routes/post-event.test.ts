import { MockCaricatureProvider, MockModerationProvider } from '@festatoon/ai-provider';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { MockEmailProvider } from '../adapters/email.js';
import { MemoryStorageProvider } from '../adapters/storage.js';
import { InMemoryOperatorRepository } from '../repositories/operator.repository.js';
import { buildServer } from '../server.js';

describe('Pós-evento M7: entrega por e-mail, galeria (.zip + mural PNG), consentimento e expurgo LGPD', () => {
  const appsToClose: Array<{ close: () => Promise<void> }> = [];

  afterEach(async () => {
    while (appsToClose.length > 0) {
      const app = appsToClose.pop();
      if (app) {
        await app.close();
      }
    }
  });

  async function setupPostEventScenario() {
    const repository = new InMemoryOperatorRepository();
    const storage = new MemoryStorageProvider();
    const emailProvider = new MockEmailProvider();

    const app = buildServer({
      repository,
      storage,
      emailProvider,
      moderationProvider: new MockModerationProvider({ delayMs: 0 }),
      caricatureProvider: new MockCaricatureProvider({ delayMs: 0 }),
      jobMaxRetries: 0,
      authRateLimitMax: 100,
      webPublicUrl: 'https://festatoon.exemplo.br',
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
        name: 'Operador Pós-Evento',
        email: 'post-a@festatoon.local',
        password: 'senha-segura-123',
      },
    });
    const ownerA = regA.json() as { accessToken: string; owner: { id: string } };

    const regB = await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: {
        name: 'Outro Operador',
        email: 'post-b@festatoon.local',
        password: 'senha-segura-123',
      },
    });
    const ownerB = regB.json() as { accessToken: string; owner: { id: string } };

    const evRes = await app.inject({
      method: 'POST',
      url: '/v1/events',
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
      payload: {
        name: 'Casamento Ana & Pedro',
        theme: 'watercolor-party',
        retentionDays: 7,
      },
    });
    const { event } = evRes.json() as { event: { id: string; shortCode: string } };

    return { app, repository, storage, emailProvider, ownerA, ownerB, event };
  }

  async function submitAndWaitReady(params: {
    app: ReturnType<typeof buildServer>;
    repository: InMemoryOperatorRepository;
    shortCode: string;
    guestName: string;
    guestMessage: string;
  }) {
    const selfie = await sharp({
      create: { width: 140, height: 140, channels: 3, background: { r: 210, g: 150, b: 110 } },
    })
      .jpeg()
      .toBuffer();

    const presignRes = await params.app.inject({
      method: 'POST',
      url: `/v1/guest/events/${params.shortCode}/uploads/presign`,
      payload: { contentType: 'image/jpeg', sizeBytes: selfie.length },
    });
    const presign = presignRes.json() as { uploadUrl: string; stagingKey: string };
    const uploadUrl = new URL(presign.uploadUrl);

    await params.app.inject({
      method: 'PUT',
      url: `${uploadUrl.pathname}${uploadUrl.search}`,
      headers: { 'content-type': 'image/jpeg' },
      payload: selfie,
    });

    const jobRes = await params.app.inject({
      method: 'POST',
      url: `/v1/guest/events/${params.shortCode}/jobs`,
      payload: {
        stagingKey: presign.stagingKey,
        guestName: params.guestName,
        guestMessage: params.guestMessage,
        consentAccepted: true,
        consentVersion: 'v1.0',
      },
    });
    const created = jobRes.json() as { jobId: string; deliveryToken: string };

    for (let i = 0; i < 20; i += 1) {
      const current = await params.repository.findJobById(created.jobId);
      if (current?.status === 'ready') {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 15));
    }

    return created;
  }

  it('permite baixar imagem em tamanho real, enviar por e-mail via provider e registrar consentimento por job', async () => {
    const { app, repository, emailProvider, event } = await setupPostEventScenario();
    const created = await submitAndWaitReady({
      app,
      repository,
      shortCode: event.shortCode,
      guestName: 'Carlos Souza',
      guestMessage: 'Muita alegria!',
    });

    const consent = await repository.findConsentByJobId(created.jobId);
    expect(consent).not.toBeNull();
    expect(consent?.consentVersion).toBe('v1.0');
    expect(consent?.accepted).toBe(true);

    const downloadRes = await app.inject({
      method: 'GET',
      url: `/v1/guest/jobs/${created.deliveryToken}/assets/color?download=1`,
    });
    expect(downloadRes.statusCode).toBe(200);
    expect(downloadRes.headers['content-type']).toContain('image/png');
    expect(downloadRes.headers['content-disposition']).toContain(
      `festatoon-${created.deliveryToken}-color.png`,
    );

    const invalidEmailRes = await app.inject({
      method: 'POST',
      url: `/v1/guest/jobs/${created.deliveryToken}/email`,
      payload: { email: 'nao-e-email' },
    });
    expect(invalidEmailRes.statusCode).toBe(400);

    const emailRes = await app.inject({
      method: 'POST',
      url: `/v1/guest/jobs/${created.deliveryToken}/email`,
      payload: { email: 'carlos@convidado.br' },
    });
    expect(emailRes.statusCode).toBe(200);
    const emailJson = emailRes.json() as { ok: boolean; sentTo: string };
    expect(emailJson.ok).toBe(true);
    expect(emailJson.sentTo).toBe('carlos@convidado.br');

    const sent = emailProvider.getSentEmails();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe('carlos@convidado.br');
    expect(sent[0]?.text).toContain(`/c/${created.deliveryToken}`);
    expect(sent[0]?.attachments).toHaveLength(1);
    expect(sent[0]?.attachments?.[0]?.filename).toBe(`festatoon-${created.deliveryToken}.png`);
  });

  it('exporta galeria em .zip, gera mural PNG de alta resolução e respeita isolamento de owner', async () => {
    const { app, repository, ownerA, ownerB, event } = await setupPostEventScenario();
    await submitAndWaitReady({
      app,
      repository,
      shortCode: event.shortCode,
      guestName: 'Convidado Um',
      guestMessage: 'Felicidades!',
    });
    await submitAndWaitReady({
      app,
      repository,
      shortCode: event.shortCode,
      guestName: 'Convidado Dois',
      guestMessage: 'Show!',
    });

    const forbiddenGallery = await app.inject({
      method: 'GET',
      url: `/v1/events/${event.id}/gallery`,
      headers: { authorization: `Bearer ${ownerB.accessToken}` },
    });
    expect(forbiddenGallery.statusCode).toBe(403);

    const galleryRes = await app.inject({
      method: 'GET',
      url: `/v1/events/${event.id}/gallery`,
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
    });
    expect(galleryRes.statusCode).toBe(200);
    const gallery = galleryRes.json() as { items: Array<{ guestName: string }>; consentsCount: number };
    expect(gallery.items).toHaveLength(2);
    expect(gallery.consentsCount).toBe(2);

    const zipRes = await app.inject({
      method: 'GET',
      url: `/v1/events/${event.id}/gallery/export.zip`,
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
    });
    expect(zipRes.statusCode).toBe(200);
    expect(zipRes.headers['content-type']).toBe('application/zip');
    expect(zipRes.headers['content-disposition']).toContain(`${event.shortCode}-galeria.zip`);
    // Assinatura padrão PKZIP: PK\x03\x04
    expect(zipRes.rawPayload.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));

    const muralRes = await app.inject({
      method: 'GET',
      url: `/v1/events/${event.id}/gallery/mural.png`,
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
    });
    expect(muralRes.statusCode).toBe(200);
    expect(muralRes.headers['content-type']).toBe('image/png');
    const muralMeta = await sharp(muralRes.rawPayload).metadata();
    expect(muralMeta.width).toBe(2400);
    expect(muralMeta.height).toBeGreaterThanOrEqual(1600);
  }, 15_000);

  it('critério de aceite: apagar tudo do evento e excluir evento removem todos os arquivos do storage e dados pessoais do banco', async () => {
    const { app, repository, storage, ownerA, ownerB, event } = await setupPostEventScenario();
    const created = await submitAndWaitReady({
      app,
      repository,
      shortCode: event.shortCode,
      guestName: 'Juliana Costa',
      guestMessage: 'Adorei!',
    });

    expect(storage.listKeys().length).toBeGreaterThanOrEqual(3);
    expect(await repository.listJobsByEvent(event.id)).toHaveLength(1);
    expect(await repository.listConsentsByEvent(event.id)).toHaveLength(1);

    const forbiddenPurge = await app.inject({
      method: 'POST',
      url: `/v1/events/${event.id}/purge`,
      headers: { authorization: `Bearer ${ownerB.accessToken}` },
    });
    expect(forbiddenPurge.statusCode).toBe(403);

    const purgeRes = await app.inject({
      method: 'POST',
      url: `/v1/events/${event.id}/purge`,
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
    });
    expect(purgeRes.statusCode).toBe(200);
    const { result } = purgeRes.json() as {
      result: { deletedStorageKeys: number; removedJobs: number; removedConsents: number };
    };
    expect(result.deletedStorageKeys).toBeGreaterThanOrEqual(3);
    expect(result.removedJobs).toBe(1);
    expect(result.removedConsents).toBe(1);

    // Storage completamente limpo e dados pessoais removidos do banco
    expect(storage.listKeys()).toHaveLength(0);
    expect(await repository.findJobById(created.jobId)).toBeNull();
    expect(await repository.findConsentByJobId(created.jobId)).toBeNull();
    expect(await repository.listJobsByEvent(event.id)).toHaveLength(0);
    expect(await repository.listConsentsByEvent(event.id)).toHaveLength(0);

    // Mesmo após novo envio ou exclusão direta do evento, DELETE /v1/events/:id apaga storage + banco
    await app.inject({
      method: 'PATCH',
      url: `/v1/events/${event.id}`,
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
      payload: { status: 'live' },
    });
    const second = await submitAndWaitReady({
      app,
      repository,
      shortCode: event.shortCode,
      guestName: 'Bruno Alves',
      guestMessage: 'Top!',
    });
    expect(storage.listKeys().length).toBeGreaterThanOrEqual(3);

    const deleteRes = await app.inject({
      method: 'DELETE',
      url: `/v1/events/${event.id}`,
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
    });
    expect(deleteRes.statusCode).toBe(204);
    expect(storage.listKeys()).toHaveLength(0);
    expect(await repository.findEventById(event.id)).toBeNull();
    expect(await repository.findJobById(second.jobId)).toBeNull();
    expect(await repository.findConsentByJobId(second.jobId)).toBeNull();
  });
});
