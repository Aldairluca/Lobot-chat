'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { emojiDo, nomeDoGrupo, placeholderDe } from '@/lib/grupos';
import { CHIP_RELATORIO } from '@/lib/proximas';
import { supabaseNavegador } from '@/lib/supabase-navegador';
import { ListaConversas, ListaMensagens, type Conversa, type Mensagem } from './mensagens';
import { BotaoMicrofone } from './microfone';
import { MinhasSkills } from './skills';
import { BotaoTema } from './tema';
import { Tour } from './tour';

interface Sugestao {
  id: string;
  titulo: string;
  pergunta: string;
  icone: string | null;
}

export default function Chat() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [especialista, setEspecialista] = useState('');
  const [admin, setAdmin] = useState(false);
  /** Sugestões do especialista da pessoa; null enquanto carrega. */
  const [sugestoes, setSugestoes] = useState<Sugestao[] | null>(null);
  const [nome, setNome] = useState<string | null>(null);
  /** Teste do admin (botão Testar das sugestões): responde como esse grupo de especialista. */
  const [comoGrupo, setComoGrupo] = useState<string | null>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [conversaId, setConversaId] = useState<string | null>(null);
  const [conversas, setConversas] = useState<Conversa[]>([]);
  const [listaAberta, setListaAberta] = useState(false);
  const [texto, setTexto] = useState('');
  const [pensando, setPensando] = useState(false);
  const [erroVoz, setErroVoz] = useState<string | null>(null);
  const [skillSalva, setSkillSalva] = useState(false);

  // Volta da tela de nova skill (/?skills=1): avisa que salvou.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (!q.has('skills')) return;
    setSkillSalva(true);
    window.history.replaceState(null, '', '/');
  }, []);
  const fim = useRef<HTMLDivElement>(null);
  /** Tour guiado: aberto agora? O servidor diz se a pessoa ainda não viu a versão atual. */
  const [tourAberto, setTourAberto] = useState(false);
  const [tourPendente, setTourPendente] = useState(false);
  const tourIniciado = useRef(false);

  useEffect(() => {
    fetch('/api/tour')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setTourPendente(Boolean(d?.mostrar)))
      .catch(() => {});
  }, []);

  // Primeiro acesso: começa uma vez, meio segundo depois de a tela inicial carregar (cards de sugestão na tela).
  useEffect(() => {
    if (!tourPendente || tourIniciado.current || sugestoes === null || comoGrupo || mensagens.length > 0) return;
    tourIniciado.current = true;
    const t = setTimeout(abrirTour, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tourPendente, sugestoes, comoGrupo, mensagens.length]);

  function abrirTour() {
    setListaAberta(false);
    setTourAberto(true);
  }

  /** Concluiu, pulou, clicou num card ou começou a digitar: fecha e grava a versão atual como vista. */
  const fecharTour = useCallback(() => {
    setTourAberto(false);
    setTourPendente(false);
    fetch('/api/tour', { method: 'POST' }).catch(() => {});
  }, []);

  useEffect(() => {
    supabaseNavegador()
      .auth.getUser()
      .then(({ data }) => setEmail(data.user?.email ?? ''));
    fetch('/api/perfil')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        setEspecialista(d?.especialista ?? '');
        setAdmin(Boolean(d?.admin));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch('/api/sugestoes')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        setNome(d?.nome ?? null);
        setSugestoes(Array.isArray(d?.sugestoes) ? d.sugestoes : []);
      })
      .catch(() => setSugestoes([]));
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
    setComoGrupo(null);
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

  async function enviar(pergunta: string, grupo: string | null = comoGrupo, skillId: string | null = null) {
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
          ...(grupo ? { comoGrupo: grupo } : {}),
          ...(skillId ? { skillId } : {}),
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
        // O título automático fica pronto alguns segundos depois da resposta.
        setTimeout(carregarConversas, 6000);
      }
      setMensagens([...novas, d.erro ? { papel: 'lobot', texto: d.erro, erro: true } : { papel: 'lobot', texto: d.texto, ferramentas: d.ferramentas, proximas: d.proximas, fontes: d.fontes }]);
    } catch {
      setMensagens([...novas, { papel: 'lobot', texto: 'Não consegui falar com o servidor. Tente de novo.', erro: true }]);
    } finally {
      setPensando(false);
    }
  }

  /** Chip de próxima pergunta: registra o clique e envia como mensagem (o de relatório abre o Montar relatório). */
  function usarProxima(texto: string) {
    if (pensando) return;
    fetch('/api/proximas/clique', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texto, ...(comoGrupo ? { comoGrupo } : {}) }),
    }).catch(() => {});
    if (texto === CHIP_RELATORIO) {
      if (conversaId) router.push(`/relatorio/${conversaId}`);
      return;
    }
    enviar(texto);
  }

  /** Card clicado: conta o clique e envia; se tiver [algo a completar], vai para o campo com o trecho selecionado. */
  function usarSugestao(s: Sugestao) {
    if (tourAberto) fecharTour();
    fetch(`/api/sugestoes/${encodeURIComponent(s.id)}/clique`, { method: 'POST' }).catch(() => {});
    const ph = placeholderDe(s.pergunta);
    if (!ph) return enviar(s.pergunta);
    setTexto(s.pergunta);
    requestAnimationFrame(() => {
      campo.current?.focus();
      campo.current?.setSelectionRange(ph.inicio, ph.fim);
    });
  }

  // Botão "Testar" da tela de sugestões (admin): /?testar=<pergunta>&como=<grupo> já envia a pergunta.
  const testeFeito = useRef(false);
  useEffect(() => {
    if (testeFeito.current) return;
    testeFeito.current = true;
    const q = new URLSearchParams(window.location.search);
    const pergunta = q.get('testar');
    const grupo = q.get('como');
    if (!pergunta || !grupo) return;
    window.history.replaceState(null, '', '/');
    setComoGrupo(grupo);
    if (placeholderDe(pergunta)) {
      setTexto(pergunta);
      const ph = placeholderDe(pergunta)!;
      requestAnimationFrame(() => {
        campo.current?.focus();
        campo.current?.setSelectionRange(ph.inicio, ph.fim);
      });
    } else {
      enviar(pergunta, grupo);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const podeRelatorio = Boolean(conversaId) && !pensando && mensagens.some((m) => m.papel === 'lobot' && !m.erro);

  async function sair() {
    await supabaseNavegador().auth.signOut();
    router.replace('/login');
    router.refresh();
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between gap-2 border-b border-zinc-200 bg-white px-3 py-3 text-sm sm:px-5 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <button
            onClick={() => setListaAberta((v) => !v)}
            data-tour="menu"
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
        <div className="flex shrink-0 items-center gap-1 text-sm text-zinc-500 sm:gap-3 dark:text-zinc-400">
          <span className="hidden lg:inline">{email}</span>
          {podeRelatorio ? (
            <Link
              href={`/relatorio/${conversaId}`}
              data-tour="relatorio"
              className="rounded-lg border border-zinc-200 px-2.5 py-1 text-zinc-600 hover:border-lobato dark:border-zinc-700 dark:text-zinc-300"
            >
              <span className="hidden sm:inline">Montar relatório</span>
              <span className="sm:hidden">Relatório</span>
            </Link>
          ) : (
            <button
              type="button"
              disabled
              data-tour="relatorio"
              title="Faça uma pergunta primeiro"
              className="cursor-not-allowed rounded-lg border border-zinc-200 px-2.5 py-1 text-zinc-400 dark:border-zinc-800 dark:text-zinc-600"
            >
              <span className="hidden sm:inline">Montar relatório</span>
              <span className="sm:hidden">Relatório</span>
            </button>
          )}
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
          <button
            onClick={abrirTour}
            className="rounded-md px-2 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            aria-label="Ver tour novamente"
            title="Ver tour novamente"
          >
            ?
          </button>
          <BotaoTema />
          <button onClick={sair} className="rounded-md px-2 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-800">
            Sair
          </button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        <aside
          data-tour="historico"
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
          {comoGrupo && (
            <p className="mb-4 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-300">
              Teste: respondendo como <strong>{nomeDoGrupo(comoGrupo)}</strong>, com as travas desse especialista. A conversa fica
              salva no seu nome.
            </p>
          )}
          {mensagens.length === 0 && (
            <div className="mt-12 text-center">
              <h1 className="text-3xl font-semibold">{nome ? `Oi, ${nome}! O que você quer saber hoje?` : 'Olá! O que você quer saber hoje?'}</h1>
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
              {!comoGrupo && (sugestoes === null || sugestoes.length > 0) && (
                <div className="mx-auto mt-8 grid max-w-3xl grid-cols-1 gap-3 text-left sm:grid-cols-2">
                  {sugestoes === null
                    ? [0, 1, 2, 3].map((i) => (
                        <div key={i} className="h-[5.5rem] animate-pulse rounded-xl border border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900" />
                      ))
                    : sugestoes.map((s) => (
                        <button
                          key={s.id}
                          onClick={() => usarSugestao(s)}
                          disabled={pensando}
                          title={s.pergunta}
                          className="flex items-start gap-3 rounded-xl border border-zinc-200 bg-white p-4 hover:border-lobato disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900"
                        >
                          <span className="text-2xl leading-none" aria-hidden>
                            {emojiDo(s.icone)}
                          </span>
                          <span className="min-w-0">
                            <span className="block font-semibold">{s.titulo}</span>
                            <span className="mt-0.5 line-clamp-2 text-sm text-zinc-500 dark:text-zinc-400">{s.pergunta}</span>
                          </span>
                        </button>
                      ))}
                </div>
              )}
              {skillSalva && (
                <p className="mx-auto mt-6 flex max-w-3xl items-center justify-between gap-2 rounded-lg bg-green-50 px-4 py-2 text-left text-sm text-green-800 dark:bg-green-950 dark:text-green-300">
                  <span>Skill salva. Ela aparece em &quot;Minhas skills&quot;, aqui embaixo.</span>
                  <button onClick={() => setSkillSalva(false)} aria-label="Fechar aviso">
                    ✕
                  </button>
                </p>
              )}
              {!comoGrupo && (
                <MinhasSkills
                  desabilitado={pensando}
                  onRodar={(texto, id) => {
                    if (tourAberto) fecharTour();
                    setSkillSalva(false);
                    enviar(texto, null, id);
                  }}
                />
              )}
            </div>
          )}

          {podeRelatorio && conversaId && (
            <div className="flex justify-end">
              <Link
                href={`/skills/nova?conversa=${encodeURIComponent(conversaId)}`}
                title="Guardar esta conversa como skill, para repetir com outro período ou outra loja"
                className="rounded-lg border border-zinc-200 px-3 py-1 text-sm text-zinc-600 hover:border-lobato dark:border-zinc-700 dark:text-zinc-300"
              >
                ⚡ Gerar skill
              </Link>
            </div>
          )}
          <ListaMensagens mensagens={mensagens} onProxima={pensando ? undefined : usarProxima} />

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
        {erroVoz && (
          <p className="mx-auto mb-2 flex max-w-4xl items-start justify-between gap-2 rounded-lg bg-amber-50 px-3 py-1.5 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-300">
            <span>{erroVoz}</span>
            <button type="button" onClick={() => setErroVoz(null)} aria-label="Fechar aviso" className="shrink-0">
              ✕
            </button>
          </p>
        )}
        <div className="mx-auto flex max-w-4xl gap-2">
          <textarea
            ref={campo}
            data-tour="pergunta"
            value={texto}
            onChange={(e) => {
              if (tourAberto) fecharTour();
              setTexto(e.target.value);
            }}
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
          <BotaoMicrofone
            texto={texto}
            desabilitado={pensando}
            onErro={setErroVoz}
            onTexto={(t) => {
              if (tourAberto) fecharTour();
              setTexto(t);
            }}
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
      <Tour aberto={tourAberto} onFechar={fecharTour} />
    </div>
  );
}
