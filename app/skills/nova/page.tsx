'use client';
/**
 * Revisão de uma skill antes de salvar: ?conversa=<id> gera o rascunho a partir da conversa; ?editar=<id> abre uma
 * skill da própria pessoa para mudar.
 */
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  limparSkill,
  MARCA_LOJAS,
  MARCA_PERIODO,
  MAX_DESCRICAO,
  MAX_NOME,
  MAX_PASSO,
  MAX_PASSOS,
  mensagemDaSkill,
  resolverPeriodo,
  validarSkill,
  type DadosSkill,
} from '@/lib/skills-texto';
import { BotaoVoltar } from '../../voltar';

const campo =
  'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-lobato dark:border-zinc-700 dark:bg-zinc-950';
const botaoLeve = 'rounded-md px-2 py-1 text-xs hover:bg-zinc-100 disabled:opacity-40 dark:hover:bg-zinc-800';

export default function NovaSkill({ searchParams }: { searchParams: { conversa?: string; editar?: string } }) {
  const router = useRouter();
  const [dados, setDados] = useState<DadosSkill | null>(null);
  const [comIa, setComIa] = useState(false);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const editando = searchParams.editar ?? null;

  useEffect(() => {
    (async () => {
      if (editando) {
        const r = await fetch('/api/skills');
        if (r.status === 401) return router.replace('/login');
        const d = await r.json().catch(() => ({}));
        const s = (d.skills ?? []).find((x: { id: string; minha: boolean }) => x.id === editando && x.minha);
        if (!s) return setErro('Skill não encontrada.');
        setDados(limparSkill(s));
        return;
      }
      if (!searchParams.conversa) return setErro('Abra uma conversa e clique em "Gerar skill".');
      const r = await fetch('/api/skills/gerar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversaId: searchParams.conversa }),
      }).catch(() => null);
      if (r?.status === 401) return router.replace('/login');
      const d = r ? await r.json().catch(() => ({})) : {};
      if (!r?.ok) return setErro(d.erro ?? 'Não consegui gerar a skill. Tente de novo.');
      setDados(d.rascunho);
      setComIa(Boolean(d.comIa));
    })();
  }, [editando, searchParams.conversa, router]);

  const limpo = useMemo(() => (dados ? limparSkill(dados) : null), [dados]);
  const problema = limpo ? validarSkill(limpo) : null;
  const exemplo = limpo && !problema ? mensagemDaSkill(limpo, { periodo: resolverPeriodo('este_mes'), lojas: [] }) : '';

  function mudarPasso(i: number, t: string) {
    if (!dados) return;
    setDados({ ...dados, passos: dados.passos.map((p, j) => (j === i ? t : p)) });
  }
  function moverPasso(i: number, d: -1 | 1) {
    if (!dados) return;
    const p = [...dados.passos];
    const j = i + d;
    if (j < 0 || j >= p.length) return;
    [p[i], p[j]] = [p[j], p[i]];
    setDados({ ...dados, passos: p });
  }

  async function salvar() {
    if (!limpo || problema) return;
    setSalvando(true);
    setErro('');
    const r = await fetch('/api/skills', {
      method: editando ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...limpo, ...(editando ? { id: editando } : { conversaOrigem: searchParams.conversa ?? null }) }),
    }).catch(() => null);
    setSalvando(false);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) return setErro(d.erro ?? 'Não consegui salvar. Tente de novo.');
    router.push('/?skills=1');
  }

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-zinc-200 bg-white px-5 py-3 text-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex min-w-0 items-center gap-2">
          <BotaoVoltar href="/" para="o chat" />
          <div className="font-semibold">
            Lobot <span className="text-lobato">·</span> {editando ? 'Editar skill' : 'Nova skill'}
          </div>
        </div>
        <button
          onClick={salvar}
          disabled={!limpo || !!problema || salvando}
          className="rounded-lg bg-lobato px-4 py-2 font-medium text-white hover:bg-lobato-escuro disabled:opacity-50"
        >
          {salvando ? 'Salvando…' : 'Salvar skill'}
        </button>
      </header>

      <div className="mx-auto max-w-3xl px-4 py-6">
        {erro && <p className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{erro}</p>}
        {!dados && !erro && <p className="animate-pulse text-sm text-zinc-500 dark:text-zinc-400">Montando a skill a partir da conversa…</p>}
        {dados && (
          <div className="space-y-5">
            {!editando && (
              <p className="text-sm text-zinc-500 dark:text-zinc-400">
                {comIa
                  ? 'O Lobot montou este roteiro a partir da conversa. Confira e ajuste antes de salvar.'
                  : 'Os passos são as perguntas da conversa. Ajuste antes de salvar.'}{' '}
                Use <code className="rounded bg-zinc-100 px-1 dark:bg-zinc-800">{MARCA_PERIODO}</code> e{' '}
                <code className="rounded bg-zinc-100 px-1 dark:bg-zinc-800">{MARCA_LOJAS}</code> onde o período e as lojas mudam a cada uso.
              </p>
            )}
            <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <label className="block text-sm">
                <span className="mb-1 block font-medium">Nome</span>
                <input value={dados.nome} maxLength={MAX_NOME} onChange={(e) => setDados({ ...dados, nome: e.target.value })} placeholder="ex.: Fechamento da semana" className={campo} />
              </label>
              <label className="mt-4 block text-sm">
                <span className="mb-1 block font-medium">Descrição (opcional)</span>
                <input value={dados.descricao} maxLength={MAX_DESCRICAO} onChange={(e) => setDados({ ...dados, descricao: e.target.value })} placeholder="O que a skill mostra, em uma frase." className={campo} />
              </label>
              <div className="mt-4 flex flex-wrap gap-4 text-sm">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={limpo?.usaPeriodo ?? false} onChange={() => setDados({ ...dados, usaPeriodo: !dados.usaPeriodo })} />
                  pergunta o período ao rodar
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={limpo?.usaLojas ?? false} onChange={() => setDados({ ...dados, usaLojas: !dados.usaLojas })} />
                  pergunta as lojas ao rodar
                </label>
              </div>
            </section>

            <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <p className="mb-2 text-sm font-medium">Passos ({dados.passos.length} de {MAX_PASSOS})</p>
              <ol className="space-y-2">
                {dados.passos.map((p, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-2 w-5 shrink-0 text-right text-sm text-zinc-400">{i + 1}.</span>
                    <textarea value={p} maxLength={MAX_PASSO} rows={2} onChange={(e) => mudarPasso(i, e.target.value)} className={`${campo} flex-1`} />
                    <div className="flex shrink-0 flex-col">
                      <button onClick={() => moverPasso(i, -1)} disabled={i === 0} className={botaoLeve} aria-label="Subir passo">
                        ↑
                      </button>
                      <button onClick={() => moverPasso(i, 1)} disabled={i === dados.passos.length - 1} className={botaoLeve} aria-label="Descer passo">
                        ↓
                      </button>
                      <button
                        onClick={() => setDados({ ...dados, passos: dados.passos.filter((_, j) => j !== i) })}
                        className={`${botaoLeve} text-red-600 dark:text-red-400`}
                        aria-label="Tirar passo"
                      >
                        ✕
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
              {dados.passos.length < MAX_PASSOS && (
                <button onClick={() => setDados({ ...dados, passos: [...dados.passos, ''] })} className="mt-3 rounded-lg border border-zinc-200 px-3 py-1.5 text-sm hover:border-lobato dark:border-zinc-700">
                  + Passo
                </button>
              )}
            </section>

            {problema ? (
              <p className="text-sm text-amber-700 dark:text-amber-400">{problema}</p>
            ) : (
              <section>
                <p className="mb-1 text-sm font-medium">Como a pergunta vai sair (exemplo com &quot;Este mês&quot; e todas as lojas)</p>
                <pre className="whitespace-pre-wrap rounded-xl border border-zinc-200 bg-zinc-50 p-4 font-sans text-sm text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300">{exemplo}</pre>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
