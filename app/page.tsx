'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabaseNavegador } from '@/lib/supabase-navegador';
import { ListaConversas, ListaMensagens, type Conversa, type Mensagem } from './mensagens';
import { BotaoTema } from './tema';

/**
 * Sugestões da tela inicial, cada uma com a ferramenta do Lobot que ela usa. Só aparecem as que o perfil do
 * usuário libera (ex.: gerente de loja não vê a de faturamento), no máximo 4, na ordem abaixo.
 */
const SUGESTOES: { texto: string; ferramenta: string }[] = [
  { texto: 'Qual foi o faturamento e a margem de ontem por loja?', ferramenta: 'faturamento_margem' },
  { texto: 'Ranking dos vendedores no mês passado', ferramenta: 'performance_vendedores' },
  { texto: 'Quais clientes frequentes pararam de comprar?', ferramenta: 'clientes_parados' },
  { texto: 'Quais itens pararam de vender em novembro comparado a outubro?', ferramenta: 'itens_que_pararam' },
  { texto: 'O que preciso pedir de transferência ao CD?', ferramenta: 'sugestao_transferencia' },
  { texto: 'Quais pedidos de transferência estão em aberto?', ferramenta: 'pedidos_transferencia_abertos' },
  { texto: 'Quantas entregas saíram ontem?', ferramenta: 'entregas_periodo' },
  { texto: 'Qual o estoque e o preço do cimento?', ferramenta: 'estoque_preco' },
];
const MAX_SUGESTOES = 4;

