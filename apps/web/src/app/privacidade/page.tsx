import Link from 'next/link';

export default function PrivacyPolicyPage() {
  return (
    <main className="container" style={{ maxWidth: '760px' }}>
      <Link href="/" style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>
        ← Voltar para o início
      </Link>

      <div style={{ marginTop: '0.75rem' }}>
        <span className="badge">LGPD — Versão v1.0</span>
        <h1 style={{ marginTop: '0.6rem' }}>Política de Privacidade — FestaToon</h1>
      </div>

      <section className="card" style={{ lineHeight: 1.7, color: 'var(--muted)' }}>
        <h2 style={{ color: 'var(--text)', marginTop: 0 }}>1. Dados coletados na cabine</h2>
        <p>
          Ao participar de um evento no <strong style={{ color: 'var(--text)' }}>FestaToon</strong>,
          coletamos somente os dados estritamente necessários para gerar, exibir ao vivo e entregar
          a sua caricatura: a selfie capturada no momento do envio, nome exibido, recado opcional,
          e-mail opcional (quando informado para entrega digital) e metadados mínimos de auditoria do
          consentimento (versão aceita, data/hora e hash criptográfico de IP).
        </p>

        <h2 style={{ color: 'var(--text)' }}>2. Higienização e remoção de EXIF/GPS</h2>
        <p>
          Todas as selfies enviadas passam por validação técnica no servidor e têm seus metadados{' '}
          <strong style={{ color: 'var(--text)' }}>EXIF, modelo de aparelho e coordenadas GPS</strong>{' '}
          removidos automaticamente antes do armazenamento e do processamento pela IA.
        </p>

        <h2 style={{ color: 'var(--text)' }}>3. Finalidade e moderação</h2>
        <p>
          Sua foto e textos passam por etapa obrigatória de moderação antes de serem exibidos no
          telão (Wall) ou impressos no evento. Os arquivos permanecem em armazenamento privado e
          acessível apenas via link único do convidado ou painel autenticado do organizador do
          evento.
        </p>

        <h2 style={{ color: 'var(--text)' }}>4. Retenção curta e exclusão integral</h2>
        <p>
          As selfies originais e artes geradas possuem prazo de retenção configurado pelo
          organizador do evento (padrão de 7 dias). Após o vencimento desse prazo, uma rotina
          automática apaga definitivamente os arquivos do storage e anonimiza os dados pessoais no
          banco de dados. O organizador também pode executar a ação imediata{' '}
          <strong style={{ color: 'var(--text)' }}>&ldquo;Apagar tudo do evento&rdquo;</strong> a
          qualquer momento.
        </p>

        <h2 style={{ color: 'var(--text)' }}>5. Direitos do titular (LGPD)</h2>
        <p style={{ marginBottom: 0 }}>
          Em conformidade com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018), você pode
          solicitar a remoção imediata da sua caricatura do telão ou a exclusão antecipada dos seus
          arquivos diretamente com o organizador do evento. Consulte também nossos{' '}
          <Link href="/termos" style={{ color: 'var(--accent)', textDecoration: 'underline' }}>
            Termos de Uso
          </Link>
          .
        </p>
      </section>
    </main>
  );
}
