import type { FastifyInstance } from 'fastify';
import { hasPurchasedCredits, PurchaseCreditsSchema } from '@festatoon/shared';
import {
  PaymentPackageNotFoundError,
  type PaymentProvider,
} from '../adapters/payment.js';
import type { OperatorRepository } from '../repositories/operator.repository.js';
import type { AuthService } from '../services/auth.service.js';
import { requireAuthOwner } from './auth.js';

export interface BillingRoutesOptions {
  repository: OperatorRepository;
  authService: AuthService;
  paymentProvider: PaymentProvider;
}

/**
 * Registra endpoints de saldo de créditos, status DEMO, pacotes e checkout simulado/gateway.
 */
export async function registerBillingRoutes(
  app: FastifyInstance,
  options: BillingRoutesOptions,
): Promise<void> {
  app.addHook('preHandler', async (request, reply) => {
    const owner = await requireAuthOwner(request, reply, options.authService);
    if (!owner) {
      return reply;
    }
  });

  app.get('/summary', async (request, reply) => {
    const owner = request.authOwner!;
    const [balance, entries] = await Promise.all([
      options.repository.getOwnerCreditBalance(owner.id),
      options.repository.listOwnerCreditEntries(owner.id),
    ]);
    const purchased = hasPurchasedCredits(entries);

    return reply.status(200).send({
      balance,
      isDemoMode: !purchased,
      hasPurchasedCredits: purchased,
      packages: options.paymentProvider.listPackages(),
      entries: [...entries].reverse(),
    });
  });

  app.post('/purchase', async (request, reply) => {
    const owner = request.authOwner!;
    const parsed = PurchaseCreditsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        message: parsed.error.issues[0]?.message ?? 'Selecione um pacote de créditos válido',
        issues: parsed.error.issues,
      });
    }

    try {
      const payment = await options.paymentProvider.createCheckoutAndConfirm({
        ownerId: owner.id,
        ownerEmail: owner.email,
        packageId: parsed.data.packageId,
      });

      await options.repository.appendCreditEntry({
        ownerId: owner.id,
        eventId: null,
        jobId: null,
        entryType: 'grant',
        amount: payment.package.credits,
        reason: `Compra do ${payment.package.name} (${payment.package.credits} créditos)`,
        idempotencyKey: `purchase:${payment.paymentId}`,
      });

      const [balance, entries] = await Promise.all([
        options.repository.getOwnerCreditBalance(owner.id),
        options.repository.listOwnerCreditEntries(owner.id),
      ]);
      const purchased = hasPurchasedCredits(entries);

      return reply.status(201).send({
        payment: {
          paymentId: payment.paymentId,
          provider: payment.provider,
          packageId: payment.package.id,
          packageName: payment.package.name,
          creditsAdded: payment.package.credits,
          priceCents: payment.package.priceCents,
          confirmedAt: payment.confirmedAt,
        },
        balance,
        isDemoMode: !purchased,
        hasPurchasedCredits: purchased,
      });
    } catch (error) {
      if (error instanceof PaymentPackageNotFoundError) {
        return reply.status(404).send({ message: error.message });
      }
      throw error;
    }
  });
}
