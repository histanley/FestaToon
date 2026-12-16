import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'FestaToon — Cabine de Caricatura com IA ao Vivo',
  description:
    'Leia o QR no telão, tire sua selfie, acompanhe o desenho ao vivo e receba sua caricatura impressa e digital.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
