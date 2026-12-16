import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryStorageProvider } from '../adapters/storage.js';
import { GuestRateLimiter } from '../lib/guest-rate-limiter.js';
import { InMemoryOperatorRepository } from '../repositories/operator.repository.js';
import { buildServer } from '../server.js';

describe('Fluxo público do convidado e upload seguro (/v1/guest)', () => {
  const appsToClose: Array<{ close: () => Promise<void> }> = [];

  afterEach(async () => {
    while (appsToClose.length > 0) {
      const app = appsToClose.pop();
      if (app) {
        await app.close();
      }
    }
  });

  async function setupGuestScenario(options?: {
    printEnabled?: boolean;
    ipMax?: number;
    eventMax?: number;
    maxUploadBytes?: number;
  }) {
    const repository = new InMemoryOperatorRepository();
    const storage = new MemoryStorageProvider();
    const guestRateLimiter = new GuestRateLimiter({
      maxPerIp: options?.ipMax ?? 50,
      maxPerEvent: options?.eventMax ?? 100,
      windowSeconds: 60,
    });

    const app = buildServer({
      repository,
      storage,
      guestRateLimiter,
      generationQueue: {
        enqueue: async () => {},
        close: async () => {},
      },
      maxUploadBytes: options?.maxUploadBytes ?? 10 * 1024 * 1024,
      maxImageDimension: 1200,
      authRateLimitMax: 100,
      authConfig: {
        accessSecret: 'test-access-secret-com-32-caracteres-min',
        refreshSecret: 'test-refresh-secret-com-32-caracteres-min',
      },
    });
    appsToClose.push(app);

    const reg = await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: {
        name: 'Operador Festa',
        email: 'operador@festatoon.local',
        password: 'senha-segura-123',
      },
    });
    const { accessToken } = reg.json() as { accessToken: string };

    const createEv = await app.inject({
      method: 'POST',
      url: '/v1/events',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: {
        name: 'Aniversário 30 Anos',
        printEnabled: options?.printEnabled ?? false,
      },
    });
    const { event } = createEv.json() as {
      event: { id: string; shortCode: string; consentVersion: string };
    };

    return { app, repository, storage, event };
  }

  async function createJpegWithExif(): Promise<Buffer> {
    return sharp({
      create: {
        width: 1800,
        height: 1200,
        channels: 3,
        background: { r: 245, g: 180, b: 120 },
      },
    })
      .jpeg({ quality: 90 })
      .withExif({
        IFD0: { Make: 'CelularTeste' },
        IFD3: { GPSLatitudeRef: 'S', GPSLongitudeRef: 'W' },
      })
      .toBuffer();
  }

  it('executa presign -> upload -> sanitização sem EXIF -> criação do Job uploaded e tracking', async () => {
    const { app, repository, storage, event } = await setupGuestScenario({ printEnabled: true });
    const selfieWithExif = await createJpegWithExif();

    const presignRes = await app.inject({
      method: 'POST',
      url: `/v1/guest/events/${event.shortCode}/uploads/presign`,
      payload: {
        contentType: 'image/jpeg',
        sizeBytes: selfieWithExif.length,
      },
    });
    expect(presignRes.statusCode).toBe(200);
    const presign = presignRes.json() as {
      uploadUrl: string;
      stagingKey: string;
    };
    const parsedUploadUrl = new URL(presign.uploadUrl);
    const uploadPath = `${parsedUploadUrl.pathname}${parsedUploadUrl.search}`;

    const putRes = await app.inject({
      method: 'PUT',
      url: uploadPath,
      headers: { 'content-type': 'image/jpeg' },
      payload: selfieWithExif,
    });
    expect(putRes.statusCode).toBe(200);

    const jobRes = await app.inject({
      method: 'POST',
      url: `/v1/guest/events/${event.shortCode}/jobs`,
      payload: {
        stagingKey: presign.stagingKey,
        guestName: 'Mariana Souza',
        guestMessage: 'Parabéns!',
        copies: 3,
        consentAccepted: true,
        consentVersion: event.consentVersion,
      },
    });

    expect(jobRes.statusCode).toBe(201);
    const created = jobRes.json() as {
      jobId: string;
      status: string;
      copies: number;
      deliveryToken: string;
      trackingUrl: string;
    };
    expect(created.status).toBe('uploaded');
    expect(created.copies).toBe(3);
    expect(created.trackingUrl).toBe(`/c/${created.deliveryToken}`);

    // Staging precisa ter sido removido e apenas a chave definitiva aleatória deve existir no storage
    expect(await storage.getObject(presign.stagingKey)).toBeNull();
    const savedJob = await repository.findJobByDeliveryToken(created.deliveryToken);
    expect(savedJob?.selfieKey).toBeTruthy();

    const storedImage = await storage.getObject(savedJob!.selfieKey!);
    expect(storedImage).not.toBeNull();
    const storedMeta = await sharp(storedImage!).metadata();
    expect(storedMeta.exif).toBeUndefined();
    expect(storedMeta.width).toBe(1200);

    const trackRes = await app.inject({
      method: 'GET',
      url: `/v1/guest/jobs/${created.deliveryToken}`,
    });
    expect(trackRes.statusCode).toBe(200);
    const trackBody = trackRes.json() as { job: { status: string; guestName: string } };
    expect(trackBody.job.status).toBe('uploaded');
    expect(trackBody.job.guestName).toBe('Mariana Souza');
  });

  it('rejeita envio sem aceite LGPD ou com arquivo de magic bytes falsos limpando o staging', async () => {
    const { app, storage, event } = await setupGuestScenario({ printEnabled: false });
    const fakePayload = Buffer.from('NOT_AN_IMAGE_PAYLOAD_123456', 'utf8');

    const presignRes = await app.inject({
      method: 'POST',
      url: `/v1/guest/events/${event.shortCode}/uploads/presign`,
      payload: { contentType: 'image/jpeg', sizeBytes: fakePayload.length },
    });
    const presign = presignRes.json() as { uploadUrl: string; stagingKey: string };

    const parsedFakeUrl = new URL(presign.uploadUrl);
    await app.inject({
      method: 'PUT',
      url: `${parsedFakeUrl.pathname}${parsedFakeUrl.search}`,
      headers: { 'content-type': 'image/jpeg' },
      payload: fakePayload,
    });

    const noConsentRes = await app.inject({
      method: 'POST',
      url: `/v1/guest/events/${event.shortCode}/jobs`,
      payload: {
        stagingKey: presign.stagingKey,
        guestName: 'Sem Consentimento',
        consentAccepted: false,
        consentVersion: event.consentVersion,
      },
    });
    expect(noConsentRes.statusCode).toBe(400);

    const fakeFileRes = await app.inject({
      method: 'POST',
      url: `/v1/guest/events/${event.shortCode}/jobs`,
      payload: {
        stagingKey: presign.stagingKey,
        guestName: 'Arquivo Falso',
        consentAccepted: true,
        consentVersion: event.consentVersion,
      },
    });
    expect(fakeFileRes.statusCode).toBe(400);
    expect(await storage.getObject(presign.stagingKey)).toBeNull();
  });

  it('força copies=1 quando printEnabled é false e aplica rate limit por IP e por evento', async () => {
    const { app, storage, event } = await setupGuestScenario({
      printEnabled: false,
      ipMax: 2,
      eventMax: 3,
    });
    const selfie = await createJpegWithExif();

    // 1. Upload e job válido tentando pedir 4 cópias quando printEnabled=false
    const p1 = (
      await app.inject({
        method: 'POST',
        url: `/v1/guest/events/${event.shortCode}/uploads/presign`,
        remoteAddress: '10.0.0.1',
        payload: { contentType: 'image/jpeg', sizeBytes: selfie.length },
      })
    ).json() as { uploadUrl: string; stagingKey: string };

    const parsedP1Url = new URL(p1.uploadUrl);
    await app.inject({
      method: 'PUT',
      url: `${parsedP1Url.pathname}${parsedP1Url.search}`,
      headers: { 'content-type': 'image/jpeg' },
      payload: selfie,
    });

    const j1 = await app.inject({
      method: 'POST',
      url: `/v1/guest/events/${event.shortCode}/jobs`,
      remoteAddress: '10.0.0.1',
      payload: {
        stagingKey: p1.stagingKey,
        guestName: 'Pedro Lima',
        copies: 4,
        consentAccepted: true,
        consentVersion: event.consentVersion,
      },
    });
    expect(j1.statusCode).toBe(201);
    expect((j1.json() as { copies: number }).copies).toBe(1);
    expect(storage.listKeys()).toHaveLength(1);

    // 2. Próxima chamada do mesmo IP estoura ipMax=2 (presign + job já consumiram 2)
    const ipBlocked = await app.inject({
      method: 'POST',
      url: `/v1/guest/events/${event.shortCode}/uploads/presign`,
      remoteAddress: '10.0.0.1',
      payload: { contentType: 'image/jpeg', sizeBytes: selfie.length },
    });
    expect(ipBlocked.statusCode).toBe(429);

    // 3. Outro IP consome a 3ª cota do evento (eventMax=3) e o próximo IP recebe 429 do evento
    const ip2Ok = await app.inject({
      method: 'POST',
      url: `/v1/guest/events/${event.shortCode}/uploads/presign`,
      remoteAddress: '10.0.0.2',
      payload: { contentType: 'image/jpeg', sizeBytes: selfie.length },
    });
    expect(ip2Ok.statusCode).toBe(200);

    const eventBlocked = await app.inject({
      method: 'POST',
      url: `/v1/guest/events/${event.shortCode}/uploads/presign`,
      remoteAddress: '10.0.0.3',
      payload: { contentType: 'image/jpeg', sizeBytes: selfie.length },
    });
    expect(eventBlocked.statusCode).toBe(429);
  });
});
