import Link from 'next/link';
import { CARICATURE_JOB_STATUSES } from '@festatoon/shared';

export default function HomePage() {
  return (
    <main className="container">
      <span className="badge">Marco 0 — Fundação</span>
      <h1 style={{ marginTop: '0.75rem', marginBottom: '0.5rem' }}>FestaToon</h1>
      <p style={{ color: 'var(--muted)', maxWidth: '62ch', lineHeight: 1.6 }}>
        Cabine de caricatura com IA ao vivo para eventos: o convidado lê o QR no telão, envia sua
        selfie com aceite LGPD, acompanha o traço e a cor sendo revelados ao vivo e recebe a arte
        impressa e digital.
      </p>

      <section className="grid" style={{ marginTop: '1.75rem' }}>
        <Link href="/e/demo" className="card">
          <h2>Convidado Mobile</h2>
          <p style={{ color: 'var(--muted)' }}>
            Captura de selfie, nome, mensagem e consentimento LGPD (`/e/demo`).
          </p>
        </Link>

        <Link href="/wall/demo" className="card">
          <h2>Telão ao Vivo (Wall)</h2>
          <p style={{ color: 'var(--muted)' }}>
            Reveal ao vivo: line art primeiro, depois cor + QR de entrada (`/wall/demo`).
          </p>
        </Link>

        <Link href="/c/demo" className="card">
          <h2>Entrega Digital</h2>
          <p style={{ color: 'var(--muted)' }}>
            Página individual para download e compartilhamento (`/c/demo`).
          </p>
        </Link>

        <Link href="/admin" className="card">
          <h2>Painel Admin</h2>
          <p style={{ color: 'var(--muted)' }}>
            Gestão de eventos, moderação e fila de impressão (`/admin`).
          </p>
        </Link>
      </section>

      <section className="card" style={{ marginTop: '1.5rem' }}>
        <h3 style={{ marginTop: 0 }}>Estados do Pipeline (`@festatoon/shared`)</h3>
        <p style={{ color: 'var(--muted)', marginBottom: 0 }}>
          {CARICATURE_JOB_STATUSES.join(' → ')}
        </p>
      </section>
    </main>
  );
}
