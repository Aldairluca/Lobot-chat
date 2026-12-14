'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { supabaseNavegador } from '@/lib/supabase-navegador';

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [entrando, setEntrando] = useState(false);

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setErro('');
    setEntrando(true);
    const { error } = await supabaseNavegador().auth.signInWithPassword({ email: email.trim(), password: senha });
    setEntrando(false);
    if (error) {
      setErro('E-mail ou senha incorretos.');
      return;
    }
    router.replace('/');
    router.refresh();
  }

  return (
    <main className="flex min-h-full items-center justify-center p-6">
      <form onSubmit={entrar} className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mb-6">
          <div className="text-2xl font-semibold">
            Lobot <span className="text-lobato">·</span> Lobato
          </div>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">Pergunte ao CISS em português.</p>
        </div>
        <label className="mb-1 block text-sm font-medium" htmlFor="email">
          E-mail
        </label>
        <input
          id="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mb-4 w-full rounded-lg border border-zinc-300 px-3 py-2 outline-none focus:border-lobato dark:border-zinc-700 dark:bg-zinc-950"
        />
        <label className="mb-1 block text-sm font-medium" htmlFor="senha">
          Senha
        </label>
        <input
          id="senha"
          type="password"
          autoComplete="current-password"
          required
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          className="mb-4 w-full rounded-lg border border-zinc-300 px-3 py-2 outline-none focus:border-lobato dark:border-zinc-700 dark:bg-zinc-950"
        />
        {erro && <p className="mb-4 text-sm text-red-600 dark:text-red-400">{erro}</p>}
        <button
          type="submit"
          disabled={entrando}
          className="w-full rounded-lg bg-lobato py-2 font-medium text-white hover:bg-lobato-escuro disabled:opacity-60"
        >
          {entrando ? 'Entrando…' : 'Entrar'}
        </button>
        <p className="mt-4 text-xs text-zinc-400 dark:text-zinc-500">Acesso restrito. Peça seu usuário ao TI.</p>
      </form>
    </main>
  );
}
