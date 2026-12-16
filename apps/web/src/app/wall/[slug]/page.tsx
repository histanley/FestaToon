export default async function LiveWallPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  return (
    <main className="container">
      <span className="badge">Telão ao Vivo (Wall)</span>
      <h1>Wall do evento: {slug}</h1>
      <div className="grid">
        <section className="card">
          <h2>Palco de Reveal</h2>
          <p style={{ color: 'var(--muted)' }}>
            Exibição em 2 etapas: line art primeiro, seguida da aplicação de cor em tempo real via
            SSE.
          </p>
        </section>
        <aside className="card">
          <h2>QR Code de Entrada</h2>
          <p style={{ color: 'var(--muted)' }}>
            Área dedicada ao QR Code para o convidado acessar `/e/{slug}` pelo celular.
          </p>
        </aside>
      </div>
    </main>
  );
}
