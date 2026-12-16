import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MemoryStorageProvider } from '../adapters/storage.js';
import { InMemoryOperatorRepository } from '../repositories/operator.repository.js';
import { RetentionService } from './retention.service.js';

describe('RetentionService — expurgo por retentionDays e limpeza total do evento (LGPD)', () => {
  it('expurga selfies e resultados vencidos após retentionDays preservando jobs dentro do prazo', async () => {
    const repository = new InMemoryOperatorRepository();
    const storage = new MemoryStorageProvider();
    const retentionService = new RetentionService({ repository, storage });

    const owner = await repository.createOwner({
      name: 'Operador LGPD',
      slug: 'operador-lgpd',
      email: 'lgpd@festatoon.local',
      passwordHash: 'hash',
    });

    const event = await repository.createEvent({
      ownerId: owner.id,
      name: 'Evento Retenção',
      shortCode: 'RETENCAO',
      status: 'live',
      theme: 'classic-toon',
      printEnabled: false,
      retentionDays: 7,
    });

    const now = new Date('2026-12-16T12:00:00.000Z');
    const expiredDate = new Date('2026-12-15T12:00:00.000Z');
    const futureDate = new Date('2026-12-23T12:00:00.000Z');

    const expiredJob = await repository.createJob({
      ownerId: owner.id,
      eventId: event.id,
      guestName: 'Convidado Expirado',
      guestMessage: 'Mensagem pessoal',
      guestEmail: 'expirado@exemplo.com',
      copies: 1,
      deliveryToken: randomUUID().replaceAll('-', ''),
      selfieKey: `selfies/${owner.id}/${event.id}/exp.jpg`,
      consentAccepted: true,
      consentVersion: 'v1.0',
      consentIpHash: 'hash-ip-1',
      consentUserAgent: 'Mozilla/5.0',
      selfiePurgeAt: expiredDate,
    });

    await repository.updateJobState(expiredJob.id, {
      status: 'ready',
      lineArtKey: `generated/${owner.id}/${event.id}/${expiredJob.id}-line.png`,
      colorKey: `generated/${owner.id}/${event.id}/${expiredJob.id}-color.png`,
      readyAt: expiredDate,
    });

    const activeJob = await repository.createJob({
      ownerId: owner.id,
      eventId: event.id,
      guestName: 'Convidado Recente',
      guestMessage: 'Tudo certo',
      guestEmail: 'recente@exemplo.com',
      copies: 1,
      deliveryToken: randomUUID().replaceAll('-', ''),
      selfieKey: `selfies/${owner.id}/${event.id}/active.jpg`,
      consentAccepted: true,
      consentVersion: 'v1.0',
      consentIpHash: 'hash-ip-2',
      consentUserAgent: 'Mozilla/5.0',
      selfiePurgeAt: futureDate,
    });

    await repository.updateJobState(activeJob.id, {
      status: 'ready',
      lineArtKey: `generated/${owner.id}/${event.id}/${activeJob.id}-line.png`,
      colorKey: `generated/${owner.id}/${event.id}/${activeJob.id}-color.png`,
      readyAt: now,
    });

    for (const key of [
      `selfies/${owner.id}/${event.id}/exp.jpg`,
      `generated/${owner.id}/${event.id}/${expiredJob.id}-line.png`,
      `generated/${owner.id}/${event.id}/${expiredJob.id}-color.png`,
      `selfies/${owner.id}/${event.id}/active.jpg`,
      `generated/${owner.id}/${event.id}/${activeJob.id}-line.png`,
      `generated/${owner.id}/${event.id}/${activeJob.id}-color.png`,
    ]) {
      await storage.putObject({
        key,
        body: Buffer.from('img-bytes'),
        contentType: 'image/png',
      });
    }

    const result = await retentionService.purgeExpiredJobs(now);

    expect(result.purgedJobs).toBe(1);
    expect(result.deletedStorageKeys).toBe(3);

    expect(await storage.getObject(`selfies/${owner.id}/${event.id}/exp.jpg`)).toBeNull();
    expect(
      await storage.getObject(`generated/${owner.id}/${event.id}/${expiredJob.id}-color.png`),
    ).toBeNull();

    const updatedExpired = await repository.findJobById(expiredJob.id);
    expect(updatedExpired?.guestName).toBe('Convidado removido');
    expect(updatedExpired?.guestMessage).toBeNull();
    expect(updatedExpired?.guestEmail).toBeNull();
    expect(updatedExpired?.selfieKey).toBeNull();
    expect(updatedExpired?.colorKey).toBeNull();
    expect(updatedExpired?.assetsPurgedAt).not.toBeNull();

    const updatedExpiredConsent = await repository.findConsentByJobId(expiredJob.id);
    expect(updatedExpiredConsent?.ipHash).toBeNull();
    expect(updatedExpiredConsent?.userAgent).toBeNull();

    // Job dentro do prazo permanece íntegro
    expect(await storage.getObject(`selfies/${owner.id}/${event.id}/active.jpg`)).not.toBeNull();
    const untouchedActive = await repository.findJobById(activeJob.id);
    expect(untouchedActive?.guestName).toBe('Convidado Recente');
    expect(untouchedActive?.assetsPurgedAt).toBeNull();
  });

  it('apaga tudo do evento removendo arquivos no storage, jobs, consentimentos e preservando saldo no ledger', async () => {
    const repository = new InMemoryOperatorRepository();
    const storage = new MemoryStorageProvider();
    const retentionService = new RetentionService({ repository, storage });

    const owner = await repository.createOwner({
      name: 'Operador Expurgo',
      slug: 'operador-expurgo',
      email: 'expurgo@festatoon.local',
      passwordHash: 'hash',
    });

    await repository.appendCreditEntry({
      ownerId: owner.id,
      entryType: 'grant',
      amount: 10,
      reason: 'Créditos iniciais',
      idempotencyKey: 'grant-init-expurgo',
    });

    const event = await repository.createEvent({
      ownerId: owner.id,
      name: 'Festa Completa',
      shortCode: 'EXPURGO1',
      status: 'live',
      theme: 'neon-night',
      printEnabled: false,
      retentionDays: 7,
    });

    const job = await repository.createJob({
      ownerId: owner.id,
      eventId: event.id,
      guestName: 'Maria Silva',
      guestMessage: 'Parabéns!',
      guestEmail: 'maria@exemplo.com',
      copies: 1,
      deliveryToken: randomUUID().replaceAll('-', ''),
      selfieKey: `selfies/${owner.id}/${event.id}/maria.jpg`,
      consentAccepted: true,
      consentVersion: 'v1.0',
      consentIpHash: 'hash-ip-maria',
      consentUserAgent: 'Safari',
      selfiePurgeAt: new Date(Date.now() + 7 * 86_400_000),
    });

    await repository.updateJobState(job.id, {
      status: 'ready',
      lineArtKey: `generated/${owner.id}/${event.id}/${job.id}-line.png`,
      colorKey: `generated/${owner.id}/${event.id}/${job.id}-color.png`,
      readyAt: new Date(),
    });

    await repository.appendCreditEntry({
      ownerId: owner.id,
      eventId: event.id,
      jobId: job.id,
      entryType: 'consume',
      amount: -1,
      reason: 'Geração de caricatura',
      idempotencyKey: `consume-${job.id}`,
    });

    for (const key of [
      `selfies/${owner.id}/${event.id}/maria.jpg`,
      `generated/${owner.id}/${event.id}/${job.id}-line.png`,
      `generated/${owner.id}/${event.id}/${job.id}-color.png`,
    ]) {
      await storage.putObject({
        key,
        body: Buffer.from('binary'),
        contentType: 'image/png',
      });
    }

    const purgeResult = await retentionService.purgeEventData(event.id, { archiveEvent: true });

    expect(purgeResult.deletedStorageKeys).toBe(3);
    expect(purgeResult.removedJobs).toBe(1);
    expect(purgeResult.removedConsents).toBe(1);
    expect(purgeResult.archived).toBe(true);
    expect(storage.listKeys()).toHaveLength(0);
    expect(await repository.listJobsByEvent(event.id)).toHaveLength(0);
    expect(await repository.listConsentsByEvent(event.id)).toHaveLength(0);
    expect((await repository.findEventById(event.id))?.status).toBe('archived');
    expect(await repository.getOwnerCreditBalance(owner.id)).toBe(9);
  });
});
