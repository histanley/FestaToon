'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { CreditLedgerEntryType, CreditSummaryResponse } from '@festatoon/shared';
import {
  ApiClientError,
  getBillingSummary,
  loadStoredSession,
  purchaseCreditPackage,
} from '../../../lib/api-client';

const ENTRY_TYPE_LABELS: Record<CreditLedgerEntryType, string> = {
  grant: 'Crédito adicionado',
  consume: 'Geração de caricatura',
  refund: 'Estorno por falha',
  adjustment: 'Ajuste manual',
};

function formatBrl(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export default function CreditsBillingPage() {
  const router = useRouter();
  const [summary, setSummary] = useState<CreditSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    try {
      const data = await getBillingSummary();
      setSummary(data);
      setError(null);
    } catch (err) {
      if (err instanceof ApiClientError && err.statusCode === 401) {
        router.replace('/login');
        return;
      }
      setError(err instanceof Error ? err.message : 'Não foi possível carregar o saldo de créditos');
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const session = loadStoredSession();
    if (!session) {
      router.replace('/login');
      return;
    }
    void loadSummary();
  }, [loadSummary, router]);

  async function handlePurchase(packageId: string) {
    setError(null);
    setFeedback(null);
    setBuyingId(packageId);

    try {
      const result = await purchaseCreditPackage(packageId);
      setFeedback(
        `Compra confirmada (${result.payment.packageName}): +${result.payment.creditsAdded} créditos! Marca d'água DEMO desativada.`,
      );
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao processar compra de pacote');
    } finally {
      setBuyingId(null);
    }
  }

  if (loading) {
    return (
      <main className="container">
        <p style={{ color: 'var(--muted)' }}>Carregando saldo e pacotes...</p>
      </main>
    );
  }

  return (
    <main className="container">
      <header className="header-bar">
        <div>
          <Link href="/dashboard" style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>
            ← Voltar aos meus eventos
          </Link>
          <h1 style={{ margin: '0.4rem 0 0' }}>Créditos e Pacotes</h1>
        </div>
        <Link href="/dashboard" className="btn btn-secondary">
          Painel de Eventos
        </Link>
      </header>

      {error && <div className="alert-error">{error}</div>}
      {feedback && <div className="alert-success">{feedback}</div>}

      {summary && (
        <>
          <section className="card" style={{ marginBottom: '1.5rem' }}>
            <div className="header-bar" style={{ marginBottom: '0.75rem' }}>
              <div>
                <span className="badge">
                  {summary.isDemoMode
                    ? 'MODO DEMO — Marca d’água ativa nas caricaturas'
                    : 'CONTA ATIVA — Sem marca d’água DEMO'}
                </span>
                <h2 style={{ margin: '0.6rem 0 0.25rem', fontSize: '2rem' }}>
                  {summary.balance} {summary.balance === 1 ? 'crédito disponível' : 'créditos disponíveis'}
                </h2>
                <p style={{ color: 'var(--muted)', margin: 0, fontSize: '0.92rem' }}>
                  {summary.isDemoMode
                    ? 'Enquanto não houver uma compra confirmada, as caricaturas geradas recebem a marca d’água DEMO.'
                    : 'Sua conta possui compra confirmada e gera caricaturas em alta definição sem marca d’água.'}
                </p>
              </div>
            </div>

            {summary.balance <= 0 && (
              <div className="alert-error" style={{ marginBottom: 0 }}>
                Saldo esgotado: novas gerações nos seus eventos estão bloqueadas até a compra de um
                pacote de créditos.
              </div>
            )}
          </section>

          <section style={{ marginBottom: '1.75rem' }}>
            <h2>Pacotes de créditos (Checkout Simulado / Mock)</h2>
            <div className="grid">
              {summary.packages.map((pkg) => (
                <div
                  key={pkg.id}
                  className="card"
                  style={{
                    borderColor: pkg.highlighted ? 'var(--accent)' : 'var(--border)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '0.9rem',
                  }}
                >
                  <div>
                    <span className="badge">
                      {pkg.highlighted ? 'Mais escolhido' : `${pkg.credits} créditos`}
                    </span>
                    <h3 style={{ marginBottom: '0.35rem' }}>{pkg.name}</h3>
                    <p style={{ color: 'var(--muted)', fontSize: '0.9rem', marginTop: 0 }}>
                      {pkg.description}
                    </p>
                    <p style={{ fontSize: '1.65rem', fontWeight: 700, margin: '0.75rem 0 0' }}>
                      {formatBrl(pkg.priceCents)}
                    </p>
                    <p style={{ color: 'var(--muted)', fontSize: '0.85rem', margin: '0.2rem 0 0' }}>
                      {pkg.credits} caricaturas ({formatBrl(Math.round(pkg.priceCents / pkg.credits))}{' '}
                      por arte)
                    </p>
                  </div>

                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={buyingId !== null}
                    onClick={() => void handlePurchase(pkg.id)}
                  >
                    {buyingId === pkg.id ? 'Confirmando...' : 'Comprar pacote (Simulado)'}
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="card">
            <h2 style={{ marginTop: 0 }}>Extrato de movimentações (Ledger)</h2>
            {summary.entries.length === 0 ? (
              <p style={{ color: 'var(--muted)', margin: 0 }}>Nenhuma movimentação registrada ainda.</p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
                  <thead>
                    <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border)' }}>
                      <th style={{ padding: '0.6rem 0.5rem' }}>Data</th>
                      <th style={{ padding: '0.6rem 0.5rem' }}>Tipo</th>
                      <th style={{ padding: '0.6rem 0.5rem' }}>Descrição</th>
                      <th style={{ padding: '0.6rem 0.5rem', textAlign: 'right' }}>Créditos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.entries.map((entry) => (
                      <tr key={entry.id} style={{ borderBottom: '1px solid var(--border)' }}>
                        <td style={{ padding: '0.55rem 0.5rem', color: 'var(--muted)' }}>
                          {new Date(entry.createdAt).toLocaleString('pt-BR')}
                        </td>
                        <td style={{ padding: '0.55rem 0.5rem' }}>
                          {ENTRY_TYPE_LABELS[entry.entryType]}
                        </td>
                        <td style={{ padding: '0.55rem 0.5rem', color: 'var(--muted)' }}>
                          {entry.reason}
                        </td>
                        <td
                          style={{
                            padding: '0.55rem 0.5rem',
                            textAlign: 'right',
                            fontWeight: 700,
                            color: entry.amount >= 0 ? '#4ade80' : '#f87171',
                          }}
                        >
                          {entry.amount > 0 ? `+${entry.amount}` : entry.amount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
