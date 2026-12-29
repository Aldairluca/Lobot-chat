'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { bloqueioDoLobot, LOJAS, MODULOS, type FerramentaCatalogo } from '@/lib/catalogo';
import { BotaoTema } from '../../tema';
import { BotaoVoltar } from '../../voltar';
import { PainelSkills } from './skills';
import { PainelSugestoes } from './sugestoes';

interface Perfil {
  perfil: string;
  especialista: string;
  instrucoes: string;
  usuarios: string[];
  modulos: string[];
  lojas: number[];
  ver_vendedores: boolean;
  ver_desconto: boolean;
  ver_margem: boolean;
  ver_faturamento: boolean;
  vendedor: number | null;
  ferramentas: string[] | null;
}

interface Registro {
  id: number;
  quando: string;
  autor: string;
  perfil: string;
  acao: string;
  resumo: string;
}

interface Conta {
  email: string;
  perfil: string | null;
  temConta: boolean;
}

const VAZIO: Perfil = {
  perfil: '',
  especialista: '',
  instrucoes: '',
  usuarios: [],
  modulos: ['vendas'],
  lojas: [1, 2, 3, 4],
  ver_vendedores: false,
  ver_desconto: false,
  ver_margem: false,
  ver_faturamento: false,
  vendedor: null,
  ferramentas: [],
};

const campo =
  'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-lobato dark:border-zinc-700 dark:bg-zinc-950';
const caixa = 'rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900';
const rotulo = 'mb-1 block text-sm font-medium';
const dica = 'text-xs text-zinc-500 dark:text-zinc-400';

function quando(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Manaus', dateStyle: 'short', timeStyle: 'short' });
}

/** admin primeiro, depois os outros por nome, vendedores individuais no fim. */
function ordem(a: Perfil, b: Perfil): number {
  const peso = (p: Perfil) => (p.perfil === 'admin' ? 0 : p.perfil.startsWith('vendedor-') ? 2 : 1);
  return peso(a) - peso(b) || a.especialista.localeCompare(b.especialista);
}

