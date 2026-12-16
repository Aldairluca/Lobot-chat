/**
 * Conversas salvas num SQLite no próprio servidor (os números do CISS não saem da rede da Lobato).
 * Arquivo: CONVERSAS_DB do .env.local, ou dados/conversas.sqlite dentro do lobot-chat (fora do git).
 *
 * Cada pessoa vê só as próprias conversas; o admin pode abrir as de qualquer um (tela Usuários).
 * Conversa parada há mais de DIAS_GUARDAR dias é apagada sozinha.
 *
 * Usa o SQLite que já vem no Node (node:sqlite, Node 22.13+): nada para compilar no servidor. É carregado com
 * process.getBuiltinModule para o Next não tentar empacotá-lo.
 */
import 'server-only';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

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
  erro?: boolean;
}

// Guardado no globalThis para sobreviver ao recarregamento em modo dev.
const g = globalThis as unknown as { __conversasDb?: DatabaseSync; __conversasLimpeza?: number };

function banco(): DatabaseSync {
  if (g.__conversasDb) return g.__conversasDb;
  const arquivo = process.env.CONVERSAS_DB || path.join(process.cwd(), 'dados', 'conversas.sqlite');
  mkdirSync(path.dirname(arquivo), { recursive: true });
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
  const db = new DatabaseSync(arquivo);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS conversas (
      id TEXT PRIMARY KEY,
      usuario TEXT NOT NULL,
      titulo TEXT NOT NULL,
      criada_em TEXT NOT NULL,
      atualizada_em TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS conversas_usuario ON conversas (usuario, atualizada_em DESC);
    CREATE TABLE IF NOT EXISTS mensagens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversa_id TEXT NOT NULL REFERENCES conversas (id) ON DELETE CASCADE,
      papel TEXT NOT NULL CHECK (papel IN ('usuario', 'lobot')),
      texto TEXT NOT NULL,
      ferramentas TEXT,
      erro INTEGER NOT NULL DEFAULT 0,
      criada_em TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS mensagens_conversa ON mensagens (conversa_id, id);
  `);
  g.__conversasDb = db;
  return db;
}

/** Apaga conversas paradas há mais de DIAS_GUARDAR dias (no máximo uma vez por hora). */
function limpar(db: DatabaseSync): void {
  const agora = Date.now();
  if (g.__conversasLimpeza && agora - g.__conversasLimpeza < LIMPEZA_MS) return;
  g.__conversasLimpeza = agora;
  const limite = new Date(agora - DIAS_GUARDAR * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('DELETE FROM conversas WHERE atualizada_em < ?').run(limite);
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
    .prepare('SELECT papel, texto, ferramentas, erro FROM mensagens WHERE conversa_id = ? ORDER BY id')
    .all(id) as unknown as { papel: 'usuario' | 'lobot'; texto: string; ferramentas: string | null; erro: number }[];
  return {
    titulo: c.titulo,
    usuario: c.usuario,
    mensagens: linhas.map((l) => ({
      papel: l.papel,
      texto: l.texto,
      ...(l.ferramentas ? { ferramentas: JSON.parse(l.ferramentas) as string[] } : {}),
      ...(l.erro ? { erro: true } : {}),
    })),
  };
}

/**
 * Grava a pergunta e a resposta. Sem id (ou com id de outra pessoa) cria uma conversa nova, com a pergunta como
 * título. Devolve o id da conversa.
 */
export function salvarTroca(usuario: string, id: string | null, pergunta: string, resposta: MensagemSalva): string {
  const db = banco();
  const u = norm(usuario);
  const agora = new Date().toISOString();
  db.exec('BEGIN');
  try {
    let conversa = id && donoDa(id) === u ? id : null;
    if (!conversa) {
      conversa = randomUUID();
      const titulo = pergunta.replace(/\s+/g, ' ').trim();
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
      'INSERT INTO mensagens (conversa_id, papel, texto, ferramentas, erro, criada_em) VALUES (?, ?, ?, ?, ?, ?)',
    );
    ins.run(conversa, 'usuario', pergunta, null, 0, agora);
    ins.run(
      conversa,
      'lobot',
      resposta.texto,
      resposta.ferramentas?.length ? JSON.stringify(resposta.ferramentas) : null,
      resposta.erro ? 1 : 0,
      agora,
    );
    db.exec('COMMIT');
    return conversa;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function apagarConversa(id: string): void {
  banco().prepare('DELETE FROM conversas WHERE id = ?').run(id);
}

/** Apaga todas as conversas de alguém (ao remover o acesso da pessoa). */
export function apagarConversasDe(usuario: string): number {
  return Number(banco().prepare('DELETE FROM conversas WHERE usuario = ?').run(norm(usuario)).changes);
}
