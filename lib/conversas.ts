/**
 * Conversas salvas no SQLite do servidor (lib/banco.ts): os números do CISS não saem da rede da Lobato.
 *
 * Cada pessoa vê só as próprias conversas; o admin pode abrir as de qualquer um (tela Usuários).
 * Conversa parada há mais de DIAS_GUARDAR dias é apagada sozinha.
 */
import 'server-only';
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { faxina, vincular } from './arquivos';
import type { AnexoInfo } from './arquivos-texto';
import { banco } from './banco';
import type { Fonte } from './fontes';

export const DIAS_GUARDAR = 90;
const LIMPEZA_MS = 60 * 60 * 1000;
const TITULO_MAX = 80;

export interface ConversaResumo {
  id: string;
  titulo: string;
  atualizadaEm: string;
}

export interface MensagemSalva {
  papel: 'usuario' | 'lobot';
  texto: string;
  ferramentas?: string[];
  /** Sugestões de próxima pergunta (chips) desta resposta. */
  proximas?: string[];
  /** Consultas ao CISS desta resposta (linha de fonte). Coluna fonte, em JSON. */
  fontes?: Fonte[];
  erro?: boolean;
  /** Fotos e arquivos anexados à pergunta (o conteúdo fica em lib/arquivos.ts). Coluna arquivos, em JSON. */
  arquivos?: AnexoInfo[];
}

const g = globalThis as unknown as { __conversasLimpeza?: number };

/** Apaga conversas paradas há mais de DIAS_GUARDAR dias (no máximo uma vez por hora). */
function limpar(db: DatabaseSync): void {
  const agora = Date.now();
  if (g.__conversasLimpeza && agora - g.__conversasLimpeza < LIMPEZA_MS) return;
  g.__conversasLimpeza = agora;
  const limite = new Date(agora - DIAS_GUARDAR * 24 * 60 * 60 * 1000).toISOString();
  if (Number(db.prepare('DELETE FROM conversas WHERE atualizada_em < ?').run(limite).changes)) faxina(true);
}

const norm = (email: string) => email.trim().toLowerCase();

export function listarConversas(usuario: string, limite = 200): ConversaResumo[] {
  const db = banco();
  limpar(db);
  return db
    .prepare(
      `SELECT id, titulo, atualizada_em AS atualizadaEm FROM conversas
       WHERE usuario = ? ORDER BY atualizada_em DESC LIMIT ?`,
    )
    .all(norm(usuario), limite) as unknown as ConversaResumo[];
}

/** Dono da conversa, ou null se ela não existe. */
export function donoDa(id: string): string | null {
  const r = banco().prepare('SELECT usuario FROM conversas WHERE id = ?').get(id) as unknown as { usuario: string } | undefined;
  return r?.usuario ?? null;
}

export function lerConversa(id: string): { titulo: string; usuario: string; mensagens: MensagemSalva[] } | null {
  const db = banco();
  const c = db.prepare('SELECT titulo, usuario FROM conversas WHERE id = ?').get(id) as unknown as
    | { titulo: string; usuario: string }
    | undefined;
  if (!c) return null;
  const linhas = db
    .prepare('SELECT papel, texto, ferramentas, erro, proximas, fonte, arquivos FROM mensagens WHERE conversa_id = ? ORDER BY id')
    .all(id) as unknown as { papel: 'usuario' | 'lobot'; texto: string; ferramentas: string | null; erro: number; proximas: string | null; fonte: string | null; arquivos: string | null }[];
  return {
    titulo: c.titulo,
    usuario: c.usuario,
    mensagens: linhas.map((l) => ({
      papel: l.papel,
      texto: l.texto,
      ...(l.ferramentas ? { ferramentas: JSON.parse(l.ferramentas) as string[] } : {}),
      ...(l.erro ? { erro: true } : {}),
      ...(l.proximas ? { proximas: JSON.parse(l.proximas) as string[] } : {}),
      ...(l.fonte ? { fontes: JSON.parse(l.fonte) as Fonte[] } : {}),
      ...(l.arquivos ? { arquivos: JSON.parse(l.arquivos) as AnexoInfo[] } : {}),
    })),
  };
}

/**
 * Grava a pergunta e a resposta. Sem id (ou com id de outra pessoa) cria uma conversa nova, com a pergunta como
 * título. Devolve o id da conversa.
 */
/** prefixoTitulo: marca no título de uma conversa nova (ex.: "[Teste · Vendedor] " no botão Testar das sugestões). */
/** arquivos: anexos da pergunta (já conferidos como desta pessoa). */
export function salvarTroca(
  usuario: string,
  id: string | null,
  pergunta: string,
  resposta: MensagemSalva,
  prefixoTitulo = '',
  arquivos: AnexoInfo[] = [],
): string {
  const db = banco();
  const u = norm(usuario);
  const agora = new Date().toISOString();
  db.exec('BEGIN');
  try {
    let conversa = id && donoDa(id) === u ? id : null;
    if (!conversa) {
      conversa = randomUUID();
      const titulo = prefixoTitulo + pergunta.replace(/\s+/g, ' ').trim();
      db.prepare('INSERT INTO conversas (id, usuario, titulo, criada_em, atualizada_em) VALUES (?, ?, ?, ?, ?)').run(
        conversa,
        u,
        titulo.length > TITULO_MAX ? `${titulo.slice(0, TITULO_MAX - 1)}…` : titulo,
        agora,
        agora,
      );
    } else {
      db.prepare('UPDATE conversas SET atualizada_em = ? WHERE id = ?').run(agora, conversa);
    }
    const ins = db.prepare(
      'INSERT INTO mensagens (conversa_id, papel, texto, ferramentas, erro, criada_em, proximas, fonte, arquivos) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    ins.run(conversa, 'usuario', pergunta, null, 0, agora, null, null, arquivos.length ? JSON.stringify(arquivos) : null);
    ins.run(
      conversa,
      'lobot',
      resposta.texto,
      resposta.ferramentas?.length ? JSON.stringify(resposta.ferramentas) : null,
      resposta.erro ? 1 : 0,
      agora,
      resposta.proximas?.length ? JSON.stringify(resposta.proximas) : null,
      resposta.fontes?.length ? JSON.stringify(resposta.fontes) : null,
      null,
    );
    if (arquivos.length) vincular(arquivos.map((a) => a.id), u, conversa);
    db.exec('COMMIT');
    return conversa;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** Troca o título (título automático). Não mexe em atualizada_em: a conversa não sobe na lista por isso. */
export function definirTitulo(id: string, titulo: string): void {
  const t = titulo.replace(/\s+/g, ' ').trim();
  if (!t) return;
  banco()
    .prepare('UPDATE conversas SET titulo = ? WHERE id = ?')
    .run(t.length > TITULO_MAX ? `${t.slice(0, TITULO_MAX - 1)}…` : t, id);
}

export function apagarConversa(id: string): void {
  banco().prepare('DELETE FROM conversas WHERE id = ?').run(id);
  faxina(true);
}

/** Apaga todas as conversas de alguém (ao remover o acesso da pessoa). */
export function apagarConversasDe(usuario: string): number {
  const n = Number(banco().prepare('DELETE FROM conversas WHERE usuario = ?').run(norm(usuario)).changes);
  // Os anexos soltos (ainda sem conversa) da pessoa também.
  banco().prepare('DELETE FROM lobot_arquivos WHERE dono = ?').run(norm(usuario));
  faxina(true);
  return n;
}