export default function Chat() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [especialista, setEspecialista] = useState('');
  const [admin, setAdmin] = useState(false);
  const [liberadas, setLiberadas] = useState<string[] | null>(null);
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [conversaId, setConversaId] = useState<string | null>(null);
  const [conversas, setConversas] = useState<Conversa[]>([]);
  const [listaAberta, setListaAberta] = useState(false);
  const [texto, setTexto] = useState('');
  const [pensando, setPensando] = useState(false);
  const fim = useRef<HTMLDivElement>(null);

  useEffect(() => {
    supabaseNavegador()
      .auth.getUser()
      .then(({ data }) => setEmail(data.user?.email ?? ''));
    fetch('/api/perfil')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        setEspecialista(d?.especialista ?? '');
        setAdmin(Boolean(d?.admin));
        setLiberadas(Array.isArray(d?.ferramentas) ? d.ferramentas : []);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fim.current?.scrollIntoView({ behavior: 'smooth' });
  }, [mensagens, pensando]);

  const carregarConversas = useCallback(async () => {
    const r = await fetch('/api/conversas').catch(() => null);
    if (r?.ok) setConversas((await r.json()).conversas ?? []);
  }, []);

  useEffect(() => {
    carregarConversas();
  }, [carregarConversas]);

  function novaConversa() {
    if (pensando) return;
    setMensagens([]);
    setConversaId(null);
    setListaAberta(false);
  }

  async function abrirConversa(id: string) {
    if (pensando) return;
    setListaAberta(false);
    const r = await fetch(`/api/conversas/${id}`).catch(() => null);
    if (!r?.ok) return carregarConversas();
    const d = await r.json();
    setMensagens(d.mensagens ?? []);
    setConversaId(id);
  }

  async function apagarConversa(id: string) {
    const c = conversas.find((x) => x.id === id);
    if (!confirm(`Apagar a conversa "${c?.titulo ?? ''}"?`)) return;
    await fetch(`/api/conversas/${id}`, { method: 'DELETE' }).catch(() => null);
    if (id === conversaId) novaConversa();
    carregarConversas();
  }

  async function enviar(pergunta: string) {
    const p = pergunta.trim();
    if (!p || pensando) return;
    const novas: Mensagem[] = [...mensagens, { papel: 'usuario', texto: p }];
    setMensagens(novas);
    setTexto('');
    setPensando(true);
    try {
      const r = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversaId,
          mensagens: novas.filter((m) => !m.erro).map(({ papel, texto }) => ({ papel, texto })),
        }),
      });
      if (r.status === 401) {
        router.replace('/login');
        return;
      }
      const d = await r.json();
      if (d.conversaId) {
        setConversaId(d.conversaId);
        carregarConversas();
      }
      setMensagens([...novas, d.erro ? { papel: 'lobot', texto: d.erro, erro: true } : { papel: 'lobot', texto: d.texto, ferramentas: d.ferramentas }]);
    } catch {
      setMensagens([...novas, { papel: 'lobot', texto: 'Não consegui falar com o servidor. Tente de novo.', erro: true }]);
    } finally {
      setPensando(false);
    }
  }

  // Antes de saber o perfil, nenhuma sugestão (para não mostrar uma que o perfil não pode usar).
  const sugestoes = SUGESTOES.filter((s) => liberadas?.includes(s.ferramenta))
    .slice(0, MAX_SUGESTOES)
    .map((s) => s.texto);

  async function sair() {
    await supabaseNavegador().auth.signOut();
    router.replace('/login');
    router.refresh();
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between border-b border-zinc-200 bg-white px-5 py-3 text-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex min-w-0 items-center gap-3">
          <button
            onClick={() => setListaAberta((v) => !v)}
            className="rounded-md px-2 py-1 hover:bg-zinc-100 md:hidden dark:hover:bg-zinc-800"
            aria-label="Conversas salvas"
            title="Conversas salvas"
          >
            ☰
          </button>
          <div className="shrink-0 font-semibold">
            Lobot <span className="text-lobato">·</span> Lobato
          </div>
          {especialista && (
            <span className="truncate rounded-full bg-lobato-claro px-2.5 py-0.5 text-xs font-medium text-lobato-escuro dark:bg-lobato/20 dark:text-orange-300">
              {especialista}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 text-sm text-zinc-500 dark:text-zinc-400">
          <span className="hidden sm:inline">{email}</span>
          {admin && (
            <Link href="/admin" className="rounded-md px-2 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-800">
              Usuários
            </Link>
          )}
          {admin && (
            <Link href="/admin/especialistas" className="rounded-md px-2 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-800">
              Especialistas
            </Link>
          )}
          <BotaoTema />
          <button onClick={sair} className="rounded-md px-2 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-800">
            Sair
          </button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        <aside
          className={`${listaAberta ? 'flex' : 'hidden'} absolute inset-y-0 left-0 z-10 w-72 flex-col border-r border-zinc-200 bg-white md:static md:flex dark:border-zinc-800 dark:bg-zinc-900`}
        >
          <div className="p-3">
            <button
              onClick={novaConversa}
              disabled={pensando}
              className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-left text-sm font-medium hover:border-lobato disabled:opacity-50 dark:border-zinc-700"
            >
              + Nova conversa
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-2 pb-3">
            <ListaConversas conversas={conversas} atual={conversaId} onAbrir={abrirConversa} onApagar={apagarConversa} />
          </div>
          <p className="border-t border-zinc-200 px-3 py-2 text-xs text-zinc-400 dark:border-zinc-800 dark:text-zinc-500">
            Conversas paradas há mais de 90 dias são apagadas.
          </p>
        </aside>

      <div className="flex min-w-0 flex-1 flex-col">
      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl px-4 py-6">
          {mensagens.length === 0 && (
            <div className="mt-16 text-center">
              <h1 className="text-3xl font-semibold">O que você quer saber hoje?</h1>
              <p className="mt-3 text-base text-zinc-500 dark:text-zinc-400">
                {especialista ? (
                  <>
                    Quem responde é o seu <span className="font-medium text-lobato dark:text-orange-300">{especialista}</span>, com dados do
                    CISS conforme o seu perfil de acesso.
                  </>
                ) : (
                  'Respostas de especialistas, com dados do CISS e conforme o seu perfil de acesso.'
                )}
              </p>
              <div className="mx-auto mt-8 grid max-w-2xl gap-3 sm:grid-cols-2">
                {sugestoes.map((s) => (
                  <button
                    key={s}
                    onClick={() => enviar(s)}
                    className="rounded-xl border border-zinc-200 bg-white p-4 text-left text-base hover:border-lobato dark:border-zinc-800 dark:bg-zinc-900"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {conversaId && !pensando && mensagens.some((m) => m.papel === 'lobot' && !m.erro) && (
            <div className="flex justify-end">
              <Link
                href={`/relatorio/${conversaId}`}
                className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm text-zinc-600 hover:border-lobato dark:border-zinc-700 dark:text-zinc-300"
              >
                Montar relatório
              </Link>
            </div>
          )}
          <ListaMensagens mensagens={mensagens} />

          {pensando && <div className="my-4 animate-pulse px-2 text-sm text-zinc-500 dark:text-zinc-400">{especialista ? `${especialista} está analisando…` : 'Analisando…'}</div>}
          <div ref={fim} />
        </div>
      </main>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          enviar(texto);
        }}
        className="border-t border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900"
      >
        <div className="mx-auto flex max-w-4xl gap-2">
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                enviar(texto);
              }
            }}
            rows={1}
            placeholder="Escreva sua pergunta…"
            className="flex-1 resize-none rounded-xl border border-zinc-300 px-3 py-2 text-base outline-none focus:border-lobato dark:border-zinc-700 dark:bg-zinc-950 dark:placeholder-zinc-500"
          />
          <button
            type="submit"
            disabled={pensando || !texto.trim()}
            className="rounded-xl bg-lobato px-5 text-base font-medium text-white hover:bg-lobato-escuro disabled:opacity-50"
          >
            Enviar
          </button>
        </div>
      </form>
      </div>
      </div>
    </div>
  );
}
