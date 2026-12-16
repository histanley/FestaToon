import { MockCaricatureProvider, MockModerationProvider } from '@festatoon/ai-provider';
import type { WallEvent } from '@festatoon/shared';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { InMemoryOperatorRepository } from '../repositories/operator.repository.js';
import { buildServer } from '../server.js';

async function collectSseEvents(
  url: string,
  stopPredicate: (events: WallEvent[]) => boolean,
  timeoutMs = 5000,
): Promise<{ events: WallEvent[]; abort: () => void }> {
  const controller = new AbortController();
  const response = await fetch(url, { signal: controller.signal });
  if (!response.ok || !response.body) {
    throw new Error(`Falha ao conectar no SSE ${url}: ${response.status}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const events: WallEvent[] = [];
  let buffer = '';

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const remaining = Math.max(50, deadline - Date.now());
    const readPromise = reader.read();
    const timeoutPromise = new Promise<{ done: true; value: undefined }>((resolve) => {
      setTimeout(() => resolve({ done: true, value: undefined }), remaining);
    });

    const { done, value } = await Promise.race([readPromise, timeoutPromise]);
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';

    for (const frame of frames) {
      const dataLine = frame.split('\n').find((line) => line.startsWith('data: '));
      if (!dataLine) {
        continue;
      }
      const parsed = JSON.parse(dataLine.slice('data: '.length)) as WallEvent;
      events.push(parsed);
      if (stopPredicate(events)) {
        controller.abort();
        return { events, abort: () => controller.abort() };
      }
    }
  }

  controller.abort();
  return { events, abort: () => controller.abort() };
}

describe('Stream SSE por evento (/v1/events/:code/stream)', () => {
  const appsToClose: Array<{ close: () => Promise<void> }> = [];

  afterEach(async () => {
    while (appsToClose.length > 0) {
      const app = appsToClose.pop();
      if (app) {
        await app.close();
      }
    }
  });

  it('emite job.ready, job.rejected e job.failed em tempo real isolados por evento', async () => {
    const app = buildServer({
      repository: new InMemoryOperatorRepository(),
      moderationProvider: new MockModerationProvider({ delayMs: 5 }),
      caricatureProvider: new MockCaricatureProvider({ delayMs: 10 }),
      jobMaxRetries: 0,
      authRateLimitMax: 100,
      streamHeartbeatIntervalMs: 10_000,
      authConfig: {
        accessSecret: 'test-access-secret-com-32-caracteres-min',
        refreshSecret: 'test-refresh-secret-com-32-caracteres-min',
      },
    });
    appsToClose.push(app);

    const address = await app.listen({ port: 0, host: '127.0.0.1' });

    const reg = await fetch(`${address}/v1/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Operador SSE',
        email: 'sse@festatoon.local',
        password: 'senha-segura-123',
      }),
    });
    const { accessToken } = (await reg.json()) as { accessToken: string };

    const createEvent = async (name: string) => {
      const res = await fetch(`${address}/v1/events`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ name }),
      });
      return ((await res.json()) as { event: { shortCode: string } }).event;
    };

    const eventA = await createEvent('Evento A SSE');
    const eventB = await createEvent('Evento B Isolado');

    const selfie = await sharp({
      create: { width: 120, height: 120, channels: 3, background: { r: 180, g: 120, b: 90 } },
    })
      .jpeg()
      .toBuffer();

    const streamA = collectSseEvents(
      `${address}/v1/events/${eventA.shortCode}/stream`,
      (events) =>
        events.some((e) => e.type === 'job.ready') &&
        events.some((e) => e.type === 'job.rejected') &&
        events.some((e) => e.type === 'job.failed'),
    );

    const streamB = collectSseEvents(
      `${address}/v1/events/${eventB.shortCode}/stream`,
      () => false,
      700,
    );

    // Garante que as conexões SSE já abriram antes de submeter jobs
    await new Promise((resolve) => setTimeout(resolve, 100));

    const submitJob = async (guestName: string, guestMessage?: string) => {
      const presignRes = await fetch(
        `${address}/v1/guest/events/${eventA.shortCode}/uploads/presign`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ contentType: 'image/jpeg', sizeBytes: selfie.length }),
        },
      );
      const presign = (await presignRes.json()) as {
        uploadUrl: string;
        stagingKey: string;
        requiredHeaders: Record<string, string>;
      };

      await fetch(presign.uploadUrl, {
        method: 'PUT',
        headers: presign.requiredHeaders,
        body: selfie,
      });

      const jobRes = await fetch(`${address}/v1/guest/events/${eventA.shortCode}/jobs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          stagingKey: presign.stagingKey,
          guestName,
          guestMessage,
          consentAccepted: true,
          consentVersion: 'v1.0',
        }),
      });
      expect(jobRes.status).toBe(201);
    };

    await submitJob('Convidado Aprovado', 'Tudo ótimo!');
    await submitJob('Convidado Rejeitado', 'Texto [SIMULATE_REJECT]');
    await submitJob('Convidado Falha [SIMULATE_FAIL]');

    const [resultA, resultB] = await Promise.all([streamA, streamB]);
    const typesA = resultA.events.map((ev) => ev.type);

    expect(typesA).toContain('wall.heartbeat');
    expect(typesA).toContain('job.lineart_ready');
    expect(typesA).toContain('job.ready');
    expect(typesA).toContain('job.rejected');
    expect(typesA).toContain('job.failed');

    // Evento B não deve receber nenhum evento de job do Evento A
    expect(resultB.events.every((ev) => ev.type === 'wall.heartbeat')).toBe(true);
  });
});
