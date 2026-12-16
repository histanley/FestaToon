import Link from 'next/link';
import { JOB_STATUSES } from '@festatoon/shared';

export default function HomePage() {
  return (
    <main className="container">
      <span className="badge">FestaToon — Cabine de Caricatura IA ao Vivo</span>
      <h1 style={{ marginTop: '0.75rem', marginBottom: '0.5rem' }}>FestaToon</h1>
      <p style={{ color: 'var(--muted)', maxWidth: '62ch', lineHeight: 1.6 }}>
        Cabine de caricatura com IA ao vivo para eventos: o convidado lê o QR no telão, envia sua
        selfie com aceite LGPD, acompanha o traço e a cor sendo revelados ao vivo e recebe a arte
        impressa e digital.
      </p>

      <section className="grid" style={{ marginTop: '1.75rem' }}>
        <Link href="/login" className="card">
          <h2>Acesso do Operador</h2>
          <p style={{ color: 'var(--muted)' }}>
            Cadastro e login seguro com Argon2 e JWT (`/login`).
          </p>
        </Link>

        <Link href="/dashboard" className="card">
          <h2>Painel de Eventos</h2>
          <p style={{ color: 'var(--muted)' }}>
            Criar eventos, gerar código curto e visualizar o QR Code (`/dashboard`).
          </p>
        </Link>

        <Link href="/g/FESTADMO" className="card">
          <h2>Convidado Mobile (PWA)</h2>
          <p style={{ color: 'var(--muted)' }}>
            Captura de selfie, nome, mensagem e consentimento LGPD (`/g/FESTADMO`).
          </p>
        </Link>

        <Link href="/wall/FESTADMO" className="card">
          <h2>Telão ao Vivo (Wall)</h2>
          <p style={{ color: 'var(--muted)' }}>
            Reveal ao vivo: line art primeiro, depois cor + QR de entrada (`/wall/FESTADMO`).
          </p>
        </Link>
      </section>

      <section className="card" style={{ marginTop: '1.5rem' }}>
        <h3 style={{ marginTop: 0 }}>Estados do Pipeline (`@festatoon/shared`)</h3>
        <p style={{ color: 'var(--muted)', marginBottom: 0 }}>{JOB_STATUSES.join(' → ')}</p>
      </section>

      <footer
        style={{
          marginTop: '1.75rem',
          color: 'var(--muted)',
          fontSize: '0.88rem',
          display: 'flex',
          gap: '1rem',
          flexWrap: 'wrap',
        }}
      >
        <Link href="/privacidade" style={{ textDecoration: 'underline' }}>
          Política de Privacidade (LGPD)
        </Link>
        <Link href="/termos" style={{ textDecoration: 'underline' }}>
          Termos de Uso
        </Link>
      </footer>
    </main>
  );
}
