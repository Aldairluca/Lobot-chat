/**
 * SQLite do lobot-chat no próprio servidor: conversas salvas, histórico de mudanças nos especialistas e perguntas
 * sugeridas da tela inicial (lobot_sugestoes; as tabelas são criadas aqui na primeira abertura, sem migration à parte).
 * Arquivo: CONVERSAS_DB do .env.local, ou dados/conversas.sqlite dentro do lobot-chat (fora do git).
 *
 * Usa o SQLite que já vem no Node (node:sqlite, Node 22.13+): nada para compilar no servidor. É carregado com
 * process.getBuiltinModule para o Next não tentar empacotá-lo.
 */
import 'server-only';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

// Guardado no globalThis para sobreviver ao recarregamento em modo dev.
const g = globalThis as unknown as { __lobotChatDb?: DatabaseSync };

export function banco(): DatabaseSync {
  if (g.__lobotChatDb) return g.__lobotChatDb;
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
    CREATE TABLE IF NOT EXISTS historico_perfis (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quando TEXT NOT NULL,
      autor TEXT NOT NULL,
      perfil TEXT NOT NULL,
      acao TEXT NOT NULL,
      resumo TEXT NOT NULL,
      antes TEXT,
      depois TEXT
    );
    CREATE INDEX IF NOT EXISTS historico_perfil ON historico_perfis (perfil, id DESC);
    CREATE TABLE IF NOT EXISTS lobot_sugestoes (
      id TEXT PRIMARY KEY,
      especialista TEXT NOT NULL,
      titulo TEXT NOT NULL,
      pergunta TEXT NOT NULL,
      icone TEXT,
      ordem INTEGER NOT NULL DEFAULT 0,
      ativo INTEGER NOT NULL DEFAULT 1,
      cliques INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sugestoes_especialista ON lobot_sugestoes (especialista, ordem);
    CREATE TABLE IF NOT EXISTS lobot_meta (chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS lobot_proximas_cliques (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      especialista TEXT NOT NULL,
      texto TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS proximas_cliques_data ON lobot_proximas_cliques (especialista, created_at);
    CREATE TABLE IF NOT EXISTS lobot_proximas_config (
      especialista TEXT PRIMARY KEY,
      ativo INTEGER NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS lobot_skills (
      id TEXT PRIMARY KEY,
      dono TEXT NOT NULL,
      nome TEXT NOT NULL,
      descricao TEXT NOT NULL DEFAULT '',
      passos TEXT NOT NULL,
      usa_periodo INTEGER NOT NULL DEFAULT 0,
      usa_lojas INTEGER NOT NULL DEFAULT 0,
      publicado_para TEXT,
      conversa_origem TEXT,
      usos INTEGER NOT NULL DEFAULT 0,
      criada_em TEXT NOT NULL,
      atualizada_em TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS skills_dono ON lobot_skills (dono, atualizada_em DESC);
    CREATE INDEX IF NOT EXISTS skills_publicado ON lobot_skills (publicado_para);
    CREATE TABLE IF NOT EXISTS lobot_arquivos (
      id TEXT PRIMARY KEY,
      dono TEXT NOT NULL,
      conversa_id TEXT REFERENCES conversas (id) ON DELETE CASCADE,
      nome TEXT NOT NULL,
      tipo TEXT NOT NULL,
      mime TEXT NOT NULL,
      tamanho INTEGER NOT NULL,
      texto TEXT,
      criado_em TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS arquivos_conversa ON lobot_arquivos (conversa_id);
    CREATE TABLE IF NOT EXISTS lobot_tour (
      usuario TEXT PRIMARY KEY,
      tour_versao_vista INTEGER,
      tour_visto_em TEXT
    );
  `);
  // Colunas novas em tabelas que já existiam (o CREATE TABLE IF NOT EXISTS não as acrescenta).
  const colunas = (db.prepare('PRAGMA table_info(mensagens)').all() as unknown as { name: string }[]).map((c) => c.name);
  if (!colunas.includes('proximas')) db.exec('ALTER TABLE mensagens ADD COLUMN proximas TEXT');
  if (!colunas.includes('fonte')) db.exec('ALTER TABLE mensagens ADD COLUMN fonte TEXT');
  if (!colunas.includes('arquivos')) db.exec('ALTER TABLE mensagens ADD COLUMN arquivos TEXT');
  g.__lobotChatDb = db;
  return db;
}
