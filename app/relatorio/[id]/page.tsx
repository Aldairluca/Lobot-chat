'use client';
/* eslint-disable @next/next/no-img-element */
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Mensagem } from '../../mensagens';
import { textoCompleto } from '@/lib/fontes';
import { itemOriginal, pares, type ItemRelatorio, type Par } from '@/lib/relatorio';
import { BotaoVoltar } from '../../voltar';

function agora(): string {
  return new Date().toLocaleString('pt-BR', { timeZone: 'America/Manaus', dateStyle: 'short', timeStyle: 'short' });
}

export default function Relatorio({ params, searchParams }: { params: { id: string }; searchParams: { voltar?: string } }) {
  const router = useRouter();
  const [lista, setLista] = useState<Par[]>([]);
  const [marcadas, setMarcadas] = useState<Set<number>>(new Set());
  const [titulo, setTitulo] = useState('');
  const [deFora, setDeFora] = useState(0);
  const [comentario, setComentario] = useState('');
  /** Itens já preparados (título de seção e só o que foi mostrado); null enquanto prepara. */
  const [preparados, setPreparados] = useState<ItemRelatorio[] | null>(null);
  const [usarOriginais, setUsarOriginais] = useState(false);
  const [dono, setDono] = useState('');
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [geradoEm, setGeradoEm] = useState('');

  useEffect(() => {
    (async () => {
      const r = await fetch(`/api/conversas/${encodeURIComponent(params.id)}`);
      if (r.status === 401) return router.replace('/login');
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErro(d.erro ?? 'Não consegui abrir a conversa.');
      } else {
        const ps = pares(d.mensagens ?? []);
        setLista(ps);
        setDeFora((d.mensagens ?? []).filter((m: Mensagem) => m.papel === 'usuario').length - ps.length);
        setMarcadas(new Set(ps.map((_, i) => i)));
        setTitulo(d.titulo ?? 'Relatório');
        setDono(d.usuario ?? '');
      }
      setCarregando(false);
      setGeradoEm(agora());
      if (!r.ok) return;
      // Títulos de seção e respostas só com o que foi mostrado (a IA reescreve; o servidor confere os números).
      const p = await fetch('/api/relatorio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: params.id }),
      }).catch(() => null);
      const dp = p?.ok ? await p.json().catch(() => null) : null;
      setPreparados(Array.isArray(dp?.itens) ? dp.itens : pares(d.mensagens ?? []).map(itemOriginal));
    })();
  }, [params.id, router]);

  const escolhidas = useMemo(
    () =>
      lista
        .map((p, i) => ({ p, i }))
        .filter(({ i }) => marcadas.has(i))
        .map(({ p, i }) => (usarOriginais || !preparados?.[i] ? itemOriginal(p) : preparados[i])),
    [lista, marcadas, preparados, usarOriginais],
  );

  /** Fontes das respostas que entraram, com o número da seção. */
  const fontesEscolhidas = useMemo(
    () =>
      lista
        .filter((_, i) => marcadas.has(i))
        .map((p, n) => ({ secao: n + 1, linhas: [...new Set((p.fontes ?? []).map(textoCompleto))] }))
        .filter((x) => x.linhas.length),
    [lista, marcadas],
  );

  function alternar(i: number) {
    setMarcadas((s) => {
      const n = new Set(s);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });
  }

  function imprimir() {
    setGeradoEm(agora());
    setTimeout(() => window.print(), 50);
  }

  return (
    <div className="min-h-full">
      <header className="no-print sticky top-0 z-10 flex items-center justify-between border-b border-zinc-200 bg-white px-5 py-3 text-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex min-w-0 items-center gap-2">
          {/* Vindo da tela de conversas do admin, a setinha volta para lá. */}
          {searchParams.voltar?.startsWith('/admin/conversas') ? (
            <BotaoVoltar href={searchParams.voltar} para="as conversas" />
          ) : (
            <BotaoVoltar href="/" para="o chat" />
          )}
          <div className="font-semibold">
            Lobot <span className="text-lobato">·</span> Montar relatório
          </div>
        </div>
        <button
          onClick={imprimir}
          disabled={!escolhidas.length || (!preparados && !usarOriginais)}
          className="rounded-lg bg-lobato px-4 py-2 font-medium text-white hover:bg-lobato-escuro disabled:opacity-50"
        >
          Imprimir / salvar PDF
        </button>
      </header>

      {carregando ? (
        <p className="p-6 text-sm text-zinc-500 dark:text-zinc-400">Carregando…</p>
      ) : erro ? (
        <p className="p-6 text-sm text-red-600 dark:text-red-400">{erro}</p>
      ) : (
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-6 lg:grid-cols-[22rem_1fr]">
          {/* Escolha das perguntas */}
          <aside className="no-print space-y-4">
            <div className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <label className="mb-1 block text-sm font-medium">Título do relatório</label>
              <input
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-lobato dark:border-zinc-700 dark:bg-zinc-950"
              />
              <label className="mb-1 mt-3 block text-sm font-medium">Comentário (opcional)</label>
              <textarea
                value={comentario}
                onChange={(e) => setComentario(e.target.value)}
                rows={3}
                placeholder="Aparece no topo do relatório."
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-lobato dark:border-zinc-700 dark:bg-zinc-950"
              />
              <label className="mt-3 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={usarOriginais} onChange={() => setUsarOriginais(!usarOriginais)} />
                usar as respostas como estão na conversa
              </label>
            </div>

            <div className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="font-medium">
                  Perguntas ({escolhidas.length} de {lista.length})
                </span>
                <span className="space-x-2 text-xs">
                  <button onClick={() => setMarcadas(new Set(lista.map((_, i) => i)))} className="underline">
                    todas
                  </button>
                  <button onClick={() => setMarcadas(new Set())} className="underline">
                    nenhuma
                  </button>
                </span>
              </div>
              {lista.length ? (
                <ul className="space-y-1">
                  {lista.map((p, i) => (
                    <li key={i}>
                      <label className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800">
                        <input type="checkbox" className="mt-1" checked={marcadas.has(i)} onChange={() => alternar(i)} />
                        <span>{p.pergunta}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-zinc-500 dark:text-zinc-400">Esta conversa ainda não tem respostas com dados do CISS.</p>
              )}
              {deFora > 0 && (
                <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
                  {deFora} pergunta(s) ficaram de fora porque a resposta não trouxe dados do CISS (sem acesso, pedido de
                  período, erro).
                </p>
              )}
            </div>
          </aside>

          {/* Prévia: é exatamente o que sai na impressão */}
          <article className="relatorio rounded-2xl border border-zinc-200 bg-white p-8 text-zinc-900 shadow-sm">
            <div className="flex items-center gap-3 border-b border-zinc-200 pb-4">
              <img src="/icon.png" alt="" className="h-12 w-12 rounded-full" />
              <div className="min-w-0">
                <h1 className="text-2xl font-semibold">{titulo || 'Relatório'}</h1>
                <p className="text-sm text-zinc-500">
                  Lobato Casa e Construção · gerado em {geradoEm}
                  {dono ? ` · ${dono}` : ''}
                </p>
              </div>
            </div>

            {comentario.trim() && <p className="mt-4 whitespace-pre-wrap text-base">{comentario.trim()}</p>}

            {!preparados && !usarOriginais && escolhidas.length > 0 && (
              <p className="no-print mt-6 animate-pulse text-sm text-zinc-500">Preparando o relatório (títulos e textos)…</p>
            )}
            {escolhidas.length ? (
              escolhidas.map((p, i) => (
                <section key={i} className="secao mt-6">
                  <h2 className="mb-1 text-lg font-semibold text-lobato-escuro">
                    {i + 1}. {p.titulo}
                  </h2>
                  <div className="resposta text-base">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{ table: ({ children }) => <div className="tabela"><table>{children}</table></div> }}
                    >
                      {p.texto}
                    </ReactMarkdown>
                  </div>
                </section>
              ))
            ) : (
              <p className="no-print mt-6 text-sm text-zinc-500">Marque à esquerda as perguntas que entram no relatório.</p>
            )}

            {fontesEscolhidas.length > 0 && (
              <section className="secao mt-8 border-t border-zinc-200 pt-3 text-xs text-zinc-600">
                <h2 className="mb-1 text-sm font-semibold text-zinc-700">Fontes e filtros utilizados</h2>
                <ul className="space-y-0.5">
                  {fontesEscolhidas.flatMap((x) =>
                    x.linhas.map((l, j) => (
                      <li key={`${x.secao}-${j}`}>
                        <span className="font-medium">{x.secao}.</span> {l}
                      </li>
                    )),
                  )}
                </ul>
              </section>
            )}

            <p className="mt-8 border-t border-zinc-200 pt-3 text-xs text-zinc-400">
              Dados do ERP CISS consultados pelo Lobot, conforme o perfil de acesso de quem perguntou. Documento interno.
            </p>
          </article>
        </div>
      )}
    </div>
  );
}
