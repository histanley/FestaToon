export default async function GuestEventPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  return (
    <main className="container">
      <span className="badge">Convidado Mobile</span>
      <h1>Evento: {slug}</h1>
      <div className="card">
        <p style={{ color: 'var(--muted)', margin: 0 }}>
          Skeleton do fluxo do convidado: captura de selfie no navegador, nome, mensagem opcional e
          aceite obrigatório do termo LGPD antes do envio.
        </p>
      </div>
    </main>
  );
}
