import type { Metadata } from 'next';
import './globals.css';

// Roda antes da página aparecer, para não piscar branco quando o tema salvo é o escuro.
// Sem escolha salva, segue o tema do sistema. O botão fica em app/tema.tsx.
const SCRIPT_TEMA = `(function(){try{var t=localStorage.getItem('tema');if(t==='escuro'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}})()`;

export const metadata: Metadata = {
  title: 'Lobot · Lobato',
  description: 'Pergunte ao CISS em português',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_TEMA }} />
      </head>
      <body className="bg-zinc-50 text-base text-zinc-900 antialiased dark:bg-zinc-950 dark:text-zinc-100">{children}</body>
    </html>
  );
}
