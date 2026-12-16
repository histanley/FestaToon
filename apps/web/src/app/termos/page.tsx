import Link from 'next/link';

export default function TermsOfUsePage() {
  return (
    <main className="container" style={{ maxWidth: '760px' }}>
      <Link href="/" style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>
        ← Voltar para o início
      </Link>

      <div style={{ marginTop: '0.75rem' }}>
        <span className="badge">Termos — Versão v1.0</span>
        <h1 style={{ marginTop: '0.6rem' }}>Termos de Uso — FestaToon</h1>
      </div>

      <section className="card" style={{ lineHeight: 1.7, color: 'var(--muted)' }}>
        <h2 style={{ color: 'var(--text)', marginTop: 0 }}>1. Aceite e uso da plataforma</h2>
        <p>
          O <strong style={{ color: 'var(--text)' }}>FestaToon</strong> é uma plataforma de cabine de
          caricatura com inteligência artificial ao vivo para eventos sociais e corporativos. O envio
          de qualquer foto requer aceite explícito e registrado do termo de consentimento vigente
          para o evento.
        </p>

        <h2 style={{ color: 'var(--text)' }}>2. Regras de conteúdo e conduta</h2>
        <p>
          É proibido enviar imagens de terceiros sem autorização, conteúdo ofensivo, ilegal,
          discriminatório ou inadequado para exibição pública em telão. Envios reprovados pela
          moderação automática ou pelo organizador são bloqueados e não aparecem no mural nem na
          fila de impressão.
        </p>

        <h2 style={{ color: 'var(--text)' }}>3. Exibição no telão e entrega digital</h2>
        <p>
          Ao confirmar o envio, você autoriza a exibição da caricatura gerada no telão do evento, a
          impressão física quando habilitada pelo organizador e a geração do link exclusivo de
          download e envio por e-mail.
        </p>

        <h2 style={{ color: 'var(--text)' }}>4. Disponibilidade e retenção</h2>
        <p style={{ marginBottom: 0 }}>
          Os arquivos digitais ficam disponíveis pelo período de retenção definido para o evento e
          são removidos automaticamente após o término desse prazo. Para mais detalhes sobre o
          tratamento dos seus dados pessoais, consulte a{' '}
          <Link href="/privacidade" style={{ color: 'var(--accent)', textDecoration: 'underline' }}>
            Política de Privacidade
          </Link>
          .
        </p>
      </section>
    </main>
  );
}
