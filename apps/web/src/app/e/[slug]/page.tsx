import { redirect } from 'next/navigation';

export default async function LegacyGuestEventRedirect({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  redirect(`/g/${encodeURIComponent(slug)}`);
}
