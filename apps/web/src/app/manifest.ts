import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'FestaToon — Cabine de Caricatura ao Vivo',
    short_name: 'FestaToon',
    description:
      'Tire sua selfie no evento, acompanhe sua caricatura ao vivo no telão e receba sua arte digital.',
    start_url: '/',
    display: 'standalone',
    background_color: '#0b0f19',
    theme_color: '#ff6b35',
    lang: 'pt-BR',
    orientation: 'portrait',
  };
}
