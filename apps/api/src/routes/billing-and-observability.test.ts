import { MockCaricatureProvider, MockModerationProvider } from '@festatoon/ai-provider';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryStorageProvider } from '../adapters/storage.js';
import { InMemoryOperatorRepository } from '../repositories/operator.repository.js';
import { buildServer } from '../server.js';
import { MetricsRegistry } from '../services/metrics.service.js';

describe('Produção M8: créditos, pacotes mock, marca d’água DEMO, bloqueio sem saldo e observabilidade', () => {
  const appsToClose: Array<{ close: () => Promise<void> }> = [];

  afterEach(async () => {
    while (appsToClose.length > 0) {
      const app = appsToClose.pop();
      if (app) {
        await app.close();
      }
    }
  });

  async function setupScenario(options?: { initialCredits?: number; failReadiness?: boolean }) {
    const repository = new InMemoryOperatorRepository();
    const storage = new MemoryStorageProvider();
    const metrics = new MetricsRegistry();

    const app = buildServer({
      repository,
      storage,
      metrics,
      moderationProvider: new MockModerationProvider({ delayMs: 5 }),
      caricatureProvider: new MockCaricatureProvider({ delayMs: 5 }),
      jobMaxRetries: 0,
      authRateLimitMax: 100,
      readinessChecks: options?.failReadiness
        ? [{ name: 'postgres', check: async () => false }]
        : [{ name: 'postgres', check: async () => true }],
      authConfig: {
        accessSecret: 'test-access-secret-com-32-caracteres-min',
        refreshSecret: 'test-refresh-secret-com-32-caracteres-min',
        initialOwnerCredits: options?.initialCredits ?? 2,
      },
    });
    appsToClose.push(app);

    const regA = await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: {
        name: 'Operador Billing A',
        email: 'billing-a@festatoon.local',
        password: 'senha-segura-123',
      },
    });
    const ownerA = regA.json() as { accessToken: string; owner: { id: string } };

    const regB = await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: {
        name: 'Operador Billing B',
        email: 'billing-b@festatoon.local',
        password: 'senha-segura-123',
      },
    });
    const ownerB = regB.json() as { accessToken: string; owner: { id: string } };

    const evRes = await app.inject({
      method: 'POST',
      url: '/v1/events',
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
      payload: { name: 'Festa Produção M8' },
    });
    const { event } = evRes.json() as { event: { id: string; shortCode: string } };

    return { app, repository, storage, metrics, ownerA, ownerB, event };
  }

  async function submitSelfieAndWait(params: {
    app: ReturnType<typeof buildServer>;
    repository: InMemoryOperatorRepository;
    shortCode: string;
    guestName: string;
    guestMessage?: string;
  }) {
    const selfie = await sharp({
      create: { width: 120, height: 120, channels: 3, background: { r: 220, g: 165, b: 125 } },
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

    if (jobRes.statusCode !== 201) {
      return { statusCode: jobRes.statusCode, body: jobRes.json() as { message: string } };
    }

    const created = jobRes.json() as { jobId: string; deliveryToken: string };
    for (let i = 0; i < 30; i += 1) {
      const current = await params.repository.findJobById(created.jobId);
      if (
        current &&
        (current.status === 'ready' ||
          current.status === 'rejected' ||
          current.status === 'failed')
      ) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 15));
    }

    return { statusCode: 201, created };
  }

  it('bloqueia geração sem saldo (HTTP 402) e mantém saldo isolado por operador', async () => {
    const { app, repository, ownerA, ownerB, event } = await setupScenario({ initialCredits: 1 });

    // 1º envio consome o único crédito disponível (1 -> 0)
    const first = await submitSelfieAndWait({
      app,
      repository,
      shortCode: event.shortCode,
      guestName: 'Primeiro Convidado',
    });
    expect(first.statusCode).toBe(201);
    expect(await repository.getOwnerCreditBalance(ownerA.owner.id)).toBe(0);

    // 2º envio com saldo zero deve ser bloqueado na borda com HTTP 402
    const blocked = await submitSelfieAndWait({
      app,
      repository,
      shortCode: event.shortCode,
      guestName: 'Segundo Convidado',
    });
    expect(blocked.statusCode).toBe(402);

    // Operador B continua com seu próprio saldo independente
    const summaryB = await app.inject({
      method: 'GET',
      url: '/v1/billing/summary',
      headers: { authorization: `Bearer ${ownerB.accessToken}` },
    });
    expect(summaryB.statusCode).toBe(200);
    const jsonB = summaryB.json() as { balance: number; isDemoMode: boolean };
    expect(jsonB.balance).toBe(1);
    expect(jsonB.isDemoMode).toBe(true);
  });

  it('aplica marca d’água DEMO antes da compra e remove após compra de pacote mock', async () => {
    const { app, repository, storage, ownerA, event } = await setupScenario({ initialCredits: 5 });

    const beforePurchaseSummary = await app.inject({
      method: 'GET',
      url: '/v1/billing/summary',
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
    });
    expect(beforePurchaseSummary.statusCode).toBe(200);
    const beforeJson = beforePurchaseSummary.json() as {
      balance: number;
      isDemoMode: boolean;
      hasPurchasedCredits: boolean;
      packages: Array<{ id: string }>;
    };
    expect(beforeJson.isDemoMode).toBe(true);
    expect(beforeJson.hasPurchasedCredits).toBe(false);
    expect(beforeJson.packages.length).toBeGreaterThanOrEqual(3);

    // Geração em modo DEMO
    const demoSubmission = await submitSelfieAndWait({
      app,
      repository,
      shortCode: event.shortCode,
      guestName: 'Convidado Demo',
    });
    expect(demoSubmission.statusCode).toBe(201);
    const demoJob = await repository.findJobById(demoSubmission.created!.jobId);
    const demoColorBuffer = await storage.getObject(demoJob!.colorKey!);
    expect(demoColorBuffer).not.toBeNull();

    // Compra pacote de créditos simulado (mock)
    const purchaseRes = await app.inject({
      method: 'POST',
      url: '/v1/billing/purchase',
      headers: { authorization: `Bearer ${ownerA.accessToken}` },
      payload: { packageId: 'party-150' },
    });
    expect(purchaseRes.statusCode).toBe(201);
    const purchaseJson = purchaseRes.json() as {
      balance: number;
      isDemoMode: boolean;
      hasPurchasedCredits: boolean;
      payment: { creditsAdded: number };
    };
    expect(purchaseJson.payment.creditsAdded).toBe(150);
    expect(purchaseJson.balance).toBe(154);
    expect(purchaseJson.isDemoMode).toBe(false);
    expect(purchaseJson.hasPurchasedCredits).toBe(true);

    // Nova geração após compra não recebe marca d'água DEMO
    const paidSubmission = await submitSelfieAndWait({
      app,
      repository,
      shortCode: event.shortCode,
      guestName: 'Convidado Pago',
    });
    expect(paidSubmission.statusCode).toBe(201);
    const paidJob = await repository.findJobById(paidSubmission.created!.jobId);
    const paidColorBuffer = await storage.getObject(paidJob!.colorKey!);
    expect(paidColorBuffer).not.toBeNull();

    // A imagem em modo DEMO deve diferir da imagem limpa pós-compra devido à marca d'água aplicada
    expect(Buffer.compare(demoColorBuffer!, paidColorBuffer!)).not.toBe(0);
  });

  it('expõe /health, /health/ready e /v1/metrics com duração, taxa de falha e rejeição', async () => {
    const { app, repository, event } = await setupScenario({ initialCredits: 10 });

    await submitSelfieAndWait({
      app,
      repository,
      shortCode: event.shortCode,
      guestName: 'Ana Métricas',
      guestMessage: 'Adorei!',
    });
    await submitSelfieAndWait({
      app,
      repository,
      shortCode: event.shortCode,
      guestName: 'Rejeitado Métricas',
      guestMessage: '[SIMULATE_REJECT]',
    });
    await submitSelfieAndWait({
      app,
      repository,
      shortCode: event.shortCode,
      guestName: 'Falha Métricas',
      guestMessage: '[SIMULATE_FAIL]',
    });

    const healthRes = await app.inject({ method: 'GET', url: '/health' });
    expect(healthRes.statusCode).toBe(200);
    expect((healthRes.json() as { status: string }).status).toBe('ok');

    const readyRes = await app.inject({ method: 'GET', url: '/health/ready' });
    expect(readyRes.statusCode).toBe(200);
    expect((readyRes.json() as { status: string }).status).toBe('ready');

    const metricsRes = await app.inject({ method: 'GET', url: '/v1/metrics' });
    expect(metricsRes.statusCode).toBe(200);
    const metricsJson = metricsRes.json() as {
      totalJobsProcessed: number;
      readyJobs: number;
      failedJobs: number;
      rejectedJobs: number;
      failureRate: number;
      rejectionRate: number;
      generationDurationMs: { count: number; avg: number; p95: number };
    };
    expect(metricsJson.totalJobsProcessed).toBe(3);
    expect(metricsJson.readyJobs).toBe(1);
    expect(metricsJson.rejectedJobs).toBe(1);
    expect(metricsJson.failedJobs).toBe(1);
    expect(metricsJson.failureRate).toBeCloseTo(0.3333, 2);
    expect(metricsJson.rejectionRate).toBeCloseTo(0.3333, 2);
    expect(metricsJson.generationDurationMs.count).toBe(2);
    expect(metricsJson.generationDurationMs.avg).toBeGreaterThanOrEqual(0);

    const promRes = await app.inject({ method: 'GET', url: '/metrics' });
    expect(promRes.statusCode).toBe(200);
    expect(promRes.body).toContain('festatoon_jobs_total{status="ready"} 1');

    // Testa /health/ready degradado retornando 503
    const degraded = await setupScenario({ failReadiness: true });
    const degradedRes = await degraded.app.inject({ method: 'GET', url: '/health/ready' });
    expect(degradedRes.statusCode).toBe(503);
    expect((degradedRes.json() as { status: string }).status).toBe('degraded');
  }, 15_000);
});
