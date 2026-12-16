import { randomUUID } from 'node:crypto';
import type { CreditPackage } from '@festatoon/shared';

export const CREDIT_PACKAGES: readonly CreditPackage[] = [
  {
    id: 'starter-50',
    name: 'Pacote Festa Pequena',
    description: 'Ideal para aniversários e confraternizações com até 50 convidados.',
    credits: 50,
    priceCents: 9900,
    currency: 'BRL',
    highlighted: false,
  },
  {
    id: 'party-150',
    name: 'Pacote Evento Completo',
    description: 'Recomendado para casamentos, 15 anos e festas corporativas de médio porte.',
    credits: 150,
    priceCents: 24900,
    currency: 'BRL',
    highlighted: true,
  },
  {
    id: 'pro-500',
    name: 'Pacote Produtora / Corporativo',
    description: 'Volume alto para agências de eventos, formaturas e feiras multi-dias.',
    credits: 500,
    priceCents: 69900,
    currency: 'BRL',
    highlighted: false,
  },
];

export interface CheckoutConfirmation {
  paymentId: string;
  provider: 'mock' | string;
  package: CreditPackage;
  confirmedAt: Date;
}

export class PaymentPackageNotFoundError extends Error {
  constructor(packageId: string) {
    super(`Pacote de créditos não encontrado: ${packageId}`);
    this.name = 'PaymentPackageNotFoundError';
  }
}

/**
 * Interface de gateway de pagamento para compra de pacotes de créditos.
 */
export interface PaymentProvider {
  listPackages(): readonly CreditPackage[];
  createCheckoutAndConfirm(params: {
    ownerId: string;
    ownerEmail: string;
    packageId: string;
  }): Promise<CheckoutConfirmation>;
}

/**
 * Implementação simulada (mock) de checkout instantâneo para desenvolvimento e staging.
 */
export class MockPaymentProvider implements PaymentProvider {
  private readonly packages: readonly CreditPackage[];

  constructor(packages: readonly CreditPackage[] = CREDIT_PACKAGES) {
    this.packages = packages;
  }

  listPackages(): readonly CreditPackage[] {
    return this.packages;
  }

  async createCheckoutAndConfirm(params: {
    ownerId: string;
    ownerEmail: string;
    packageId: string;
  }): Promise<CheckoutConfirmation> {
    const selected = this.packages.find((item) => item.id === params.packageId);
    if (!selected) {
      throw new PaymentPackageNotFoundError(params.packageId);
    }

    return {
      paymentId: `mockpay_${randomUUID()}`,
      provider: 'mock',
      package: selected,
      confirmedAt: new Date(),
    };
  }
}

/**
 * Seleciona o provedor de pagamento por variável de ambiente (mock por padrão).
 */
export function createPaymentProviderFromEnv(): PaymentProvider {
  return new MockPaymentProvider();
}
