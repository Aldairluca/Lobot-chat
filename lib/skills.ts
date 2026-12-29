/**
 * Skills no servidor (lobot_skills, no SQLite): cada pessoa cria as suas a partir de uma conversa; o admin vê todas
 * e pode publicar uma para um grupo de especialista inteiro.
 *
 * Quem pode o quê:
 * - ver/rodar: o dono, quem é do grupo em que ela foi publicada, e o admin;
 * - editar/apagar: o dono (o admin também apaga);
 * - publicar: só o admin.
 * A skill roda como mensagem do usuário, com o perfil de quem roda: ela nunca dá acesso a mais nada.
 */
import 'server-only';
import { randomUUID } from 'node:crypto';
import { banco } from './banco';
import { MAX_SKILLS_POR_PESSOA, validarSkill, type DadosSkill, type Skill } from './skills-texto';

interface Linha {
  id: string;
  dono: string;
  nome: string;
  descricao: string;
  passos: string;
  usa_periodo: number;
  usa_lojas: number;
  publicado_para: string | null;
  conversa_origem: string | null;
  usos: number;
  criada_em: string;
  atualizada_em: string;
}

const COLUNAS = 'id, dono, nome, descricao, passos, usa_periodo, usa_lojas, publicado_para, conversa_origem, usos, criada_em, atualizada_em';
const norm = (e: string) => e.trim().toLowerCase();

export class RecusaSkill extends Error {
  constructor(msg: string, public status = 400) {
    super(msg);
  }
}

function deLinha(l: Linha): Skill {
  return {
    id: l.id,
    dono: l.dono,
    nome: l.nome,
    descricao: l.descricao,
    passos: JSON.parse(l.passos) as string[],
    usaPeriodo: l.usa_periodo === 1,
    usaLojas: l.usa_lojas === 1,
    publicadoPara: l.publicado_para,
    conversaOrigem: l.conversa_origem,
    usos: l.usos,
    criadaEm: l.criada_em,
    atualizadaEm: l.atualizada_em,
  };
}

export function lerSkill(id: string): Skill | null {
  const l = banco().prepare(`SELECT ${COLUNAS} FROM lobot_skills WHERE id = ?`).get(id) as unknown as Linha | undefined;
  return l ? deLinha(l) : null;
}

/** Pode ver e rodar? Dono, quem é do grupo em que foi publicada, ou admin. */
export function podeUsar(s: Skill, email: string, grupo: string | null, admin: boolean): boolean {
  return admin || s.dono === norm(email) || (!!s.publicadoPara && s.publicadoPara === grupo);
}

/** As skills da pessoa e as publicadas para o grupo dela (as dela primeiro). */
export function skillsDe(email: string, grupo: string | null): Skill[] {
  const linhas = banco()
    .prepare(
      `SELECT ${COLUNAS} FROM lobot_skills WHERE dono = ? OR (publicado_para IS NOT NULL AND publicado_para = ?)
       ORDER BY CASE WHEN dono = ? THEN 0 ELSE 1 END, atualizada_em DESC`,
    )
    .all(norm(email), grupo ?? '', norm(email)) as unknown as Linha[];
  return linhas.map(deLinha);
}

/** Todas (tela do admin). */
export function todasAsSkills(): Skill[] {
  return (banco().prepare(`SELECT ${COLUNAS} FROM lobot_skills ORDER BY dono, atualizada_em DESC`).all() as unknown as Linha[]).map(deLinha);
}

export function criarSkill(email: string, d: DadosSkill, conversaOrigem: string | null): Skill {
  const motivo = validarSkill(d);
  if (motivo) throw new RecusaSkill(motivo);
  const db = banco();
  const n = (db.prepare('SELECT COUNT(*) AS n FROM lobot_skills WHERE dono = ?').get(norm(email)) as unknown as { n: number }).n;
  if (n >= MAX_SKILLS_POR_PESSOA) throw new RecusaSkill(`Você já tem ${MAX_SKILLS_POR_PESSOA} skills. Apague alguma antes de criar outra.`);
  const id = randomUUID();
  const agora = new Date().toISOString();
  db.prepare(
    `INSERT INTO lobot_skills (id, dono, nome, descricao, passos, usa_periodo, usa_lojas, publicado_para, conversa_origem, usos, criada_em, atualizada_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, 0, ?, ?)`,
  ).run(id, norm(email), d.nome, d.descricao, JSON.stringify(d.passos), d.usaPeriodo ? 1 : 0, d.usaLojas ? 1 : 0, conversaOrigem, agora, agora);
  return lerSkill(id)!;
}

/** Só o dono edita. */
export function editarSkill(id: string, email: string, d: DadosSkill): Skill {
  const s = lerSkill(id);
  if (!s || s.dono !== norm(email)) throw new RecusaSkill('Skill não encontrada.', 404);
  const motivo = validarSkill(d);
  if (motivo) throw new RecusaSkill(motivo);
  banco()
    .prepare('UPDATE lobot_skills SET nome = ?, descricao = ?, passos = ?, usa_periodo = ?, usa_lojas = ?, atualizada_em = ? WHERE id = ?')
    .run(d.nome, d.descricao, JSON.stringify(d.passos), d.usaPeriodo ? 1 : 0, d.usaLojas ? 1 : 0, new Date().toISOString(), id);
  return lerSkill(id)!;
}

/** O dono apaga; o admin também. */
export function apagarSkill(id: string, email: string, admin: boolean): void {
  const s = lerSkill(id);
  if (!s || (s.dono !== norm(email) && !admin)) throw new RecusaSkill('Skill não encontrada.', 404);
  banco().prepare('DELETE FROM lobot_skills WHERE id = ?').run(id);
}

/** Admin: publica para um grupo de especialista (ou tira, com null). */
export function publicarSkill(id: string, grupo: string | null): void {
  if (!lerSkill(id)) throw new RecusaSkill('Skill não encontrada.', 404);
  banco().prepare('UPDATE lobot_skills SET publicado_para = ? WHERE id = ?').run(grupo, id);
}

export function contarUso(id: string): void {
  banco().prepare('UPDATE lobot_skills SET usos = usos + 1 WHERE id = ?').run(id);
}
