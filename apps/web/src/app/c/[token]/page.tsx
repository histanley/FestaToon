export default async function CaricatureDeliveryPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  return (
    <main className="container">
      <span className="badge">Entrega ao Convidado</span>
      <h1>Sua Caricatura ({token})</h1>
      <div className="card">
        <p style={{ color: 'var(--muted)', margin: 0 }}>
          Skeleton da página de entrega via link/QR com download em alta resolução e status de
          impressão.
        </p>
      </div>
    </main>
  );
}
