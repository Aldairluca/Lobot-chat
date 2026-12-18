'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { ListaConversas, ListaMensagens, type Conversa, type Mensagem } from '../../mensagens';
import { BotaoTema } from '../../tema';
import { BotaoVoltar } from '../../voltar';

/** Admin: conversas salvas de uma pessoa, só leitura (/admin/conversas?usuario=email). */
function ConversasDoUsuario() {
  const router = useRouter();
  const usuario = useSearchParams().get('usuario') ?? '';
  const [conversas, setConversas] = useState<Conversa[]>([]);
  const [atual, setAtual] = useState<string | null>(null);
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [aviso, setAviso] = useState('');
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    if (!usuario) return;
    fetch(`/api/conversas?usuario=${encodeURIComponent(usuario)}`)
      .then(async (r) => {
        if (r.status === 401) return router.replace('/login');
        const d = await r.json();
        if (!r.ok) setAviso(d.erro ?? 'Não consegui ler as conversas.');
        else setConversas(d.conversas ?? []);
      })
      .catch(() => setAviso('Não consegui falar com o servidor.'))
      .finally(() => setCarregando(false));
  }, [usuario, router]);

  async function abrir(id: string) {
    setAtual(id);
    const r = await fetch(`/api/conversas/${id}`).catch(() => null);
    setMensagens(r?.ok ? ((await r.json()).mensagens ?? []) : []);
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between border-b border-zinc-200 bg-white px-5 py-3 text-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex min-w-0 items-center gap-2">
          <BotaoVoltar href="/admin" para="Usuários" />
          <div className="min-w-0 truncate font-semibold">
            Conversas <span className="text-lobato">·</span> {usuario || '—'}
          </div>
        </div>
        <div className="flex items-center gap-3 text-zinc-500 dark:text-zinc-400">
          <BotaoTema />
        </div>
      </header>

      {!usuario ? (
        <p className="p-6 text-sm text-zinc-500 dark:text-zinc-400">Abra pela tela Usuários.</p>
      ) : aviso ? (
        <p className="p-6 text-sm text-zinc-500 dark:text-zinc-400">{aviso}</p>
      ) : (
        <div className="flex min-h-0 flex-1">
          <aside className="w-72 shrink-0 overflow-y-auto border-r border-zinc-200 bg-white p-2 dark:border-zinc-800 dark:bg-zinc-900">
            {carregando ? (
              <p className="px-3 py-2 text-sm text-zinc-400">Carregando…</p>
            ) : (
              <ListaConversas conversas={conversas} atual={atual} onAbrir={abrir} />
            )}
          </aside>
          <main className="flex-1 overflow-y-auto">
            <div className="mx-auto max-w-4xl px-4 py-6">
              {atual ? (
                <>
                  <div className="flex justify-end">
                    <Link
                      href={`/relatorio/${atual}?voltar=${encodeURIComponent(`/admin/conversas?usuario=${encodeURIComponent(usuario)}`)}`}
                      className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm text-zinc-600 hover:border-lobato dark:border-zinc-700 dark:text-zinc-300"
                    >
                      Montar relatório
                    </Link>
                  </div>
                  <ListaMensagens mensagens={mensagens} />
                </>
              ) : (
                <p className="mt-16 text-center text-sm text-zinc-500 dark:text-zinc-400">
                  Escolha uma conversa à esquerda. Aqui é só leitura.
                </p>
              )}
            </div>
          </main>
        </div>
      )}
    </div>
  );
}

export default function Pagina() {
  // useSearchParams precisa de Suspense no App Router.
  return (
    <Suspense>
      <ConversasDoUsuario />
    </Suspense>
  );
}
