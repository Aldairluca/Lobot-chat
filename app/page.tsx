'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { emojiDo, nomeDoGrupo, placeholderDe } from '@/lib/grupos';
import { CHIP_RELATORIO } from '@/lib/proximas';
import { supabaseNavegador } from '@/lib/supabase-navegador';
import { MAX_POR_CONVERSA, MAX_POR_PERGUNTA, ACEITOS } from '@/lib/arquivos-texto';
import { EtiquetasAnexo, subirArquivo, type AnexoPendente } from './anexos';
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

/** Id do pedido (crypto.randomUUID só existe em HTTPS; pelo IP o chat é http). */
function novoId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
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
  const [avisoCampo, setAvisoCampo] = useState<string | null>(null);
  /** Pedido em análise: o que a pessoa acrescentar enquanto o Lobot pensa vai para ele. */
  const pedidoAtual = useRef<string | null>(null);
  // Parar a análise: cancela a espera da resposta e devolve a pergunta ao campo.
  const controleEnvio = useRef<AbortController | null>(null);
  const devolverAoCampo = useRef<string | null>(null);
  const [parando, setParando] = useState(false);
  // Fotos e arquivos da pergunta que está sendo escrita.
  const [anexos, setAnexos] = useState<AnexoPendente[]>([]);
  const [arrastando, setArrastando] = useState(false);
  const seletorArquivo = useRef<HTMLInputElement>(null);
  const [acrescentando, setAcrescentando] = useState(false);
  /** Muda a cada envio: o microfone para de ouvir (a fala não volta para o campo já limpo). */
  const [envios, setEnvios] = useState(0);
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

  /** Anexa arquivos à pergunta (botão 📎, Ctrl+V de print ou arrastar). Sobe na hora; a foto é reduzida antes. */
  async function adicionarArquivos(lista: File[]) {
    if (!lista.length) return;
    if (pensando) {
      setAvisoCampo('Espere a resposta chegar para anexar arquivos.');
      return;
    }
    const naConversa = new Set(mensagens.flatMap((m) => m.arquivos?.map((a) => a.id) ?? [])).size;
    const vagas = Math.min(MAX_POR_PERGUNTA - anexos.length, MAX_POR_CONVERSA - naConversa - anexos.length);
    if (vagas <= 0) {
      setAvisoCampo(
        naConversa + anexos.length >= MAX_POR_CONVERSA
          ? `Esta conversa já tem ${MAX_POR_CONVERSA} arquivos. Comece uma conversa nova para mandar mais.`
          : `Dá para mandar até ${MAX_POR_PERGUNTA} arquivos por pergunta.`,
      );
      return;
    }
    setAvisoCampo(lista.length > vagas ? `Só cabem mais ${vagas} arquivo(s) nesta pergunta; os outros ficaram de fora.` : null);
    const escolhidos = lista.slice(0, vagas).map((f) => ({
      f,
      chave: novoId(),
      previa: f.type.startsWith('image/') ? URL.createObjectURL(f) : undefined,
    }));
    setAnexos((a) => [...a, ...escolhidos.map((e) => ({ chave: e.chave, nome: e.f.name || 'imagem.png', previa: e.previa }))]);
    await Promise.all(
      escolhidos.map(async (e) => {
        const r = await subirArquivo(e.f);
        if ('erro' in r) {
          setAnexos((a) => a.filter((x) => x.chave !== e.chave));
          setAvisoCampo(r.erro);
        } else {
          setAnexos((a) => a.map((x) => (x.chave === e.chave ? { ...x, id: r.id, nome: r.nome, tipo: r.tipo } : x)));
        }
      }),
    );
  }

  function tirarAnexo(chave: string) {
    const a = anexos.find((x) => x.chave === chave);
    if (a?.id) fetch(`/api/arquivos/${a.id}`, { method: 'DELETE' }).catch(() => {});
    if (a?.previa) URL.revokeObjectURL(a.previa);
    setAnexos((l) => l.filter((x) => x.chave !== chave));
  }

  async function enviar(pergunta: string, grupo: string | null = comoGrupo, skillId: string | null = null) {
    if (pensando) return;
    if (anexos.some((a) => !a.id)) {
      setAvisoCampo('Espere os arquivos terminarem de subir.');
      return;
    }
    const prontos = anexos;
    const p = pergunta.trim() || (prontos.length ? 'Analise o arquivo anexado.' : '');
    if (!p) return;
    const minha: Mensagem = {
      papel: 'usuario',
      texto: p,
      ...(prontos.length ? { arquivos: prontos.map((a) => ({ id: a.id!, nome: a.nome, tipo: a.tipo! })) } : {}),
    };
    const novas: Mensagem[] = [...mensagens, minha];
    setAnexos([]);
    const pedidoId = novoId();
    pedidoAtual.current = pedidoId;
    const controle = new AbortController();
    controleEnvio.current = controle;
    devolverAoCampo.current = null;
    setMensagens(novas);
    setTexto('');
    setAvisoCampo(null);
    setEnvios((n) => n + 1);
    setPensando(true);
    try {
      const r = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversaId,
          ...(grupo ? { comoGrupo: grupo } : {}),
          ...(skillId ? { skillId } : {}),
          pedidoId,
          mensagens: novas
            .filter((m) => !m.erro)
            .map(({ papel, texto, arquivos }) => ({ papel, texto, ...(arquivos?.length ? { arquivos: arquivos.map((a) => a.id) } : {}) })),
        }),
        signal: controle.signal,
      });
      if (r.status === 401) {
        router.replace('/login');
        return;
      }
      const d = await r.json();
      if (d.parado) {
        voltarPerguntaAoCampo(p);
        return;
      }
      if (d.conversaId) {
        setConversaId(d.conversaId);
        carregarConversas();
        // O título automático fica pronto alguns segundos depois da resposta.
        setTimeout(carregarConversas, 6000);
      }
      // A pergunta volta do servidor com o que entrou na análise ("+ …").
      const pergunta: Mensagem = { ...minha, texto: typeof d.pergunta === 'string' && d.pergunta ? d.pergunta : p };
      setMensagens([...mensagens, pergunta, d.erro ? { papel: 'lobot', texto: d.erro, erro: true } : { papel: 'lobot', texto: d.texto, ferramentas: d.ferramentas, proximas: d.proximas, fontes: d.fontes }]);
      const tarde: string[] = Array.isArray(d.naoUsados) ? d.naoUsados : [];
      if (tarde.length) {
        setTexto((t) => [t.trim(), ...tarde].filter(Boolean).join(' '));
        setAvisoCampo('O que você acrescentou chegou quando a resposta já estava pronta. Está no campo: envie como nova pergunta.');
      }
    } catch {
      if (controle.signal.aborted) voltarPerguntaAoCampo(p);
      else setMensagens([...novas, { papel: 'lobot', texto: 'Não consegui falar com o servidor. Tente de novo.', erro: true }]);
    } finally {
      pedidoAtual.current = null;
      controleEnvio.current = null;
      setPensando(false);
    }

    /** Análise parada: tira a pergunta da conversa (nada foi salvo) e devolve o texto ao campo para ajustar. */
    function voltarPerguntaAoCampo(original: string) {
      const volta = devolverAoCampo.current ?? original;
      setMensagens(mensagens);
      setAnexos((a) => [...prontos, ...a]);
      setTexto((t) => [volta, t.trim()].filter(Boolean).join('\n'));
      setAvisoCampo('Análise parada. A pergunta voltou para o campo: ajuste e envie de novo.');
    }
  }

  /** Botão Parar: o servidor para a análise (nada é salvo) e a tela deixa de esperar a resposta. */
  async function pararAnalise() {
    const pedidoId = pedidoAtual.current;
    if (!pedidoId || parando) return;
    setParando(true);
    setEnvios((n) => n + 1);
    try {
      const r = await fetch('/api/chat/parar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pedidoId }),
      });
      const d = await r.json().catch(() => ({}));
      if (d.ok) {
        // A pergunta como está na tela (com os acréscimos "+ …").
        const i = mensagens.map((m) => m.papel).lastIndexOf('usuario');
        devolverAoCampo.current = i >= 0 ? mensagens[i].texto : null;
        controleEnvio.current?.abort();
      } else {
        setAvisoCampo('A resposta já estava pronta: ela aparece em instantes.');
      }
    } catch {
      setAvisoCampo('Não consegui parar agora. Tente de novo.');
    } finally {
      setParando(false);
    }
  }

  /** Enquanto o Lobot pensa: manda a informação para a análise em andamento e mostra junto da pergunta. */
  async function acrescentarInfo(info: string) {
    const t = info.trim();
    const pedidoId = pedidoAtual.current;
    if (!t || !pedidoId || acrescentando) return;
    setAcrescentando(true);
    setEnvios((n) => n + 1);
    try {
      const r = await fetch('/api/chat/acrescentar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pedidoId, texto: t }),
      });
      const d = await r.json().catch(() => ({}));
      if (d.ok) {
        setTexto('');
        setAvisoCampo(null);
        setMensagens((ms) => {
          const i = ms.map((m) => m.papel).lastIndexOf('usuario');
          return i < 0 ? ms : ms.map((m, j) => (j === i ? { ...m, texto: `${m.texto}\n\n+ ${t}` } : m));
        });
      } else if (d.motivo === 'limite') {
        setAvisoCampo(`Dá para acrescentar até ${d.max ?? 3} informações por pergunta. Envie o resto quando a resposta chegar.`);
      } else {
        setAvisoCampo('A resposta já está saindo. Envie isso como nova pergunta quando ela chegar.');
      }
    } catch {
      setAvisoCampo('Não consegui acrescentar agora. Envie como nova pergunta quando a resposta chegar.');
    } finally {
      setAcrescentando(false);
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

      <div
        className="relative flex min-w-0 flex-1 flex-col"
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          setArrastando(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastando(false);
        }}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          setArrastando(false);
          adicionarArquivos(Array.from(e.dataTransfer.files));
        }}
      >
      {arrastando && (
        <div className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-2xl border-2 border-dashed border-lobato bg-white/80 text-lg font-medium text-lobato dark:bg-zinc-900/80">
          Solte aqui para anexar à pergunta
        </div>
      )}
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
          if (pensando) acrescentarInfo(texto);
          else enviar(texto);
        }}
        className="border-t border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900"
      >
        {avisoCampo && (
          <p className="mx-auto mb-2 flex max-w-4xl items-start justify-between gap-2 rounded-lg bg-amber-50 px-3 py-1.5 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-300">
            <span>{avisoCampo}</span>
            <button type="button" onClick={() => setAvisoCampo(null)} aria-label="Fechar aviso" className="shrink-0">
              ✕
            </button>
          </p>
        )}
        <EtiquetasAnexo anexos={anexos} onTirar={tirarAnexo} />
        <div className="mx-auto flex max-w-4xl gap-2">
          <input
            ref={seletorArquivo}
            type="file"
            accept={ACEITOS}
            multiple
            hidden
            onChange={(e) => {
              adicionarArquivos(Array.from(e.target.files ?? []));
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => seletorArquivo.current?.click()}
            disabled={pensando}
            title="Anexar foto, PDF, Excel, CSV ou texto (também dá para colar um print ou arrastar o arquivo)"
            aria-label="Anexar arquivo"
            className="rounded-xl border border-zinc-300 px-3 text-lg hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            📎
          </button>
          <textarea
            ref={campo}
            data-tour="pergunta"
            value={texto}
            onChange={(e) => {
              if (tourAberto) fecharTour();
              setTexto(e.target.value);
            }}
            onPaste={(e) => {
              const fotos = Array.from(e.clipboardData.files);
              if (!fotos.length) return;
              e.preventDefault();
              adicionarArquivos(fotos);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (pensando) acrescentarInfo(texto);
                else enviar(texto);
              }
            }}
            rows={1}
            placeholder={pensando ? 'Acrescente uma informação à análise…' : 'Escreva sua pergunta…'}
            className="flex-1 resize-none rounded-xl border border-zinc-300 px-3 py-2 text-base outline-none focus:border-lobato dark:border-zinc-700 dark:bg-zinc-950 dark:placeholder-zinc-500"
          />
          <BotaoMicrofone
            texto={texto}
            sinalParar={envios}
            onErro={setAvisoCampo}
            onTexto={(t) => {
              if (tourAberto) fecharTour();
              setTexto(t);
            }}
          />
          <button
            type="submit"
            disabled={pensando ? !texto.trim() || acrescentando : !texto.trim() && !anexos.length}
            title={pensando ? 'Acrescentar esta informação à análise em andamento' : undefined}
            className="rounded-xl bg-lobato px-5 text-base font-medium text-white hover:bg-lobato-escuro disabled:opacity-50"
          >
            {pensando ? 'Acrescentar' : 'Enviar'}
          </button>
          {pensando && (
            <button
              type="button"
              onClick={pararAnalise}
              disabled={parando}
              title="Parar a análise. A pergunta volta para o campo e nada é salvo."
              className="rounded-xl border border-zinc-300 px-4 text-base font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              {parando ? 'Parando…' : 'Parar'}
            </button>
          )}
        </div>
      </form>
      </div>
      </div>
      <Tour aberto={tourAberto} onFechar={fecharTour} />
    </div>
  );
}
