'use client';
/** Aba "Skills" da tela Especialistas (admin): as skills de todo mundo, com o dono e os usos, e a publicação. */
import { useCallback, useEffect, useState } from 'react';
import { GRUPOS } from '@/lib/grupos';
import type { Skill } from '@/lib/skills-texto';

const caixa = 'rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900';
const dica = 'text-xs text-zinc-500 dark:text-zinc-400';

export function PainelSkills() {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [aviso, setAviso] = useState<{ texto: string; erro: boolean } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aberta, setAberta] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const r = await fetch('/api/admin/skills').catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (r?.ok) setSkills(d.skills ?? []);
    else setAviso({ texto: d.erro ?? 'Não consegui carregar as skills.', erro: true });
    setCarregando(false);
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function publicar(s: Skill, grupo: string) {
    setOcupado(true);
    const r = await fetch('/api/admin/skills', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: s.id, grupo: grupo || null }),
    }).catch(() => null);
    setOcupado(false);
    setAviso(
      r?.ok
        ? { texto: grupo ? `"${s.nome}" publicada para ${GRUPOS.find((g) => g.id === grupo)?.nome ?? grupo}.` : `"${s.nome}" não está mais publicada.`, erro: false }
        : { texto: 'Não consegui mudar. Tente de novo.', erro: true },
    );
    carregar();
  }

  async function apagar(s: Skill) {
    if (!confirm(`Apagar a skill "${s.nome}" de ${s.dono}?`)) return;
    setOcupado(true);
    const r = await fetch('/api/skills', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: s.id }) }).catch(() => null);
    setOcupado(false);
    setAviso(r?.ok ? { texto: 'Skill apagada.', erro: false } : { texto: 'Não consegui apagar.', erro: true });
    carregar();
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-6">
      <section className={caixa}>
        <h3 className="mb-1 font-semibold">Skills</h3>
        <p className={dica}>
          Cada pessoa gera skills a partir das próprias conversas (botão &quot;Gerar skill&quot;). Publicar faz a skill aparecer em
          &quot;Minhas skills&quot; para todos daquele especialista. Ela sempre roda com o perfil de quem usa: não libera nenhum dado
          a mais.
        </p>
      </section>
      {aviso && (
        <p
          className={`rounded-lg px-4 py-2 text-sm ${aviso.erro ? 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300' : 'bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-300'}`}
        >
          {aviso.texto}
        </p>
      )}
      {carregando ? (
        <p className={dica}>Carregando…</p>
      ) : !skills.length ? (
        <p className={dica}>Ninguém criou skills ainda.</p>
      ) : (
        <section className="overflow-x-auto rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <table className="w-full text-sm">
            <thead className="bg-zinc-50 text-left dark:bg-zinc-800/50">
              <tr>
                <th className="px-4 py-2 font-semibold">Skill</th>
                <th className="px-4 py-2 font-semibold">Dono</th>
                <th className="px-4 py-2 text-right font-semibold">Usos</th>
                <th className="px-4 py-2 font-semibold">Publicada para</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {skills.map((s) => (
                <tr key={s.id} className="border-t border-zinc-100 align-top dark:border-zinc-800">
                  <td className="px-4 py-2">
                    <button onClick={() => setAberta(aberta === s.id ? null : s.id)} className="text-left font-medium hover:underline">
                      {s.nome}
                    </button>
                    {s.descricao && <p className={dica}>{s.descricao}</p>}
                    {aberta === s.id && (
                      <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-zinc-600 dark:text-zinc-300">
                        {s.passos.map((p, i) => (
                          <li key={i}>{p}</li>
                        ))}
                      </ol>
                    )}
                  </td>
                  <td className="px-4 py-2 text-zinc-500 dark:text-zinc-400">{s.dono}</td>
                  <td className="px-4 py-2 text-right">{s.usos}</td>
                  <td className="px-4 py-2">
                    <select
                      value={s.publicadoPara ?? ''}
                      disabled={ocupado}
                      onChange={(e) => publicar(s, e.target.value)}
                      className="rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                    >
                      <option value="">só o dono</option>
                      {GRUPOS.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.nome}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-2 text-right">
                    <button onClick={() => apagar(s)} disabled={ocupado} className="rounded-md px-2 py-1 text-xs text-red-600 hover:bg-zinc-100 disabled:opacity-40 dark:text-red-400 dark:hover:bg-zinc-800">
                      Apagar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
