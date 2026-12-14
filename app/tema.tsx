'use client';
import { useEffect, useState } from 'react';

export function BotaoTema({ className = '' }: { className?: string }) {
  const [escuro, setEscuro] = useState(false);

  useEffect(() => {
    setEscuro(document.documentElement.classList.contains('dark'));
  }, []);

  function alternar() {
    const novo = !escuro;
    document.documentElement.classList.toggle('dark', novo);
    localStorage.setItem('tema', novo ? 'escuro' : 'claro');
    setEscuro(novo);
  }

  return (
    <button
      type="button"
      onClick={alternar}
      title={escuro ? 'Mudar para o tema claro' : 'Mudar para o tema escuro'}
      aria-label={escuro ? 'Mudar para o tema claro' : 'Mudar para o tema escuro'}
      className={`rounded-md px-2 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-800 ${className}`}
    >
      {escuro ? '☀️' : '🌙'}
    </button>
  );
}
