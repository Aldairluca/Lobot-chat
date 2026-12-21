'use client';
/**
 * Linha de fonte embaixo de uma resposta com dados ("Fonte: CISS – Vendas · 01/12/2026 a 21/12/2026 · Todas as lojas ·
 * consultado às 14:03"). Clicando, abre os detalhes de cada consulta. SQL só aparece se veio do servidor (só vem
 * para o admin).
 */
import { useState } from 'react';
import {
  dadosAntigos,
  montarLinha,
  origemDe,
  textoFiltros,
  textoHorario,
  textoLojas,
  textoPeriodo,
  textoRegistros,
  type Fonte,
} from '@/lib/fontes';

function IconeBanco() {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="mt-0.5 h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4">
      <ellipse cx="8" cy="3.5" rx="5.5" ry="2" />
      <path d="M2.5 3.5v9c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2v-9" />
      <path d="M2.5 8c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2" />
    </svg>
  );
}

function Copiar({ texto }: { texto: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard
          ?.writeText(texto)
          .then(() => {
            setOk(true);
            setTimeout(() => setOk(false), 1500);
          })
          .catch(() => {});
      }}
      className="rounded-md border border-zinc-200 px-2 py-0.5 text-xs hover:border-lobato dark:border-zinc-700"
    >
      {ok ? 'Copiado' : 'Copiar'}
    </button>
  );
}

function Detalhe({ f, n }: { f: Fonte; n: number | null }) {
  const filtros = textoFiltros(f);
  const sqlTexto = f.sqls?.length
    ? f.sqls.map((s) => `${s.sql}${s.parametros.length ? `\n-- parâmetros: ${JSON.stringify(s.parametros)}` : ''}`).join('\n\n')
      + (f.sqlsOmitidos ? `\n\n-- e mais ${f.sqlsOmitidos} consulta(s) do mesmo tipo, não guardadas aqui` : '')
    : '';
  return (
    <li className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950">
      <p className="font-medium text-zinc-700 dark:text-zinc-200">
        {n !== null && `${n}. `}
        {origemDe(f)}
        {f.titulo && <span className="font-normal text-zinc-500 dark:text-zinc-400"> · {f.titulo}</span>}
      </p>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        <dt className="text-zinc-400 dark:text-zinc-500">Período</dt>
        <dd>{f.periodos.length ? f.periodos.map(textoPeriodo).join(' · ') : 'posição atual (sem período)'}</dd>
        <dt className="text-zinc-400 dark:text-zinc-500">Lojas</dt>
        <dd>{textoLojas(f)}</dd>
        {filtros.length > 0 && (
          <>
            <dt className="text-zinc-400 dark:text-zinc-500">Filtros</dt>
            <dd>{filtros.join(' · ')}</dd>
          </>
        )}
        <dt className="text-zinc-400 dark:text-zinc-500">Registros</dt>
        <dd className={f.registros ? '' : 'font-medium text-amber-700 dark:text-amber-400'}>{textoRegistros(f)}</dd>
        <dt className="text-zinc-400 dark:text-zinc-500">Horário</dt>
        <dd className={dadosAntigos(f) ? 'font-medium text-amber-700 dark:text-amber-400' : ''}>{textoHorario(f)}</dd>
      </dl>
      {sqlTexto && (
        <details className="mt-2">
          <summary className="cursor-pointer text-zinc-500 dark:text-zinc-400">SQL executado (só admin)</summary>
          <div className="mt-1 flex justify-end">
            <Copiar texto={sqlTexto} />
          </div>
          <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-md bg-zinc-900 p-2 font-mono text-[11px] leading-snug text-zinc-100">
            {sqlTexto}
          </pre>
        </details>
      )}
    </li>
  );
}

export function LinhaDeFonte({ fontes }: { fontes: Fonte[] }) {
  const [aberto, setAberto] = useState(false);
  const linha = montarLinha(fontes);
  if (!linha) return null;
  return (
    <div className="mt-1 px-2 text-xs text-zinc-400 dark:text-zinc-500">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto}
        className="flex max-w-full items-start gap-1.5 text-left hover:text-zinc-600 dark:hover:text-zinc-300"
      >
        <IconeBanco />
        <span className="min-w-0 break-words">
          Fonte: {linha.partes.join(' · ')} ·{' '}
          <span className={linha.alerta ? 'font-medium text-amber-700 dark:text-amber-400' : ''}>{linha.horario}</span>
          {' · '}
          <span className="underline underline-offset-2">{aberto ? 'fechar' : 'ver detalhes'}</span>
        </span>
      </button>
      {aberto && (
        <ul className="mt-2 space-y-2 text-zinc-600 dark:text-zinc-300">
          {fontes.map((f, i) => (
            <Detalhe key={i} f={f} n={fontes.length > 1 ? i + 1 : null} />
          ))}
        </ul>
      )}
    </div>
  );
}
