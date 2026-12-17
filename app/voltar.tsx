import Link from 'next/link';

/** Setinha de voltar, no canto esquerdo do topo das telas internas (Usuários, Conversas). */
export function BotaoVoltar({ href, para }: { href: string; para: string }) {
  return (
    <Link
      href={href}
      title={`Voltar para ${para}`}
      aria-label={`Voltar para ${para}`}
      className="-ml-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xl text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
    >
      ←
    </Link>
  );
}
