'use client';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { AnexoInfo } from '@/lib/arquivos-texto';
import type { Fonte } from '@/lib/fontes';
import { AnexosDaMensagem } from './anexos';
import { LinhaDeFonte } from './fonte';

export interface Mensagem {
  papel: 'usuario' | 'lobot';
  texto: string;
  ferramentas?: string[];
  erro?: boolean;
  /** Sugestões de próxima pergunta (chips) desta resposta. */
  proximas?: string[];
  /** Consultas ao CISS desta resposta (linha de fonte). */
  fontes?: Fonte[];
  /** Fotos e arquivos anexados à pergunta. */
  arquivos?: AnexoInfo[];
}

export interface Conversa {
  id: string;
  titulo: string;
  atualizadaEm: string;
}

/**
 * Balões da conversa: pergunta à direita, resposta (Markdown) à esquerda. Usado no chat e na tela do admin.
 * Com onProxima, a ÚLTIMA resposta mostra os chips de próxima pergunta (as anteriores não).
 */
export function ListaMensagens({ mensagens, onProxima }: { mensagens: Mensagem[]; onProxima?: (texto: string) => void }) {
  return (
    <>
      {mensagens.map((m, i) =>
        m.papel === 'usuario' ? (
          <div key={i} className="my-4 flex flex-col items-end">
            <AnexosDaMensagem arquivos={m.arquivos} />
            <div className="max-w-[80%] whitespace-pre-wrap rounded-2xl bg-lobato px-4 py-2 text-base text-white">{m.texto}</div>
          </div>
        ) : (
          <div key={i} className="my-4">
            <div
              className={`resposta rounded-2xl border px-4 py-3 text-base ${m.erro ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300' : 'border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900'}`}
            >
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={{ table: ({ children }) => <div className="tabela"><table>{children}</table></div> }}
              >
                {m.texto}
              </ReactMarkdown>
            </div>
            {!m.erro && !!m.fontes?.length ? (
              <LinhaDeFonte fontes={m.fontes} />
            ) : !!m.ferramentas?.length && (
              // Respostas salvas antes da linha de fonte: só o nome das ferramentas.
              <div className="mt-1 px-2 text-xs text-zinc-400 dark:text-zinc-500">Consultado: {[...new Set(m.ferramentas)].join(', ')}</div>
            )}
            {onProxima && i === mensagens.length - 1 && !m.erro && !!m.proximas?.length && (
              <div className="aparecer mt-2 flex flex-wrap items-center gap-2 px-1">
                <span className="text-xs text-zinc-400 dark:text-zinc-500">Continuar:</span>
                {m.proximas.map((p) => (
                  <button
                    key={p}
                    onClick={() => onProxima(p)}
                    className="max-w-full truncate rounded-full border border-zinc-300 bg-white px-3 py-1 text-sm text-zinc-700 hover:border-lobato hover:text-lobato-escuro dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:text-orange-300"
                  >
                    {p}
                  </button>
                ))}
              </div>
            )}
          </div>
        ),
      )}
    </>
  );
}

function quando(iso: string): string {
  const d = new Date(iso);
  const hoje = new Date();
  const mesmoDia = d.toDateString() === hoje.toDateString();
  return mesmoDia
    ? d.toLocaleTimeString('pt-BR', { timeZone: 'America/Manaus', hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('pt-BR', { timeZone: 'America/Manaus', day: '2-digit', month: '2-digit' });
}

/** Lista de conversas salvas (barra lateral). Sem onApagar, a lista é só leitura (tela do admin). */
export function ListaConversas({
  conversas,
  atual,
  onAbrir,
  onApagar,
}: {
  conversas: Conversa[];
  atual: string | null;
  onAbrir: (id: string) => void;
  onApagar?: (id: string) => void;
}) {
  if (!conversas.length) {
    return <p className="px-3 py-2 text-sm text-zinc-400 dark:text-zinc-500">Nenhuma conversa salva.</p>;
  }
  return (
    <ul className="space-y-0.5">
      {conversas.map((c) => (
        <li key={c.id} className="group relative">
          <button
            onClick={() => onAbrir(c.id)}
            title={c.titulo}
            className={`block w-full rounded-lg px-3 py-2 pr-9 text-left text-sm ${
              c.id === atual
                ? 'bg-lobato-claro text-lobato-escuro dark:bg-lobato/20 dark:text-orange-300'
                : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
          >
            <span className="block truncate">{c.titulo}</span>
            <span className="block text-xs text-zinc-400 dark:text-zinc-500">{quando(c.atualizadaEm)}</span>
          </button>
          {onApagar && (
            <button
              onClick={() => onApagar(c.id)}
              title="Apagar conversa"
              aria-label={`Apagar conversa: ${c.titulo}`}
              className="absolute right-1.5 top-1/2 hidden -translate-y-1/2 rounded-md px-1.5 py-0.5 text-zinc-400 hover:bg-zinc-200 hover:text-red-600 group-hover:block group-focus-within:block dark:hover:bg-zinc-700 dark:hover:text-red-400"
            >
              ✕
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
