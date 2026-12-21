'use client';
import { useCallback, useEffect, useState } from 'react';
import { emojiDo, ICONES } from '@/lib/grupos';

interface Sugestao {
  id: string;
  especialista: string;
  titulo: string;
  pergunta: string;
  icone: string | null;
  ordem: number;
  ativo: boolean;
  cliques: number;
}

interface GrupoTela {
  id: string;
  nome: string;
  temPerfil: boolean;
}

interface Registro {
  id: number;
  quando: string;
  autor: string;
  perfil: string;
  acao: string;
  resumo: string;
}

type Form = { id: string | null; especialista: string; titulo: string; pergunta: string; icone: string | null; ativo: boolean };

const campo =
  'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-lobato dark:border-zinc-700 dark:bg-zinc-950';
const caixa = 'rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900';
const dica = 'text-xs text-zinc-500 dark:text-zinc-400';
const botaoLeve = 'rounded-md px-2 py-1 text-xs hover:bg-zinc-100 disabled:opacity-40 dark:hover:bg-zinc-800';

function quando(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Manaus', dateStyle: 'short', timeStyle: 'short' });
}

/** Aba "Sugestões" da tela Especialistas: perguntas prontas que aparecem na tela inicial de cada especialista. */
export function PainelSugestoes() {
  const [sugestoes, setSugestoes] = useState<Sugestao[]>([]);
  const [grupos, setGrupos] = useState<GrupoTela[]>([]);
  const [historico, setHistorico] = useState<Registro[]>([]);
  const [grupo, setGrupo] = useState('vendedor');
  const [form, setForm] = useState<Form | null>(null);
  const [aviso, setAviso] = useState<{ texto: string; erro: boolean } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [carregando, setCarregando] = useState(true);

  const carregar = useCallback(async () => {
    const r = await fetch('/api/admin/sugestoes');
    const d = await r.json().catch(() => ({}));
    if (!r.ok) setAviso({ texto: d.erro ?? 'Não consegui carregar as sugestões.', erro: true });
    else {
      setSugestoes(d.sugestoes);
      setGrupos(d.grupos);
      setHistorico(d.historico);
    }
    setCarregando(false);
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function pedir(metodo: string, corpo: object, sucesso: string): Promise<boolean> {
    setOcupado(true);
    setAviso(null);
    try {
      const r = await fetch('/api/admin/sugestoes', { method: metodo, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setAviso({ texto: d.erro ?? 'Não deu certo. Tente de novo.', erro: true });
        return false;
      }
      if (sucesso) setAviso({ texto: sucesso, erro: false });
      await carregar();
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
    const { id, ...dados } = form;
    const ok = await pedir(id ? 'PUT' : 'POST', id ? form : dados, id ? 'Sugestão salva.' : 'Sugestão criada.');
    if (ok) setForm(null);
  }

  async function apagar(s: Sugestao) {
    if (!confirm(`Excluir a sugestão "${s.titulo}"? Ela tem ${s.cliques} clique(s).`)) return;
    await pedir('DELETE', { id: s.id }, 'Sugestão excluída.');
  }

  function testar(s: Sugestao) {
    const q = new URLSearchParams({ testar: s.pergunta, como: s.especialista });
    window.open(`/?${q.toString()}`, '_blank');
  }

  const doGrupo = sugestoes.filter((s) => s.especialista === grupo);
  const atual = grupos.find((g) => g.id === grupo);
  const hist = historico.filter((h) => h.perfil === `sugestões/${grupo}`);

  if (carregando) return <p className="p-6 text-sm text-zinc-500 dark:text-zinc-400">Carregando…</p>;

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-72 shrink-0 flex-col border-r border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <ul className="flex-1 space-y-0.5 overflow-y-auto p-2">
          {grupos.map((g) => {
            const lista = sugestoes.filter((s) => s.especialista === g.id);
            return (
              <li key={g.id}>
                <button
                  onClick={() => {
                    setGrupo(g.id);
                    setForm(null);
                    setAviso(null);
                  }}
                  className={`block w-full rounded-lg px-3 py-2 text-left text-sm ${
                    g.id === grupo
                      ? 'bg-lobato-claro text-lobato-escuro dark:bg-lobato/20 dark:text-orange-300'
                      : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  <span className="block truncate font-medium">{g.nome}</span>
                  <span className="block truncate text-xs text-zinc-400 dark:text-zinc-500">
                    {lista.filter((s) => s.ativo).length} ativa(s) de {lista.length}
                    {g.temPerfil ? '' : ' · sem perfil'}
                  </span>
                </button>
              </li>
            );
          })}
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

          <section className={caixa}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Sugestões · {atual?.nome ?? grupo}</h2>
              <button
                onClick={() => setForm({ id: null, especialista: grupo, titulo: '', pergunta: '', icone: null, ativo: true })}
                className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm font-medium hover:border-lobato dark:border-zinc-700"
              >
                + Nova sugestão
              </button>
            </div>
            <p className={`mb-3 ${dica}`}>
              Aparecem na tela inicial de quem é atendido por esse especialista, nesta ordem (só as ativas). Use [colchetes] para
              o trecho que a pessoa completa antes de enviar, ex.: &quot;Qual o estoque do produto [código ou nome]?&quot;.
              {atual && !atual.temPerfil && ' Ainda não existe nenhum perfil desse grupo: ninguém vê estas sugestões e o Testar não funciona.'}
            </p>

            {doGrupo.length ? (
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {doGrupo.map((s, i) => (
                  <li key={s.id} className={`flex items-start gap-3 py-3 ${s.ativo ? '' : 'opacity-60'}`}>
                    <div className="flex flex-col">
                      <button
                        onClick={() => pedir('PATCH', { id: s.id, direcao: 'subir' }, '')}
                        disabled={ocupado || i === 0}
                        className={botaoLeve}
                        title="Subir"
                        aria-label={`Subir ${s.titulo}`}
                      >
                        ↑
                      </button>
                      <button
                        onClick={() => pedir('PATCH', { id: s.id, direcao: 'descer' }, '')}
                        disabled={ocupado || i === doGrupo.length - 1}
                        className={botaoLeve}
                        title="Descer"
                        aria-label={`Descer ${s.titulo}`}
                      >
                        ↓
                      </button>
                    </div>
                    <span className="text-2xl leading-none" aria-hidden>
                      {emojiDo(s.icone)}
                    </span>
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="font-medium">
                        {i + 1}. {s.titulo}
                        {!s.ativo && <span className="ml-2 rounded bg-zinc-200 px-1.5 py-0.5 text-xs dark:bg-zinc-700">desativada</span>}
                      </p>
                      <p className="text-zinc-600 dark:text-zinc-300">{s.pergunta}</p>
                      <p className={dica}>{s.cliques} clique(s)</p>
                    </div>
                    <div className="flex shrink-0 flex-wrap justify-end gap-1">
                      <button onClick={() => testar(s)} disabled={!atual?.temPerfil} className={botaoLeve} title="Abre o chat respondendo como este especialista">
                        Testar
                      </button>
                      <button onClick={() => setForm({ ...s })} className={botaoLeve}>
                        Editar
                      </button>
                      <button
                        onClick={() => pedir('PUT', { ...s, ativo: !s.ativo }, s.ativo ? 'Sugestão desativada.' : 'Sugestão ativada.')}
                        disabled={ocupado}
                        className={botaoLeve}
                      >
                        {s.ativo ? 'Desativar' : 'Ativar'}
                      </button>
                      <button onClick={() => apagar(s)} disabled={ocupado} className={`${botaoLeve} text-red-600 dark:text-red-400`}>
                        Excluir
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={dica}>Nenhuma sugestão para este especialista: a tela inicial mostra só a saudação.</p>
            )}
          </section>

          {form && (
            <section className={caixa}>
              <h3 className="mb-3 font-semibold">{form.id ? 'Editar sugestão' : 'Nova sugestão'}</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="mb-1 block font-medium">Título do card</span>
                  <input value={form.titulo} maxLength={60} onChange={(e) => setForm({ ...form, titulo: e.target.value })} placeholder="ex.: Entregas de amanhã" className={campo} />
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block font-medium">Especialista</span>
                  <select value={form.especialista} onChange={(e) => setForm({ ...form, especialista: e.target.value })} className={campo}>
                    {grupos.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.nome}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="mt-4 block text-sm">
                <span className="mb-1 block font-medium">Pergunta enviada ao chat</span>
                <textarea value={form.pergunta} maxLength={500} rows={2} onChange={(e) => setForm({ ...form, pergunta: e.target.value })} className={campo} />
              </label>
              <div className="mt-4">
                <span className="mb-1 block text-sm font-medium">Ícone</span>
                <div className="flex flex-wrap gap-1">
                  {[null, ...Object.keys(ICONES)].map((ic) => (
                    <button
                      key={ic ?? 'nenhum'}
                      onClick={() => setForm({ ...form, icone: ic })}
                      title={ic ?? 'padrão'}
                      className={`h-9 w-9 rounded-lg border text-lg ${form.icone === ic ? 'border-lobato bg-lobato-claro dark:bg-lobato/20' : 'border-zinc-200 dark:border-zinc-700'}`}
                    >
                      {emojiDo(ic)}
                    </button>
                  ))}
                </div>
              </div>
              <label className="mt-4 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={form.ativo} onChange={() => setForm({ ...form, ativo: !form.ativo })} />
                ativa (aparece na tela inicial)
              </label>
              <div className="mt-4 flex gap-3">
                <button
                  onClick={salvar}
                  disabled={ocupado || !form.titulo.trim() || !form.pergunta.trim()}
                  className="rounded-lg bg-lobato px-5 py-2 text-sm font-medium text-white hover:bg-lobato-escuro disabled:opacity-50"
                >
                  {form.id ? 'Salvar' : 'Criar'}
                </button>
                <button onClick={() => setForm(null)} className="rounded-lg px-3 py-2 text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800">
                  Cancelar
                </button>
              </div>
            </section>
          )}

          <section className={caixa}>
            <h3 className="mb-3 font-semibold">Histórico das sugestões</h3>
            {hist.length ? (
              <ul className="space-y-2 text-sm">
                {hist.map((h) => (
                  <li key={h.id} className="border-l-2 border-zinc-200 pl-3 dark:border-zinc-700">
                    <span className={dica}>
                      {quando(h.quando)} · {h.autor} · {h.acao}
                    </span>
                    <p>{h.resumo}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={dica}>Nenhuma mudança registrada ainda.</p>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
