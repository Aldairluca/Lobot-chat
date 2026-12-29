'use client';
/**
 * "Minhas skills" na tela inicial: as skills da pessoa e as publicadas para o especialista dela. Clicando, abre a
 * escolha do período e das lojas (quando a skill usa) e roda numa conversa nova.
 */
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  hojeManaus,
  mensagemDaSkill,
  PERIODOS,
  resolverPeriodo,
  type IdPeriodo,
  type Periodo,
  type Skill,
} from '@/lib/skills-texto';

type SkillTela = Skill & { minha: boolean };
interface Loja {
  id: number;
  nome: string;
}

const campo =
  'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-lobato dark:border-zinc-700 dark:bg-zinc-950';

function Dialogo({
  skill,
  lojas,
  onRodar,
  onFechar,
}: {
  skill: SkillTela;
  lojas: Loja[];
  onRodar: (texto: string) => void;
  onFechar: () => void;
}) {
  const [periodoId, setPeriodoId] = useState<IdPeriodo>('este_mes');
  const hoje = hojeManaus();
  const [inicio, setInicio] = useState(`${hoje.slice(0, 8)}01`);
  const [fim, setFim] = useState(hoje);
  const [marcadas, setMarcadas] = useState<number[]>([]);
  const botao = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    botao.current?.focus();
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && onFechar();
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [onFechar]);

  const periodo: Periodo | null = !skill.usaPeriodo
    ? null
    : periodoId === 'personalizado'
      ? inicio && fim && inicio <= fim
        ? { inicio, fim }
        : null
      : resolverPeriodo(periodoId, hoje);
  const pronto = !skill.usaPeriodo || !!periodo;
  // Nenhuma marcada (ou todas) = todas as lojas do perfil.
  const nomes = marcadas.length && marcadas.length < lojas.length ? lojas.filter((l) => marcadas.includes(l.id)).map((l) => l.nome) : [];
  const texto = pronto ? mensagemDaSkill(skill, { periodo: periodo ?? undefined, lojas: nomes }) : '';

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 p-2 sm:items-center" onClick={onFechar}>
      <div
        role="dialog"
        aria-labelledby="skill-titulo"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-5 text-left shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
      >
        <h2 id="skill-titulo" className="text-lg font-semibold">
          {skill.nome}
        </h2>
        {skill.descricao && <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{skill.descricao}</p>}

        {skill.usaPeriodo && (
          <label className="mt-4 block text-sm">
            <span className="mb-1 block font-medium">Período</span>
            <select value={periodoId} onChange={(e) => setPeriodoId(e.target.value as IdPeriodo)} className={campo}>
              {PERIODOS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
            {periodoId === 'personalizado' && (
              <span className="mt-2 flex items-center gap-2">
                <input type="date" value={inicio} max={hoje} onChange={(e) => setInicio(e.target.value)} className={campo} aria-label="Data inicial" />
                <span className="text-zinc-400">a</span>
                <input type="date" value={fim} max={hoje} onChange={(e) => setFim(e.target.value)} className={campo} aria-label="Data final" />
              </span>
            )}
          </label>
        )}

        {skill.usaLojas && lojas.length > 1 && (
          <fieldset className="mt-4 text-sm">
            <legend className="mb-1 font-medium">Lojas</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {lojas.map((l) => (
                <label key={l.id} className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={marcadas.includes(l.id)}
                    onChange={() => setMarcadas((m) => (m.includes(l.id) ? m.filter((x) => x !== l.id) : [...m, l.id]))}
                  />
                  {l.nome}
                </label>
              ))}
            </div>
            <p className="mt-1 text-xs text-zinc-400 dark:text-zinc-500">Nenhuma marcada = todas as suas lojas.</p>
          </fieldset>
        )}

        {texto && (
          <pre className="mt-4 whitespace-pre-wrap rounded-xl bg-zinc-50 p-3 font-sans text-xs text-zinc-600 dark:bg-zinc-950 dark:text-zinc-300">{texto}</pre>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <button onClick={onFechar} className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm hover:border-lobato dark:border-zinc-700">
            Cancelar
          </button>
          <button
            ref={botao}
            onClick={() => texto && onRodar(texto)}
            disabled={!texto}
            className="rounded-lg bg-lobato px-4 py-1.5 text-sm font-medium text-white hover:bg-lobato-escuro disabled:opacity-50"
          >
            Rodar skill
          </button>
        </div>
      </div>
    </div>
  );
}

export function MinhasSkills({ desabilitado, onRodar }: { desabilitado?: boolean; onRodar: (texto: string, skillId: string) => void }) {
  const [skills, setSkills] = useState<SkillTela[]>([]);
  const [lojas, setLojas] = useState<Loja[]>([]);
  const [aberta, setAberta] = useState<SkillTela | null>(null);

  const carregar = useCallback(async () => {
    const r = await fetch('/api/skills').catch(() => null);
    if (!r?.ok) return;
    const d = await r.json().catch(() => ({}));
    setSkills(Array.isArray(d.skills) ? d.skills : []);
    setLojas(Array.isArray(d.lojas) ? d.lojas : []);
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function apagar(s: SkillTela) {
    if (!confirm(`Apagar a skill "${s.nome}"?`)) return;
    await fetch('/api/skills', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: s.id }) }).catch(() => null);
    carregar();
  }

  if (!skills.length) return null;
  return (
    <div className="mx-auto mt-8 max-w-3xl text-left">
      <p className="mb-2 text-sm font-medium text-zinc-500 dark:text-zinc-400">Minhas skills</p>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {skills.map((s) => (
          <li key={s.id} className="group flex items-stretch rounded-xl border border-zinc-200 bg-white hover:border-lobato dark:border-zinc-800 dark:bg-zinc-900">
            <button onClick={() => setAberta(s)} disabled={desabilitado} title={s.passos.join('\n')} className="min-w-0 flex-1 p-3 text-left disabled:opacity-50">
              <span className="flex items-center gap-2 font-semibold">
                <span aria-hidden>⚡</span>
                <span className="truncate">{s.nome}</span>
                {!s.minha && (
                  <span className="shrink-0 rounded-full bg-lobato-claro px-2 py-0.5 text-[11px] font-medium text-lobato-escuro dark:bg-lobato/20 dark:text-orange-300">
                    da equipe
                  </span>
                )}
              </span>
              <span className="mt-0.5 line-clamp-2 block text-sm text-zinc-500 dark:text-zinc-400">
                {s.descricao || `${s.passos.length} passo${s.passos.length === 1 ? '' : 's'}`}
              </span>
            </button>
            {s.minha && (
              <span className="flex shrink-0 flex-col justify-center gap-0.5 pr-2 text-xs">
                <Link href={`/skills/nova?editar=${encodeURIComponent(s.id)}`} className="rounded-md px-1.5 py-0.5 text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800">
                  Editar
                </Link>
                <button onClick={() => apagar(s)} className="rounded-md px-1.5 py-0.5 text-red-600 hover:bg-zinc-100 dark:text-red-400 dark:hover:bg-zinc-800">
                  Apagar
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {aberta && (
        <Dialogo
          skill={aberta}
          lojas={lojas}
          onFechar={() => setAberta(null)}
          onRodar={(texto) => {
            setAberta(null);
            onRodar(texto, aberta.id);
          }}
        />
      )}
    </div>
  );
}