export default function Especialistas() {
  const router = useRouter();
  const [perfis, setPerfis] = useState<Perfil[]>([]);
  const [catalogo, setCatalogo] = useState<FerramentaCatalogo[]>([]);
  const [modulosServidor, setModulosServidor] = useState<string[]>([]);
  const [historico, setHistorico] = useState<Registro[]>([]);
  const [contas, setContas] = useState<Conta[]>([]);
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const [aba, setAba] = useState<'especialistas' | 'sugestoes' | 'skills'>('especialistas');
  const [form, setForm] = useState<Perfil | null>(null);
  const [novo, setNovo] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [semAcesso, setSemAcesso] = useState('');
  const [aviso, setAviso] = useState<{ texto: string; erro: boolean } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    const r = await fetch('/api/admin/especialistas');
    if (r.status === 401) return router.replace('/login');
    const d = await r.json();
    if (r.status === 403) setSemAcesso(d.erro);
    else if (!r.ok) setAviso({ texto: d.erro, erro: true });
    else {
      setPerfis([...d.perfis].sort(ordem));
      setCatalogo(d.catalogo);
      setModulosServidor(d.modulosServidor);
      setHistorico(d.historico);
    }
    const u = await fetch('/api/admin/usuarios').catch(() => null);
    if (u?.ok) setContas(((await u.json()).usuarios ?? []).filter((c: Conta) => c.temConta));
    setCarregando(false);
    return d.perfis as Perfil[] | undefined;
  }, [router]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  function abrir(p: Perfil) {
    setSelecionado(p.perfil);
    setForm(structuredClone(p));
    setNovo(false);
    setAviso(null);
  }

  function criarNovo() {
    setSelecionado(null);
    setForm(structuredClone(VAZIO));
    setNovo(true);
    setAviso(null);
  }

  const original = perfis.find((p) => p.perfil === selecionado) ?? null;
  const alterado = !!form && (novo || JSON.stringify(form) !== JSON.stringify(original));

  function mudar<K extends keyof Perfil>(chave: K, valor: Perfil[K]) {
    setForm((f) => (f ? { ...f, [chave]: valor } : f));
  }

  function alternar<T>(lista: T[], item: T): T[] {
    return lista.includes(item) ? lista.filter((x) => x !== item) : [...lista, item];
  }

  async function pedir(metodo: string, url: string, corpo: object, sucesso: string): Promise<boolean> {
    setOcupado(true);
    setAviso(null);
    try {
      const r = await fetch(url, { method: metodo, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setAviso({ texto: d.erro ?? 'Não deu certo. Tente de novo.', erro: true });
        return false;
      }
      setAviso({ texto: sucesso, erro: false });
      return true;
    } catch {
      setAviso({ texto: 'Não consegui falar com o servidor. Tente de novo.', erro: true });
      return false;
    } finally {
      setOcupado(false);
    }
  }

  async function salvar() {
    if (!form) return;
    if (!novo && form.usuarios.length && !confirm(`Salvar? ${form.usuarios.length} pessoa(s) deste especialista passam a seguir a regra nova na próxima pergunta.`)) return;
    const { usuarios: _u, ...dados } = form;
    const ok = await pedir(novo ? 'POST' : 'PUT', '/api/admin/especialistas', dados, novo ? `Especialista "${form.especialista}" criado.` : 'Alterações salvas.');
    if (!ok) return;
    const lista = await carregar();
    const atual = lista?.find((p) => p.perfil === form.perfil);
    if (atual) abrir(atual);
  }

  async function apagar() {
    if (!form || !confirm(`Apagar o especialista "${form.especialista}"? Esta ação fica no histórico.`)) return;
    const ok = await pedir('DELETE', '/api/admin/especialistas', { perfil: form.perfil }, 'Especialista apagado.');
    if (ok) {
      setForm(null);
      setSelecionado(null);
      carregar();
    }
  }

  async function adicionarPessoa(email: string) {
    if (!form || !email) return;
    const c = contas.find((x) => x.email === email);
    const de = c?.perfil ? ` (sai de "${c.perfil}")` : '';
    if (!confirm(`Colocar ${email} em "${form.especialista}"${de}?`)) return;
    const ok = await pedir('PATCH', '/api/admin/usuarios', { email, perfil: form.perfil }, `${email} agora é atendido por ${form.especialista}.`);
    if (!ok) return;
    const lista = await carregar();
    const atual = lista?.find((p) => p.perfil === form.perfil);
    if (atual) setForm((f) => (f ? { ...f, usuarios: atual.usuarios } : f));
  }

  const regra = form ?? VAZIO;
  const grupos = useMemo(() => {
    const mods = ['*', ...MODULOS.filter((m) => regra.modulos.includes(m))];
    const conhecidos = new Set(catalogo.map((f) => f.nome));
    const extras: FerramentaCatalogo[] = (regra.ferramentas ?? [])
      .filter((n) => !conhecidos.has(n))
      .map((nome) => ({ nome, modulo: '?', titulo: nome, mostra: 'sem descrição (ferramenta nova do Lobot?)' }));
    return [
      ...mods.map((m) => ({ modulo: m, itens: catalogo.filter((f) => f.modulo === m) })),
      ...(extras.length ? [{ modulo: '?', itens: extras }] : []),
    ].filter((g) => g.itens.length);
  }, [catalogo, regra.modulos, regra.ferramentas]);

  const todas = regra.ferramentas === null;
  const historicoDoPerfil = historico.filter((h) => h.perfil === selecionado);
  const ehVendedorIndividual = !!form?.perfil.startsWith('vendedor-');

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between border-b border-zinc-200 bg-white px-5 py-3 text-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex min-w-0 items-center gap-2">
          <BotaoVoltar href="/" para="o chat" />
          <div className="font-semibold">
            Lobot <span className="text-lobato">·</span> Especialistas
          </div>
        </div>
        <div className="flex items-center gap-3 text-zinc-500 dark:text-zinc-400">
          <Link href="/admin" className="rounded-md px-2 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-800">
            Usuários
          </Link>
          <BotaoTema />
        </div>
      </header>

      <nav className="flex gap-1 border-b border-zinc-200 bg-white px-5 text-sm dark:border-zinc-800 dark:bg-zinc-900">
        {([
          ['especialistas', 'Especialistas'],
          ['sugestoes', 'Sugestões'],
          ['skills', 'Skills'],
        ] as const).map(([id, rotulo]) => (
          <button
            key={id}
            onClick={() => setAba(id)}
            className={`-mb-px border-b-2 px-3 py-2 font-medium ${
              aba === id ? 'border-lobato text-lobato-escuro dark:text-orange-300' : 'border-transparent text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
            }`}
          >
            {rotulo}
          </button>
        ))}
      </nav>

      {semAcesso ? (
        <p className="p-6 text-sm text-zinc-500 dark:text-zinc-400">{semAcesso}</p>
      ) : aba === 'sugestoes' ? (
        <PainelSugestoes />
      ) : aba === 'skills' ? (
        <PainelSkills />
      ) : carregando ? (
        <p className="p-6 text-sm text-zinc-500 dark:text-zinc-400">Carregando…</p>
      ) : semAcesso ? (
        <p className="p-6 text-sm text-zinc-500 dark:text-zinc-400">{semAcesso}</p>
      ) : (
        <div className="flex min-h-0 flex-1">
          <aside className="flex w-72 shrink-0 flex-col border-r border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            <div className="p-3">
              <button
                onClick={criarNovo}
                className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-left text-sm font-medium hover:border-lobato dark:border-zinc-700"
              >
                + Novo especialista
              </button>
            </div>
            <ul className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
              {perfis.map((p) => (
                <li key={p.perfil}>
                  <button
                    onClick={() => abrir(p)}
                    className={`block w-full rounded-lg px-3 py-2 text-left text-sm ${
                      p.perfil === selecionado
                        ? 'bg-lobato-claro text-lobato-escuro dark:bg-lobato/20 dark:text-orange-300'
                        : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <span className="block truncate font-medium">{p.especialista || p.perfil}</span>
                    <span className="block truncate text-xs text-zinc-400 dark:text-zinc-500">
                      {p.perfil} · {p.usuarios.length} pessoa(s)
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          <main className="flex-1 overflow-y-auto">
            <div className="mx-auto max-w-4xl space-y-5 px-4 py-6">
              {aviso && (
                <p
                  className={`rounded-lg px-4 py-2 text-sm ${
                    aviso.erro
                      ? 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300'
                      : 'bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-300'
                  }`}
                >
                  {aviso.texto}
                </p>
              )}

              {!form ? (
                <div className="mt-16 text-center text-sm text-zinc-500 dark:text-zinc-400">
                  <p>Escolha um especialista à esquerda para ver e editar o que ele pode mostrar.</p>
                  <p className="mt-2">Toda mudança fica no histórico, com quem fez e quando.</p>
                </div>
              ) : (
                <>
                  <section className={caixa}>
                    <h2 className="mb-4 font-semibold">{novo ? 'Novo especialista' : form.especialista || form.perfil}</h2>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label className={rotulo}>Nome do especialista</label>
                        <input value={form.especialista} onChange={(e) => mudar('especialista', e.target.value)} placeholder="ex.: Analista de compras" className={campo} />
                        <p className={`mt-1 ${dica}`}>Aparece no topo do chat de quem é atendido por ele.</p>
                      </div>
                      <div>
                        <label className={rotulo}>Código do perfil</label>
                        <input
                          value={form.perfil}
                          disabled={!novo}
                          onChange={(e) => mudar('perfil', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                          placeholder="ex.: compras"
                          className={`${campo} font-mono disabled:opacity-60`}
                        />
                        <p className={`mt-1 ${dica}`}>{novo ? 'Letras minúsculas, números e hífen. Não muda depois.' : 'Não muda (é a chave no perfis.yaml).'}</p>
                      </div>
                    </div>
                    <div className="mt-4">
                      <label className={rotulo}>Instruções</label>
                      <textarea
                        value={form.instrucoes}
                        onChange={(e) => mudar('instrucoes', e.target.value)}
                        rows={4}
                        placeholder="Como responder a esse público e o que NÃO mostrar (ex.: não informe venda líquida nem margem)."
                        className={campo}
                      />
                      <p className={`mt-1 ${dica}`}>
                        As instruções orientam o especialista, mas quem garante o bloqueio são as travas e as ferramentas abaixo.
                      </p>
                    </div>
                  </section>

                  <section className={caixa}>
                    <h3 className="mb-3 font-semibold">Acesso</h3>
                    <div className="grid gap-5 sm:grid-cols-3">
                      <div>
                        <p className={rotulo}>Módulos</p>
                        {MODULOS.map((m) => (
                          <label key={m} className="flex items-center gap-2 text-sm">
                            <input type="checkbox" checked={form.modulos.includes(m)} onChange={() => mudar('modulos', alternar(form.modulos, m))} />
                            {m}
                            {!modulosServidor.includes(m) && <span className={dica}>(desligado no chat)</span>}
                          </label>
                        ))}
                      </div>
                      <div>
                        <p className={rotulo}>Lojas</p>
                        {Object.entries(LOJAS).map(([id, nome]) => (
                          <label key={id} className="flex items-center gap-2 text-sm">
                            <input type="checkbox" checked={form.lojas.includes(Number(id))} onChange={() => mudar('lojas', alternar(form.lojas, Number(id)))} />
                            {nome}
                          </label>
                        ))}
                      </div>
                      <div>
                        <p className={rotulo}>Pode ver</p>
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" checked={form.ver_margem} onChange={() => mudar('ver_margem', !form.ver_margem)} />
                          custo, lucro e margem
                        </label>
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" checked={form.ver_faturamento} onChange={() => mudar('ver_faturamento', !form.ver_faturamento)} />
                          faturamento e valores vendidos (R$)
                        </label>
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" checked={form.ver_vendedores} disabled={form.vendedor !== null} onChange={() => mudar('ver_vendedores', !form.ver_vendedores)} />
                          números por vendedor
                        </label>
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" checked={form.ver_desconto} disabled={form.vendedor !== null} onChange={() => mudar('ver_desconto', !form.ver_desconto)} />
                          descontos
                        </label>
                        <label className="mt-3 block text-sm">
                          Só as vendas do vendedor (código)
                          <input
                            inputMode="numeric"
                            value={form.vendedor ?? ''}
                            onChange={(e) => {
                              const v = e.target.value.replace(/\D/g, '');
                              setForm((f) => (f ? { ...f, vendedor: v ? Number(v) : null, ...(v ? { ver_vendedores: false, ver_desconto: false } : {}) } : f));
                            }}
                            placeholder="vazio = não é vendedor"
                            className={`${campo} mt-1`}
                          />
                        </label>
                      </div>
                    </div>
                  </section>

                  <section className={caixa}>
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold">Ferramentas</h3>
                      <div className="flex gap-4 text-sm">
                        <label className="flex items-center gap-2">
                          <input type="radio" checked={!todas} onChange={() => mudar('ferramentas', [])} />
                          só as marcadas
                        </label>
                        <label className="flex items-center gap-2">
                          <input type="radio" checked={todas} onChange={() => mudar('ferramentas', null)} />
                          todas dos módulos
                        </label>
                      </div>
                    </div>
                    <p className={`mb-3 ${dica}`}>
                      Ao lado de cada uma está o que ela mostra. As marcadas em vermelho o Lobot bloqueia neste perfil mesmo se liberadas.
                    </p>
                    {grupos.map((g) => (
                      <div key={g.modulo} className="mb-4">
                        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-400">
                          {g.modulo === '*' ? 'apoio (todos os módulos)' : g.modulo === '?' ? 'fora do catálogo' : g.modulo}
                        </p>
                        <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                          {g.itens.map((f) => {
                            const bloqueio = g.modulo === '?' ? null : bloqueioDoLobot(f, form);
                            const marcada = todas || (form.ferramentas ?? []).includes(f.nome);
                            return (
                              <li key={`${g.modulo}-${f.nome}`} className="flex items-start gap-3 py-2">
                                <input
                                  type="checkbox"
                                  className="mt-1"
                                  disabled={todas}
                                  checked={marcada}
                                  onChange={() => mudar('ferramentas', alternar(form.ferramentas ?? [], f.nome))}
                                />
                                <div className="min-w-0 text-sm">
                                  <span className="font-medium">{f.titulo}</span>{' '}
                                  <span className="font-mono text-xs text-zinc-400">{f.nome}</span>
                                  <p className={dica}>mostra: {f.mostra}</p>
                                  {bloqueio && marcada && <p className="text-xs text-red-600 dark:text-red-400">o Lobot bloqueia: {bloqueio}</p>}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </section>

                  {!novo && (
                    <section className={caixa}>
                      <h3 className="mb-3 font-semibold">Pessoas atendidas ({form.usuarios.length})</h3>
                      {form.usuarios.length ? (
                        <ul className="mb-3 space-y-1 text-sm">
                          {form.usuarios.map((u) => (
                            <li key={u}>{u}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className={`mb-3 ${dica}`}>Ninguém ainda.</p>
                      )}
                      {ehVendedorIndividual ? (
                        <p className={dica}>Perfil individual de vendedor: a pessoa entra pela tela Usuários, escolhendo Vendedor.</p>
                      ) : (
                        <select value="" disabled={ocupado} onChange={(e) => adicionarPessoa(e.target.value)} className={`${campo} sm:w-96`}>
                          <option value="">+ colocar uma pessoa neste especialista…</option>
                          {contas
                            .filter((c) => !form.usuarios.includes(c.email))
                            .map((c) => (
                              <option key={c.email} value={c.email}>
                                {c.email}
                                {c.perfil ? ` (hoje: ${c.perfil})` : ' (sem perfil)'}
                              </option>
                            ))}
                        </select>
                      )}
                      <p className={`mt-2 ${dica}`}>
                        Para criar login, trocar senha ou tirar o acesso, use a tela <Link href="/admin" className="underline">Usuários</Link>.
                      </p>
                    </section>
                  )}

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      onClick={salvar}
                      disabled={ocupado || !alterado}
                      className="rounded-lg bg-lobato px-5 py-2 text-sm font-medium text-white hover:bg-lobato-escuro disabled:opacity-50"
                    >
                      {novo ? 'Criar especialista' : 'Salvar alterações'}
                    </button>
                    {alterado && !novo && (
                      <button onClick={() => original && abrir(original)} className="rounded-lg px-3 py-2 text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800">
                        Descartar
                      </button>
                    )}
                    {!novo && form.perfil !== 'admin' && !form.usuarios.length && (
                      <button onClick={apagar} disabled={ocupado} className="ml-auto rounded-lg px-3 py-2 text-sm text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950">
                        Apagar especialista
                      </button>
                    )}
                  </div>

                  {!novo && (
                    <section className={caixa}>
                      <h3 className="mb-3 font-semibold">Histórico</h3>
                      {historicoDoPerfil.length ? (
                        <ul className="space-y-2 text-sm">
                          {historicoDoPerfil.map((h) => (
                            <li key={h.id} className="border-l-2 border-zinc-200 pl-3 dark:border-zinc-700">
                              <span className={dica}>
                                {quando(h.quando)} · {h.autor} · {h.acao}
                              </span>
                              <p>{h.resumo}</p>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className={dica}>Nenhuma mudança registrada ainda (o histórico começa a partir desta versão).</p>
                      )}
                    </section>
                  )}
                </>
              )}
            </div>
          </main>
        </div>
      )}
    </div>
  );
}
